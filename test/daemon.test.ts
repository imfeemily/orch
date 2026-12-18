import { chmodSync, mkdirSync, mkdtempSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/core/config.js";
import { StateStore } from "../src/core/state.js";
import type { RunFn } from "../src/core/types.js";
import { connectOrStart, isAlive, sendRequest } from "../src/daemon/client.js";
import { startDaemon } from "../src/daemon/server.js";

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

function setup(run: RunFn, auto?: boolean) {
  // keep the path short: unix socket paths are limited to ~104 chars on macOS
  const dir = mkdtempSync(join(tmpdir(), "orch-"));
  const sockPath = join(dir, "sock");
  const config = { ...DEFAULT_CONFIG, agents: { ...DEFAULT_CONFIG.agents, claude: { ...DEFAULT_CONFIG.agents.claude, output: "text" as const } } };
  if (auto) config.auto = { enabled: true, maxRoles: 3 };
  const deps = { config, state: new StateStore(join(dir, "state.json")), run };
  return { dir, sockPath, deps };
}

const okRun: RunFn = async (_c, _a, _p, opts) => {
  opts.onChunk?.("part1 ");
  return { exitCode: 0, stdout: "part1 part2", stderr: "" };
};

describe("daemon", () => {
  it("runs a task and streams chunks", async () => {
    const s = setup(okRun);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const chunks: string[] = [];
    const final = await sendRequest(
      s.sockPath,
      { type: "run", prompt: "hello", cwd: s.dir, depth: 0 },
      (m) => m.type === "chunk" && chunks.push(m.text),
    );
    expect(chunks).toEqual(["part1 "]);
    expect(final.type).toBe("result");
    if (final.type === "result") expect(final.result.status).toBe("ok");
  });

  it("treats a just-created empty start lock as held, and a lock older than 10s as stale even if its pid is alive", async () => {
    const s = setup(okRun);
    const lock = `${s.sockPath}.lock`;
    writeFileSync(lock, "");
    await expect(startDaemon({ sockPath: s.sockPath, deps: s.deps })).rejects.toThrow(/already starting/);
    writeFileSync(lock, String(process.pid));
    const old = new Date(Date.now() - 60_000);
    utimesSync(lock, old, old);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
  });

  it("runs a request with only on that agent alone, and rejects only with roles, auto or dry-run", async () => {
    const seen: string[] = [];
    const run: RunFn = async (c) => {
      seen.push(c);
      return { exitCode: 2, stdout: "", stderr: "boom" };
    };
    const s = setup(run);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const final = await sendRequest(s.sockPath, { type: "run", prompt: "hello", cwd: s.dir, depth: 0, only: "claude" }, () => {});
    expect(final.type === "result" && final.result.status).toBe("failed");
    expect(seen).toEqual(["claude"]);
    for (const extra of [{ team: "quick" }, { auto: true }, { dryRun: true }]) {
      const m = await sendRequest(s.sockPath, { type: "run", prompt: "hello", cwd: s.dir, depth: 0, only: "claude", ...extra }, () => {});
      expect(m.type).toBe("error");
    }
  });

  it("sends progress messages that are not the final reply", async () => {
    const s = setup(okRun);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const progress: string[] = [];
    const final = await sendRequest(
      s.sockPath,
      { type: "run", prompt: "hello", cwd: s.dir, depth: 0, team: "quick" },
      (m) => m.type === "progress" && progress.push(m.text),
    );
    expect(final.type).toBe("result");
    expect(progress.some((l) => l.startsWith("developer: started"))).toBe(true);
  });

  it("forwards context to the run and reports an unknown context as rejected", async () => {
    const seen: string[][] = [];
    const run: RunFn = async (_c, args) => {
      seen.push(args);
      return { exitCode: 0, stdout: "ok", stderr: "" };
    };
    const s = setup(run);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, context: "lean" }, () => {});
    expect(seen[0]).toContain("--setting-sources");
    const bad = await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, context: "nope" }, () => {});
    expect(bad.type === "result" && bad.result.status).toBe("rejected");
  });

  it("runs a team through the daemon, in order, and plans without running on dryRun", async () => {
    const seen: string[] = [];
    const run: RunFn = async (_c, _a, prompt) => {
      seen.push(prompt);
      return { exitCode: 0, stdout: "ok\n## Handoff\nnote", stderr: "" };
    };
    const s = setup(run);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const team = await sendRequest(s.sockPath, { type: "run", prompt: "add tests", cwd: s.dir, depth: 0, team: "standard" }, () => {});
    expect(team.type === "result" && team.result.roles?.map((r) => r.role)).toEqual(["developer", "tester", "reviewer"]);
    expect(seen).toHaveLength(3);
    expect(seen[0]).toContain(DEFAULT_CONFIG.roles.developer.prompt);

    seen.length = 0;
    const dry = await sendRequest(s.sockPath, { type: "run", prompt: "add tests", cwd: s.dir, depth: 0, team: "quick", dryRun: true }, () => {});
    expect(dry.type === "result" && dry.result.status).toBe("planned");
    expect(seen).toHaveLength(0);

    const bad = await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, role: "reviewer", team: "quick" }, () => {});
    expect(bad.type === "result" && bad.result.status).toBe("rejected");

    // role-only flags without a selector are rejected, not silently ignored
    const alone = await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, requireCodex: true }, () => {});
    expect(alone.type === "result" && alone.result.status).toBe("rejected");
    expect(seen).toHaveLength(0);
  });

  it("selects roles automatically when auto.enabled or auto is requested, and stays plain otherwise", async () => {
    const seen: string[] = [];
    const run: RunFn = async (_c, _a, prompt) => {
      seen.push(prompt);
      return { exitCode: 0, stdout: "ok", stderr: "" };
    };
    const on = setup(run, true);
    closers.push((await startDaemon({ sockPath: on.sockPath, deps: on.deps })).close);
    const change = await sendRequest(on.sockPath, { type: "run", prompt: "fix the typo", cwd: on.dir, depth: 0 }, () => {});
    expect(change.type === "result" && change.result.selection?.roles).toEqual(["developer", "tester"]);
    expect(seen).toHaveLength(2);

    seen.length = 0;
    await sendRequest(on.sockPath, { type: "run", prompt: "explain the router", cwd: on.dir, depth: 0 }, () => {});
    expect(seen).toEqual(["explain the router"]);

    seen.length = 0;
    await sendRequest(on.sockPath, { type: "run", prompt: "fix the typo", cwd: on.dir, depth: 0, auto: false }, () => {});
    expect(seen).toEqual(["fix the typo"]);

    seen.length = 0;
    await sendRequest(on.sockPath, { type: "run", prompt: "fix the typo", cwd: on.dir, depth: 0, team: "quick" }, () => {});
    expect(seen).toHaveLength(1); // an explicit team beats auto.enabled
    expect(seen[0]).toContain(DEFAULT_CONFIG.roles.developer.prompt);
  });

  it("rejects auto together with an explicit selector, and plain runs do not use auto when disabled", async () => {
    const seen: string[] = [];
    const run: RunFn = async (_c, _a, prompt) => {
      seen.push(prompt);
      return { exitCode: 0, stdout: "ok", stderr: "" };
    };
    const off = setup(run);
    closers.push((await startDaemon({ sockPath: off.sockPath, deps: off.deps })).close);
    const bad = await sendRequest(off.sockPath, { type: "run", prompt: "x", cwd: off.dir, depth: 0, auto: true, team: "quick" }, () => {});
    expect(bad.type === "result" && bad.result.status).toBe("rejected");
    await sendRequest(off.sockPath, { type: "run", prompt: "fix the typo", cwd: off.dir, depth: 0 }, () => {});
    expect(seen).toEqual(["fix the typo"]);
  });

  it("runs read-only roles in parallel unless sequential is requested", async () => {
    let inFlight = 0;
    let max = 0;
    const run: RunFn = async () => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 30));
      inFlight--;
      return { exitCode: 0, stdout: "ok", stderr: "" };
    };
    const s = setup(run);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, roles: ["reviewer", "security"] }, () => {});
    expect(max).toBe(2);
    max = 0;
    await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, roles: ["reviewer", "security"], sequential: true }, () => {});
    expect(max).toBe(1);
    const alone = await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd: s.dir, depth: 0, sequential: true }, () => {});
    expect(alone.type === "result" && alone.result.status).toBe("rejected");
  });

  it("reads a request whose multi-byte character is split across packets", async () => {
    const seen: string[] = [];
    const run: RunFn = async (_c, _a, prompt) => {
      seen.push(prompt);
      return { exitCode: 0, stdout: "ok", stderr: "" };
    };
    const s = setup(run);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const bytes = Buffer.from(`${JSON.stringify({ type: "run", prompt: "ก", cwd: s.dir, depth: 0 })}\n`);
    const cut = bytes.indexOf(0xe0) + 1;
    await new Promise<void>((resolve) => {
      const c = net.connect(s.sockPath, () => {
        c.write(bytes.subarray(0, cut));
        setTimeout(() => c.write(bytes.subarray(cut)), 60);
      });
      c.on("data", () => {
        c.destroy();
        resolve();
      });
    });
    expect(seen).toEqual(["ก"]);
  });

  it("leaves a newer daemon's socket alone when an older daemon finishes shutting down late", async () => {
    const s = setup(okRun);
    const older = await startDaemon({ sockPath: s.sockPath, deps: s.deps });
    // an open connection keeps the older daemon's shutdown from completing
    const held = net.connect(s.sockPath);
    await new Promise<void>((r) => held.once("connect", () => r()));
    const closing = older.close(); // stops listening and frees the path at once
    await new Promise((r) => setTimeout(r, 30));
    const newer = await startDaemon({ sockPath: s.sockPath, deps: s.deps });
    closers.push(newer.close);
    held.destroy(); // now the older daemon's close completes and runs its own cleanup
    await closing;
    expect(await isAlive(s.sockPath)).toBe(true);
  });

  it("lets only one of two daemons that start at the same time win", async () => {
    const s = setup(okRun);
    const results = await Promise.allSettled([
      startDaemon({ sockPath: s.sockPath, deps: s.deps }),
      startDaemon({ sockPath: s.sockPath, deps: s.deps }),
    ]);
    const won = results.filter((r) => r.status === "fulfilled");
    expect(won).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(String(lost.reason)).toMatch(/already (running|starting)/);
    closers.push((won[0] as PromiseFulfilledResult<{ close(): Promise<void> }>).value.close);
    expect(await isAlive(s.sockPath)).toBe(true);
  });

  it("tightens an existing state directory to owner-only", async () => {
    const s = setup(okRun);
    mkdirSync(s.dir, { recursive: true });
    chmodSync(s.dir, 0o755);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    expect(statSync(s.dir).mode & 0o777).toBe(0o700);
  });

  it("answers status", async () => {
    const s = setup(okRun);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const final = await sendRequest(s.sockPath, { type: "status" }, () => {});
    expect(final.type).toBe("status");
  });

  it("replaces a stale socket file", async () => {
    const s = setup(okRun);
    writeFileSync(s.sockPath, ""); // leftover from a crashed daemon
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    expect(await isAlive(s.sockPath)).toBe(true);
  });

  it("refuses to start over a live daemon", async () => {
    const s = setup(okRun);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    await expect(startDaemon({ sockPath: s.sockPath, deps: s.deps })).rejects.toThrow(/already running/);
    expect(await isAlive(s.sockPath)).toBe(true);
  });

  it("aborts the running agent when the client disconnects", async () => {
    let signalAborted!: () => void;
    const abortedP = new Promise<string>((r) => (signalAborted = () => r("aborted")));
    const run: RunFn = (_c, _a, _p, opts) =>
      new Promise((resolve) => {
        opts.signal?.addEventListener("abort", () => {
          signalAborted();
          resolve({ exitCode: null, stdout: "", stderr: "orch: aborted" });
        });
      });
    const s = setup(run);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const c = net.connect(s.sockPath, () =>
      c.write(`${JSON.stringify({ type: "run", prompt: "x", cwd: s.dir, depth: 0 })}\n`),
    );
    await new Promise((r) => setTimeout(r, 200));
    c.destroy();
    const outcome = await Promise.race([
      abortedP,
      new Promise<string>((r) => setTimeout(() => r("timeout"), 2000)),
    ]);
    expect(outcome).toBe("aborted");
  });

  it("rejects a relative or missing cwd", async () => {
    const s = setup(okRun);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    for (const cwd of [".", join(s.dir, "nope")]) {
      const final = await sendRequest(s.sockPath, { type: "run", prompt: "x", cwd, depth: 0 }, () => {});
      expect(final.type).toBe("error");
    }
  });

  it("surfaces a config error instead of a silent start timeout", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orch-"));
    const cfg = join(dir, "c.yaml");
    writeFileSync(cfg, "defaultAgent: nope\n");
    process.env.ORCH_CONFIG = cfg;
    try {
      await expect(connectOrStart(join(dir, "sock"), 500)).rejects.toThrow(/defaultAgent/);
    } finally {
      delete process.env.ORCH_CONFIG;
    }
  });

  it("returns an error message for invalid JSON", async () => {
    const s = setup(okRun);
    closers.push((await startDaemon({ sockPath: s.sockPath, deps: s.deps })).close);
    const reply = await new Promise<string>((resolve) => {
      const c = net.connect(s.sockPath, () => c.write("not json\n"));
      c.once("data", (d) => {
        resolve(d.toString());
        c.destroy();
      });
    });
    expect(JSON.parse(reply)).toMatchObject({ type: "error" });
  });
});

