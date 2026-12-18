import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ship } from "../src/cli/ship.js";

it("only pushes a verified staged tree on the named feature branch", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "ship-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "feature/test");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.org");
  git("commit", "--allow-empty", "-qm", "base");
  git("init", "--bare", "-q", cwd + ".git");
  git("remote", "add", "origin", cwd + ".git");
  writeFileSync(join(cwd, "file"), "code");
  git("add", "file");
  const run = (check: string[], branch = "feature/test") => ship(cwd, [check], branch, "feat: tested", true);
  await expect(run(["false"])).rejects.toThrow();
  await expect(run(["true"], "main")).rejects.toThrow();
  await expect(run([process.execPath, "-e", "require('fs').appendFileSync('file','!')"])).rejects.toThrow();
  expect(git("log", "-1", "--format=%s")).toBe("base");
  git("add", "file");
  await run(["true"]);
  expect(git("rev-parse", "origin/feature/test")).toBe(git("rev-parse", "HEAD"));
});
