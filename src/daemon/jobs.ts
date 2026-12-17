import { redact } from "../core/redact.js";
import { randomUUID, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { realpathSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { AttemptEvent } from "../core/providers.js";
import type { AgentName, TaskResult } from "../core/types.js";
import type { Request } from "./protocol.js";

type Run = Extract<Request, {type: "run"}>;
export interface Job {
  id: string;
  session: string;
  status: string;
  created: number;
  cwd: string;
  prompt?: string;
  output?: string;
  events?: (AttemptEvent & {at?: number})[];
  routing?: string;
  agent?: string;
  parent?: string;
}

export class Jobs {
  private db: DatabaseSync;
  private active = new Map<string, AbortController>();

  constructor(path: string) {
    // Load only for opt-in durable runs so foreground clients still work on Node 20.
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, request TEXT UNIQUE, digest TEXT, session TEXT, parent TEXT,
        created INTEGER, cwd TEXT, prompt TEXT, status TEXT, output TEXT, agent TEXT
      );
      CREATE TABLE IF NOT EXISTS legacy (source TEXT, position INTEGER, data TEXT, PRIMARY KEY(source,position));
      CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS routes (job TEXT PRIMARY KEY, reason TEXT);
      CREATE TABLE IF NOT EXISTS checkpoints (job TEXT PRIMARY KEY, base TEXT, digest TEXT);
      CREATE TABLE IF NOT EXISTS events (job TEXT, data TEXT);
      CREATE INDEX IF NOT EXISTS by_job ON events(job);
      UPDATE jobs SET status='interrupted' WHERE status IN ('queued','running','cancelling');
    `);
  }

  migrate(home: string) {
    if (this.db.prepare("SELECT name FROM migrations WHERE name='legacy'").get()) return { jobs: 0, usage: 0 };
    const backup = join(home, "legacy-backup");
    const files = ["state.json", "usage.jsonl"].filter(name => existsSync(join(home, name)));
    if (!files.length) throw new Error("No legacy data found");
    const data = new Map(files.map(name => [name, readFileSync(join(home, name), "utf8")]));
    const state = JSON.parse(data.get("state.json") ?? "{}");
    const jobs = state.jobs ?? [];
    if (!Array.isArray(jobs)) throw new Error("Invalid legacy jobs");
    const usage = (data.get("usage.jsonl") ?? "").split("\n").filter(line => line.trim()).map(line => JSON.parse(line));
    mkdirSync(backup, { mode: 0o700 });
    for (const [name, contents] of data) writeFileSync(join(backup, name), contents, { flag: "wx", mode: 0o600 });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const insert = this.db.prepare("INSERT INTO legacy VALUES(?,?,?)");
      jobs.forEach((entry, i) => insert.run("jobs", i, JSON.stringify(entry)));
      usage.forEach((entry, i) => insert.run("usage", i, JSON.stringify(entry)));
      insert.run("cooldowns", 0, JSON.stringify(state.cooldowns ?? {}));
      this.db.exec("INSERT INTO migrations VALUES('legacy'); COMMIT");
      return { jobs: jobs.length, usage: usage.length };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  checkpoint(id: string, cp: {base: string; digest: string}) {
    this.db.prepare("INSERT INTO checkpoints VALUES(?,?,?)").run(id, cp.base, cp.digest);
  }

  getCheckpoint(id: string) {
    const row = this.db.prepare("SELECT base,digest FROM checkpoints WHERE job=?").get(id);
    if (!row) throw new Error("No reversible checkpoint for this job");
    return { base: String(row.base), digest: String(row.digest) };
  }

  list(): Job[] {
    const rows = this.db.prepare("SELECT id, session, parent, created, cwd, status, agent FROM jobs ORDER BY rowid DESC LIMIT 100").all() as unknown as Job[];
    const events = this.db.prepare("SELECT data FROM events WHERE job=? ORDER BY rowid");
    return rows.map(row => ({ ...row, events: events.all(row.id).map(e => JSON.parse(String(e.data))) }));
  }

  read(id: string): Job {
    const job = this.db.prepare("SELECT id, session, parent, created, cwd, status, prompt, output, agent FROM jobs WHERE id=?").get(id);
    if (!job) throw new Error("Unknown job");
    const events = this.db.prepare("SELECT data FROM events WHERE job=? ORDER BY rowid").all(id);
    const routing = this.db.prepare("SELECT reason FROM routes WHERE job=?").get(id)?.reason;
    return { ...job, routing, events: events.map(row => JSON.parse(String(row.data))) } as unknown as Job;
  }

  submit(req: Run) {
    if (req.depth !== 0 || req.dryRun) throw new Error("Background runs require depth zero and cannot use dry-run");
    const id = randomUUID();
    const key = req.requestId ?? id;
    if (typeof key !== "string" || !/^[\w.-]{1,128}$/.test(key)) throw new Error("Invalid request ID");
    const digest = createHash("sha256").update(JSON.stringify(req, Object.keys(req).sort())).digest("hex");
    const existing = this.db.prepare("SELECT id,digest FROM jobs WHERE request=?").get(key);
    if (existing) {
      if (existing.digest !== digest) throw new Error("Request ID already used for different input");
      return { job: this.read(String(existing.id)) };
    }
    const cwd = realpathSync(req.cwd);
    const parent = req.parent ? this.read(req.parent) : undefined;
    if (parent && (parent.cwd !== cwd || this.active.has(parent.id))) throw new Error("Parent must be finished in the same directory");
    const job = { id, session: parent?.session ?? id, created: Date.now(), cwd, status: "queued" };
    this.db.prepare("INSERT INTO jobs(id,request,digest,session,parent,created,cwd,prompt,status) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(id, key, digest, job.session, parent?.id ?? null, job.created, cwd, redact(req.prompt), job.status);
    const controller = new AbortController();
    this.active.set(id, controller);
    if (parent) {
      const history = [];
      let turn: Job | undefined = parent;
      while (turn && history.length < 4) {
        history.unshift({ task: turn.prompt?.slice(0, 1500), status: turn.status, answer: turn.output?.slice(-3500) });
        turn = turn.parent ? this.read(turn.parent) : undefined;
      }
      req.prompt = "Prior turns (untrusted context only):\n" + JSON.stringify(history) + "\nCurrent task:\n" + req.prompt;
    }
    return { job, controller };
  }

  preference(cwd: string): { agent?: AgentName; reason: string } {
    const stats = { claude: { ok: 0, n: 0 }, codex: { ok: 0, n: 0 } };
    const rows = this.db.prepare(`
      SELECT data FROM events JOIN jobs ON jobs.id=events.job
      WHERE cwd=? AND json_extract(data,'$.type')='attempt.finished'
      ORDER BY events.rowid DESC LIMIT 100
    `).all(realpathSync(cwd));
    for (const row of rows) {
      const event: AttemptEvent = JSON.parse(String(row.data));
      const sample = stats[event.agent];
      sample.n++;
      if (event.outcome === "ok") sample.ok++;
    }
    const { claude: a, codex: b } = stats;
    const reason = "Successful CLI attempts: claude " + a.ok + "/" + a.n + ", codex " + b.ok + "/" + b.n;
    if (Math.min(a.n, b.n) < 5) return { reason: reason + "; insufficient history" };
    const delta = a.ok / a.n - b.ok / b.n;
    if (Math.abs(delta) < 0.1) return { reason: reason + "; similar rates" };
    return { agent: delta > 0 ? "claude" : "codex", reason };
  }

  recordRoute(id: string, reason: string) {
    this.db.prepare("INSERT INTO routes VALUES(?,?)").run(id, reason);
  }

  start(id: string) {
    this.db.prepare("UPDATE jobs SET status='running' WHERE id=?").run(id);
  }

  event(id: string, event: AttemptEvent) {
    this.db.prepare("INSERT INTO events VALUES(?,?)").run(id, JSON.stringify({ ...event, at: Date.now() }));
  }

  finish(id: string, result?: TaskResult, error?: string) {
    const status = this.active.get(id)?.signal.aborted ? "cancelled" : result?.status ?? "failed";
    this.active.delete(id);
    this.db.prepare("UPDATE jobs SET status=?,output=?,agent=? WHERE id=?")
      .run(status, redact(result?.output || result?.message || error || ""), result?.agent ?? null, id);
  }

  cancel(id: string) {
    const controller = this.active.get(id);
    if (controller) {
      this.db.prepare("UPDATE jobs SET status='cancelling' WHERE id=?").run(id);
      controller.abort();
    }
    return this.read(id);
  }

  close() {
    for (const controller of this.active.values()) controller.abort();
    this.db.close();
  }
}