it.each([true, false])("coordinates concurrent clients (same checkout: %s)", async (shared) => {
  let active = 0;
  let peak = 0;
  const s = setup(async (...args) => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 40));
    active--;
    return okRun(...args);
  });
  mkdirSync(join(s.dir, ".git"));
  const other = join(s.dir, "sub");
  mkdirSync(other);
  if (!shared) writeFileSync(join(other, ".git"), "gitdir: elsewhere");
  closers.push((await startDaemon(s)).close);
  const results = await Promise.all([s.dir, other].map(cwd =>
    sendRequest(s.sockPath, { type: "run", prompt: "edit", cwd, depth: 0 }, () => {}),
  ));
  expect(results.map(m => m.type)).toEqual(["result", "result"]);
  expect(peak).toBe(shared ? 1 : 2);
});

it("skips disconnected waiters and lets the next client run", async () => {
  let unblock!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const ready = new Promise<void>(resolve => { started = resolve; });
  const calls: string[] = [];
  const s = setup(async (cmd, args, prompt, opts) => {
    calls.push(prompt);
    started();
    await gate;
    return okRun(cmd, args, prompt, opts);
  });
  closers.push((await startDaemon(s)).close);
  const request = (prompt: string) => ({ type: "run" as const, prompt, cwd: s.dir, depth: 0 });
  const first = sendRequest(s.sockPath, request("first"), () => {});
  await ready;
  const waiter = net.connect(s.sockPath);
  try {
    waiter.end(JSON.stringify(request("skip")) + "\n");
    await new Promise<void>((resolve, reject) => {
      waiter.on("error", reject);
      waiter.on("close", () => resolve());
      waiter.resume();
    });
  } finally {
    unblock();
  }
  await first;
  await sendRequest(s.sockPath, request("last"), () => {});
  expect(calls).toEqual(["first", "last"]);
});

