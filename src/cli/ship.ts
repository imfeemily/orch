import { execFileSync } from "node:child_process";
import { verify } from "../daemon/workflows.js";

export async function ship(cwd: string, checks: string[][], branch: string, message: string, push: boolean) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const guard = () => {
    if (!checks.length || /^(main|master)$/i.test(branch) || branch.startsWith("-") ||
        git("branch", "--show-current") !== branch || !branch || git("rev-parse", "--show-prefix"))
      throw new Error("Run from the repository root on the named feature branch");
    const status = execFileSync("git", ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignore-submodules=none"], { cwd, encoding: "utf8" });
    if (!status || status.split("\0").some(line => line && line[1] !== " "))
      throw new Error("Stage only reviewed files and resolve unstaged or untracked changes before shipping");
    return [git("rev-parse", "HEAD"), git("write-tree")];
  };
  const [head, tree] = guard();
  const failure = await verify(checks, cwd, new AbortController().signal, console.error);
  if (failure !== null) throw new Error("Verification failed " + failure);
  const [current, staged] = guard();
  if (head !== current || tree !== staged) throw new Error("HEAD or staged files changed during checks");
  console.log(git("commit", "-m", message));
  const commit = git("rev-parse", "HEAD");
  if (git("rev-parse", commit + "^{tree}") !== tree || git("show", "-s", "--format=%P", commit) !== head ||
      git("branch", "--show-current") !== branch) throw new Error("Unexpected local commit. Inspect before pushing");
  if (push) git("push", "origin", commit + ":refs/heads/" + branch);
}
