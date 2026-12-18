import { artworkIntent } from "../core/select-roles.js";
import { baseline, seal, rollback } from "./checkpoint.js";
import { Jobs } from "./jobs.js";
import { WorkspaceQueue } from "./workspace-queue.js";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import net from "node:net";
import { dirname, isAbsolute, join } from "node:path";
import { type Deps, runTask } from "../core/orchestrator.js";
import { type ReadinessChecker, createReadinessChecker } from "../core/readiness.js";
import { runAuto, runRoles } from "../core/team.js";
import { isAlive } from "./client.js";
import type { Message, Request } from "./protocol.js";

export interface DaemonOptions {
  sockPath: string;
  deps: Deps & { readiness?: ReadinessChecker };
  onShutdown?: () => void;
}

function isDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Identifies a socket file: an inode number alone can be reused right after an unlink, so add its change time. */
function socketId(path: string): string {
  const s = statSync(path, { bigint: true });
  return `${s.ino}:${s.ctimeNs}`;
}

/**
 * Only one daemon may start at a time: take an exclusive lock file for the duration of the start.
 * A lock left by a dead process is removed.
 */
function acquireStartLock(lockPath: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, "wx", 0o600);
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => {
        try {
          unlinkSync(lockPath);
        } catch {
          /* already gone */
        }
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let alive = false;
      try {
        const age = Date.now() - statSync(lockPath).mtimeMs;
        const pid = Number(readFileSync(lockPath, "utf8"));
        if (pid > 0 && age < 10_000) {
          try {
            process.kill(pid, 0);
            alive = true;
          } catch (err) {
            alive = (err as NodeJS.ErrnoException).code === "EPERM";
          }
        } else if (pid <= 0 || Number.isNaN(pid)) {
          alive = age < 5_000; // the holder has created the file but not written its pid yet
        }
      } catch {
        alive = false;
      }
      if (alive) throw new Error(`orch daemon already starting at ${lockPath.replace(/\.lock$/, "")}`);
      try {
        unlinkSync(lockPath); // stale lock from a process that died
      } catch {
        /* lost a race to another starter; the next attempt will say so */
      }
    }
  }
  throw new Error(`could not take the start lock ${lockPath}`);
}

