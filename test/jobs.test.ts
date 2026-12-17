import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Jobs } from "../src/daemon/jobs.js";

it("uses only sufficient local samples and recovers interrupted jobs without replay", () => {
  const cwd = mkdtempSync(join(tmpdir(), "orch-db-"));
  const path = join(cwd, "orch.db");
  const jobs = new Jobs(path);
  const req = { type: "run" as const, background: true, depth: 0, cwd, prompt: "secret=abcd" };
  const { job } = jobs.submit(req);
  jobs.start(job.id);
  expect(jobs.preference(cwd).agent).toBeUndefined();
  for (let i = 0; i < 6; i++) {
    for (const agent of ["claude", "codex"] as const) {
      jobs.event(job.id, { type: "attempt.finished", agent, attemptId: agent+i, outcome: agent === "claude" ? "failed" : "ok" });
    }
  }
  expect(jobs.preference(cwd).agent).toBe("codex");
  expect(jobs.preference(tmpdir()).agent).toBeUndefined();
  jobs.close();
  const reopened = new Jobs(path);
  expect(reopened.read(job.id)).toMatchObject({ status: "interrupted", prompt: "secret=[redacted]" });
  reopened.close();
});

it("cancels queued requests without starting the provider", () => {
  const jobs = new Jobs(":memory:");
  const { job, controller } = jobs.submit({ type: "run", background: true, depth: 0, cwd: tmpdir(), prompt: "a" });
  expect(jobs.cancel(job.id).status).toBe("cancelling");
  expect(controller?.signal.aborted).toBe(true);
  jobs.finish(job.id);
  expect(jobs.read(job.id).status).toBe("cancelled");
  jobs.close();
});

it("imports legacy metadata once, preserves the original and makes a private backup", async () => {
  const {readFileSync, writeFileSync, statSync} = await import("node:fs");
  const cwd = mkdtempSync(join(tmpdir(), "orch-migrate-"));
  const raw = JSON.stringify({jobs:[{agent:"codex",status:"ok",at:1,promptPreview:"secret=hidden"}],cooldowns:{}});
  writeFileSync(join(cwd,"state.json"),raw);
  writeFileSync(join(cwd,"usage.jsonl"),'{"agent":"codex","at":1}\n');
  const jobs = new Jobs(join(cwd,"orch.db"));
  expect(jobs.migrate(cwd)).toEqual({jobs:1,usage:1});
  expect(jobs.migrate(cwd)).toEqual({jobs:0,usage:0});
  expect(readFileSync(join(cwd,"state.json"),"utf8")).toBe(raw);
  expect(statSync(join(cwd,"legacy-backup","state.json")).mode & 0o777).toBe(0o600);
  jobs.close();
});
