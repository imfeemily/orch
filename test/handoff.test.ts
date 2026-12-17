import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INLINE_DIFF_MAX_CHARS, buildHandoff } from "../src/core/handoff.js";

function gitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "orch-git-"));
  const git = (...a: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir });
  git("init", "-q");
  writeFileSync(join(dir, "a.txt"), "one\n");
  git("add", "a.txt");
  git("commit", "-qm", "init");
  return dir;
}

describe("buildHandoff", () => {
  it("includes the original prompt, status and diff", async () => {
    const dir = gitRepo();
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
    const out = await buildHandoff({
      prompt: "add two to a.txt",
      cwd: dir,
      previousAgent: "claude",
      reason: "limited",
    });
    expect(out).toContain("add two to a.txt");
    expect(out).toContain("claude");
    expect(out).toContain("M a.txt");
    expect(out).toContain("+two");
  });

  it("says the diff is unavailable instead of claiming there are no changes when git cannot produce it", async () => {
    const fake = async (args: string[]) => (args[0] === "status" ? " M big.bin\n" : null);
    const out = await buildHandoff({ prompt: "p", cwd: "/x", previousAgent: "claude", reason: "failed", git: fake });
    expect(out).toContain("M big.bin");
    expect(out).toContain("diff unavailable");
    expect(out).not.toContain("(no changes)");
  });

  it("works outside a git repo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orch-nogit-"));
    const out = await buildHandoff({ prompt: "p", cwd: dir, previousAgent: "codex", reason: "failed" });
    expect(out).toContain("Not a git repository");
    expect(out).toContain("p");
  });

  it("lists changed files instead of inlining a large diff", async () => {
    const dir = gitRepo();
    writeFileSync(join(dir, "a.txt"), "x".repeat(INLINE_DIFF_MAX_CHARS * 3) + "\n");
    const out = await buildHandoff({ prompt: "p", cwd: dir, previousAgent: "claude", reason: "limited" });
    expect(out).toContain("diff too large to inline");
    expect(out).toContain("a.txt |");
    expect(out).not.toContain("x".repeat(500));
    expect(out.length).toBeLessThan(INLINE_DIFF_MAX_CHARS);
  });

  it("explains an auth failure in the handoff", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orch-nogit-"));
    const out = await buildHandoff({ prompt: "p", cwd: dir, previousAgent: "claude", reason: "auth" });
    expect(out).toContain("could not authenticate");
  });

  it("includes a summary when provided", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orch-nogit-"));
    const out = await buildHandoff({
      prompt: "p",
      cwd: dir,
      previousAgent: "claude",
      reason: "limited",
      summary: "finished steps 1-2",
    });
    expect(out).toContain("Summary from previous agent");
    expect(out).toContain("finished steps 1-2");
  });
});

it("separates pre-existing changes and masks tokens in the handoff", async () => {
  const handoff = await buildHandoff({ prompt: "fix", cwd: "/", previousAgent: "claude",
    reason: "limited", before: " M old.ts", git: async args =>
      args[0] === "status" ? " M old.ts\n?? new.ts" : "+token=confidential" });
  expect(handoff).toContain('"before":" M old.ts"');
  expect(handoff).not.toContain("confidential");
});

it("bounds structured decisions and filters unrelated fields from agent reports", async () => {
  const summary = JSON.stringify({ decisions: ["JWT"], pending: ["verify"], other: "unrelated", completed: ["x".repeat(20000)] });
  const text = await buildHandoff({ cwd: "/", prompt: "task", previousAgent: "codex", reason: "failed", summary, git: async () => null });
  expect(text).toContain("JWT");
  expect(text).toContain("verify");
  expect(text).not.toContain("unrelated");
  expect(text.length).toBeLessThan(6000);
});