export async function startDaemon(opts: DaemonOptions): Promise<{ close(): Promise<void> }> {
  const { sockPath, deps, onShutdown } = opts;
  mkdirSync(dirname(sockPath), { recursive: true, mode: 0o700 });
  try {
    chmodSync(dirname(sockPath), 0o700); // a directory made earlier may be group- or world-readable
  } catch {
    /* not ours to change */
  }
  const release = acquireStartLock(`${sockPath}.lock`);

  if (existsSync(sockPath)) {
    if (await isAlive(sockPath)) {
      release();
      throw new Error(`orch daemon already running at ${sockPath}`);
    }
    unlinkSync(sockPath); // stale socket from a crashed daemon
  }

  let closing: Promise<void> | undefined;
  let store: Jobs | undefined;
  const jobs = () => store ??= new Jobs(join(dirname(sockPath), "orch.db"));
  const pending = new Set<Promise<void>>();
  const workspaces = new WorkspaceQueue();
  const handle = async (socket: net.Socket, line: string, signal: AbortSignal) => {
    const send = (m: Message) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(m)}\n`);
    };
    let req: Request;
    try {
      const wire = JSON.parse(line);
      req = wire?.type === "submit" ? { ...wire, type: "run" } : wire;
    } catch {
      send({ type: "error", message: "invalid JSON" });
      return;
    }
    if (!req || typeof req !== "object") return send({ type: "error", message: "invalid request" });
    if (closing && (req.type === "run" || req.type === "rollback")) {
      return send({ type: "error", message: "Daemon is draining active jobs" });
    }
    if (req.type === "migrate") {
      if (pending.size) throw new Error("Wait for running jobs before migration");
      return send({ type: "migrated", counts: jobs().migrate(dirname(sockPath)) });
    }
    if (req.type === "rollback") {
      const job = jobs().read(req.id);
      if (req.cwd !== job.cwd) throw new Error("Run from the original directory");
      const release = await workspaces.acquire(job.cwd, signal);
      try {
        if (!signal.aborted) send({ type: "diff", text: await rollback(job.cwd, jobs().getCheckpoint(req.id), req.apply === true) });
      } finally {
        release();
      }
      return;
    }
    if (req.type === "jobs" || req.type === "inspect" || req.type === "cancel") {
      const rows = req.type === "jobs" ? jobs().list() : [req.type === "cancel" ? jobs().cancel(req.id) : jobs().read(req.id)];
      send({ type: "jobs", jobs: rows });
    } else if (req.type === "status") {
      const s = deps.state.snapshot();
      send({ type: "status", cooldowns: s.cooldowns, jobs: s.jobs });
    } else if (req.type === "shutdown") {
      send({ type: "ok" });
      setImmediate(() => onShutdown?.());
    } else if (req.type === "run") {
      if (typeof req.prompt !== "string" || typeof req.cwd !== "string") {
        send({ type: "error", message: "run requires string prompt and cwd" });
        return;
      }
      if (!isAbsolute(req.cwd) || !isDirectory(req.cwd)) {
        send({ type: "error", message: `cwd must be an existing absolute directory: ${req.cwd}` });
        return;
      }
      if ((req.requestId !== undefined || req.parent !== undefined) && req.background !== true) {
        throw new Error("Request IDs and continuations require background mode");
      }
      const hasSelector = req.role !== undefined || req.roles !== undefined || req.team !== undefined;
      if (req.only !== undefined && (hasSelector || req.auto === true || req.dryRun === true || req.requireCodex === true || req.keepGoing === true || req.sequential === true)) {
        send({ type: "error", message: "only cannot be combined with roles, auto, dry-run or the team flags" });
        return;
      }
      if (req.startWith !== undefined && !req.workflow) {
        send({ type: "error", message: "startWith requires workflow" });
        return;
      }
      const selectionPrompt = req.prompt;
      const imageRequest = req.auto !== false && !req.only && !hasSelector && !req.workflow && !req.native && !req.adaptive
        && deps.config.roles.designer?.needs.includes("image") && artworkIntent(req.prompt);
      const autoOn = !!imageRequest || (req.only === undefined &&
        (req.auto === true || (req.auto !== false && deps.config.auto.enabled && !hasSelector)));
      const wantsRoles = hasSelector || req.dryRun === true || req.requireCodex === true || req.keepGoing === true || req.sequential === true;
      if (req.native && (!req.parent || !req.background || wantsRoles || req.only || autoOn || req.workflow || req.adaptive)) {
        throw new Error("Native continuation requires a plain parent turn; use --no-auto");
      }
      if (req.adaptive && (!req.background || req.only || wantsRoles || autoOn || req.workflow)) {
        throw new Error("Adaptive routing requires a plain background run; use --no-auto");
      }
      let id: string | undefined;
      let execution = deps;
      if (req.background === true) {
        const journal = jobs();
        const { job, controller } = journal.submit(req);
        send({ type: "jobs", jobs: [job] });
        if (!controller) return;
        id = job.id;
        signal = controller.signal;
        execution = { ...deps, onAttempt: event => journal.event(job.id, event) };
      }
      let base: string | undefined;
      const complete = async (result: import("../core/types.js").TaskResult) => {
        if (id && base) {
          try {
            jobs().checkpoint(id, await seal(req.cwd, base));
          } catch (error) {
            result.output += "\nCheckpoint unavailable: " + String(error);
          }
        }
        respond({ type: "result", result });
      };
      const respond = (message: Message) => {
        if (!id) return send(message);
        if (message.type === "result") jobs().finish(id, message.result);
        if (message.type === "error") jobs().finish(id, undefined, message.message);
      };
      let release: (() => void) | undefined;
      try {
        // Nested requests must reach the recursion guard without waiting for their parent.
        if ((Number(req.depth) || 0) < 1 && req.dryRun !== true) {
          release = await workspaces.acquire(req.cwd, signal);
          if (signal.aborted) {
            if (id) jobs().finish(id);
            return;
          }
          if (id) jobs().start(id);
          if (id && req.adaptive) {
            const preference = jobs().preference(req.cwd);
            const defaultAgent = preference.agent ?? deps.config.defaultAgent;
            jobs().recordRoute(id, preference.reason + "; default " + defaultAgent + " before rules and cooldowns");
            execution = { ...execution, config: { ...deps.config, defaultAgent } };
          }
          if (id && req.checkpoint === true) base = await baseline(req.cwd);
        }
        if (autoOn || wantsRoles || req.workflow) {
          const readiness =
            deps.readiness ??
            createReadinessChecker({ config: deps.config, isCooling: (a) => deps.state.isCooling(a, (deps.now ?? Date.now)()) });
          if (req.workflow) {
            if (req.depth !== 0 || (req.dryRun && req.background) || hasSelector || req.only || req.auto || req.requireCodex || req.keepGoing || req.sequential) throw new Error("Invalid workflow request");
            const { runWorkflow } = await import("./workflows.js");
            await complete(await runWorkflow(dirname(sockPath), req.workflow, { ...execution, readiness },
              req.cwd, req.prompt, signal, text => respond({ type: "progress", text }), req.startWith, req.dryRun));
            return;
          }
          const result = await (autoOn ? runAuto : runRoles)(
            { ...execution, readiness },
            {
              task: req.prompt,
              selectionPrompt,
              cwd: req.cwd,
              depth: Number(req.depth) || 0,
              context: typeof req.context === "string" ? req.context : undefined,
              role: typeof req.role === "string" ? req.role : undefined,
              roles: Array.isArray(req.roles) ? req.roles.map(String) : undefined,
              team: typeof req.team === "string" ? req.team : undefined,
              dryRun: req.dryRun === true,
              requireCodex: req.requireCodex === true,
              keepGoing: req.keepGoing === true,
              auto: req.auto === true,
              sequential: req.sequential === true,
              signal,
              onChunk: (text) => respond({ type: "chunk", text }),
              onProgress: (text) => respond({ type: "progress", text }),
            },
          );
          await complete(result);
          return;
        }
        const previous = req.native && req.parent ? jobs().read(req.parent).events?.at(-1) : undefined;
        if (req.native && !previous?.sessionId) throw new Error("No native provider session was recorded");
        const result = await runTask(execution, {
          native: previous?.sessionId ? { agent: previous.agent, id: previous.sessionId } : undefined,
          prompt: req.prompt,
          cwd: req.cwd,
          depth: Number(req.depth) || 0,
          context: typeof req.context === "string" ? req.context : undefined,
          ...(req.only !== undefined ? { only: req.only } : {}),
          signal,
          onChunk: (text) => respond({ type: "chunk", text }),
        });
        await complete(result);
      } catch (e) {
        respond({ type: "error", message: e instanceof Error ? e.message : String(e) });
      } finally {
        release?.();
      }
    } else {
      send({ type: "error", message: "unknown request type" });
    }
  };

  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    const ac = new AbortController();
    socket.on("close", () => ac.abort());
    let buf = "";
    socket.on("data", (d) => {
      buf += d.toString();
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const task = handle(socket, line, ac.signal).catch((error) => {
          if (!socket.destroyed) socket.write(JSON.stringify({ type: "error", message: String(error) }) + "\n");
        });
        pending.add(task);
        void task.then(() => pending.delete(task));
      }
    });
    socket.on("error", () => {});
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(sockPath, () => resolve());
    });
  } catch (e) {
    release();
    throw e;
  }
  chmodSync(sockPath, 0o600);
  const ours = socketId(sockPath);
  release();

  return {
    close: () => closing ??= Promise.all(pending).then(() =>
      new Promise<void>((resolve) => {
        server.close(() => {
          store?.close();
          try {
            // only remove the socket if it is still ours: a newer daemon may have replaced it
            if (socketId(sockPath) === ours) unlinkSync(sockPath);
          } catch {
            /* already gone */
          }
          resolve();
        });
      })),
  };
}