it("persists detached attempts, deduplicates retries and continues a session after restart", async () => {
  const prompts: string[] = [];
  const s = setup(async (...args) => {
    prompts.push(args[2]);
    return okRun(...args);
  });
  const daemon = await startDaemon(s);
  const call = (req: Parameters<typeof sendRequest>[1]) => sendRequest(s.sockPath, req, () => {});
  const req = { type: "run", prompt: "hello", cwd: s.dir, depth: 0, background: true, requestId: "abc" } as const;
  const first = await call(req);
  if (first.type !== "jobs") {
    await daemon.close();
    throw new Error("expected job receipt");
  }
  const id = first.jobs[0].id;
  const inspect = () => call({ type: "inspect", id });
  await expect.poll(inspect).toMatchObject({ jobs: [{ status: "ok", events: [
    { type: "attempt.started" }, { type: "attempt.finished" },
  ] }] });
  await daemon.close();
  closers.push((await startDaemon(s)).close);
  expect(await call(req)).toMatchObject({ jobs: [{ id }] });
  expect(await call({ ...req, prompt: "different" })).toMatchObject({ type: "error" });
  expect(prompts).toEqual(["hello"]);
  expect(await call({ ...req, requestId: "next", parent: id, prompt: "more" })).toMatchObject({ jobs: [{ session: id }] });
  await expect.poll(() => prompts[1]).toContain("part1 part2");
});

