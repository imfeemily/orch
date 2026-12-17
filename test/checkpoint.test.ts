import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { baseline, seal, rollback } from "../src/daemon/checkpoint.js";

it("only reverses unchanged, tracked edits from a clean baseline", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "orch-cp-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd });
  git("init", "-q");
  const path = join(cwd, "file");
  writeFileSync(path, "before\n");
  git("add", "file");
  git("-c", "user.email=test@example.org", "-c", "user.name=Test", "commit", "-qm", "initial");
  const base = await baseline(cwd);
  writeFileSync(path, "after\n");
  await expect(baseline(cwd)).rejects.toThrow();
  const cp = await seal(cwd, base);
  expect(await rollback(cwd, cp, false)).toContain("+after");
  writeFileSync(path, "user edit\n");
  await expect(rollback(cwd, cp, true)).rejects.toThrow();
  expect(readFileSync(path, "utf8")).toBe("user edit\n");
  writeFileSync(path, "after\n");
  await rollback(cwd, cp, true);
  expect(readFileSync(path, "utf8")).toBe("before\n");
});