it("checks approved workflow commands in the configured directory", async () => {
  const s = setup(okRun);
  const plan = { cwd: s.dir, steps: ["developer"], checks: [[process.execPath, "-e", "process.exit(0)"]] };
  writeFileSync(join(s.dir, "workflows.json"), JSON.stringify({ feature: plan }));
  closers.push((await startDaemon(s)).close);
  const req = { type: "run" as const, workflow: "feature", prompt: "edit", cwd: s.dir, depth: 0 };
  expect(await sendRequest(s.sockPath, req, () => {})).toMatchObject({ type: "result", result: { status: "ok", output: "verified\npart1 part2" } });
  expect(await sendRequest(s.sockPath, { ...req, cwd: tmpdir() }, () => {})).toMatchObject({ type: "error" });
});

it("resumes a UUID from a completed job and keeps the daemon socket during drain", async () => {
  let unblock!: () => void;
  const waiting = new Promise<void>(resolve => { unblock = resolve; });
  const argsSeen: string[][] = [];
  const uuid = "12234678-1234-1234-1234-123456789012";
  const s = setup(async (_cmd, args) => {
    argsSeen.push(args);
    if (argsSeen.length === 2) await waiting;
    return { exitCode: 0, stdout: JSON.stringify({ result: "done", session_id: uuid }), stderr: "" };
  });
  const daemon = await startDaemon({ ...s, deps: { ...s.deps, config: DEFAULT_CONFIG } });
  const req = { type: "run" as const, background: true, cwd: s.dir, depth: 0, prompt: "task" };
  const receipt = await sendRequest(s.sockPath, req, () => {});
  if (receipt.type !== "jobs") throw new Error("expected job");
  const parent = receipt.jobs[0].id;
  await expect.poll(() => sendRequest(s.sockPath, { type: "inspect", id: parent }, () => {})).toMatchObject({ jobs: [{ status: "ok" }] });
  await sendRequest(s.sockPath, { ...req, parent, native: true }, () => {});
  await expect.poll(() => argsSeen[1]).toContain(uuid);
  const closed = daemon.close();
  try {
    expect(await isAlive(s.sockPath)).toBe(true);
  } finally {
    unblock();
    await closed;
  }
});

it("prevents old daemons from treating workflow or background requests as ordinary runs", async () => {
  const s = setup(okRun);
  const received: string[] = [];
  const legacy = net.createServer(socket => socket.once("data", line => {
    received.push(JSON.parse(line.toString()).type);
    socket.end('{"type":"error","message":"unknown request type"}\n');
  }));
  await new Promise<void>(resolve => legacy.listen(s.sockPath, resolve));
  try {
    for (const extra of [{ workflow: "feature" }, { background: true }, {}]) {
      await sendRequest(s.sockPath, { type: "run", prompt: "test", cwd: s.dir, depth: 0, ...extra }, () => {});
    }
    expect(received).toEqual(["submit", "submit", "run"]);
  } finally { legacy.close(); }
});

it("reports a queued cancellation before the running agent finishes", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const s = setup(async (...args) => {
    calls.push(args[2]);
    await gate;
    return okRun(...args);
  });
  closers.push((await startDaemon(s)).close);
  const submit = (prompt: string) => sendRequest(s.sockPath,
    { type: "run", background: true, cwd: s.dir, prompt, depth: 0 }, () => {});
  try {
    await submit("first");
    await expect.poll(() => calls.length).toBe(1);
    const second = await submit("second");
    if (second.type !== "jobs") throw new Error("Expected receipt");
    const id = second.jobs[0].id;
    await submit("third");
    await sendRequest(s.sockPath, { type: "cancel", id }, () => {});
    await expect.poll(() => sendRequest(s.sockPath, { type: "inspect", id }, () => {}), { timeout: 500 })
      .toMatchObject({ jobs: [{ status: "cancelled" }] });
    expect(calls).toEqual(["first"]);
  } finally {
    release();
  }
  await expect.poll(() => calls.length).toBe(2);
  expect(calls).toEqual(["first", "third"]);
});

it("routes plain Thai artwork to Codex and refuses to silently skip a missing image provider", async () => {
  const calls: string[] = [];
  const s = setup(async (...args) => { calls.push(args[0]); return okRun(...args); });
  let ready = true;
  const deps = { ...s.deps, readiness: async () => ({ ready, reasons: ready ? [] : ["offline"] }) };
  closers.push((await startDaemon({ ...s, deps })).close);
  const request = {type:"run" as const, prompt:"สร้างภาพประกอบบทความ", cwd:s.dir, depth:0};
  await sendRequest(s.sockPath, request, () => {});
  expect(calls).toEqual(["codex"]);
  ready = false;
  expect(await sendRequest(s.sockPath, { ...request, auto:true }, () => {})).toMatchObject({result:{status:"failed"}});
  expect(calls).toHaveLength(1);
});

it("keeps explicit plain and pinned calls out of automatic image selection", async () => {
  const s = setup(okRun);
  closers.push((await startDaemon(s)).close);
  for (const options of [{auto: false}, {only: "claude" as const}]) {
    const reply = await sendRequest(s.sockPath, {
      type: "run", prompt: "draw an icon", cwd: s.dir, depth: 0, ...options,
    }, () => {});
    expect(reply).toMatchObject({result: {agent: "claude", status: "ok"}});
  }
});

it("previews and switches the first worker without changing subsequent assignments", async () => {
  const calls: string[] = [];
  const s = setup(async (...args) => { calls.push(args[0]); return okRun(...args); });
  const plan = { cwd: s.dir, steps: ["developer=codex", "tester=grok"], checks: [["true"]] };
  writeFileSync(join(s.dir, "workflows.json"), JSON.stringify({ feature: plan }));
  closers.push((await startDaemon(s)).close);
  const req = { type: "run" as const, workflow: "feature", startWith: "cursor", prompt: "edit", cwd: s.dir, depth: 0 };
  expect(await sendRequest(s.sockPath, { ...req, dryRun: true }, () => {})).toMatchObject({ result: { output: expect.stringContaining("developer=cursor") } });
  expect(calls).toEqual([]);
  expect(await sendRequest(s.sockPath, req, () => {})).toMatchObject({ result: { status: "ok" } });
  expect(calls).toEqual(["orch-cursor", "orch-grok"]);
});

it("fails closed on a pinned worker failure and rejects switching image roles", async () => {
  const calls: string[] = [];
  const s = setup(async cmd => {
    calls.push(cmd);
    return { exitCode: 1, stdout: "", stderr: "failed" };
  });
  const plan = { cwd: s.dir, steps: ["developer=claude", "tester=copilot"], checks: [["true"]] };
  writeFileSync(join(s.dir, "workflows.json"), JSON.stringify({ feature: plan, art: { ...plan, steps: ["designer"] } }));
  closers.push((await startDaemon(s)).close);
  const req = { type: "run" as const, workflow: "feature", prompt: "edit", cwd: s.dir, depth: 0 };
  expect(await sendRequest(s.sockPath, { ...req, workflow: "art", startWith: "antigravity" }, () => {})).toMatchObject({ type: "error" });
  expect(await sendRequest(s.sockPath, req, () => {})).toMatchObject({ result: { status: "failed" } });
  expect(calls).toEqual(["claude"]);
});
