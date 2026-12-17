import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";

const exec = promisify(execFile);
async function git(cwd: string, ...args: string[]) {
  return (await exec("git", args, { cwd, maxBuffer: 4 * 1024 * 1024 })).stdout;
}

export async function baseline(cwd: string) {
  if ((await git(cwd, "rev-parse", "--show-prefix")).trim() ||
      await git(cwd, "status", "--porcelain", "-uall", "--ignore-submodules=none")) {
    throw new Error("Checkpoint requires a clean Git root");
  }
  return (await git(cwd, "rev-parse", "HEAD")).trim();
}

async function patch(cwd: string, base: string) {
  if ((await git(cwd, "rev-parse", "HEAD")).trim() !== base ||
      (await git(cwd, "rev-parse", "--show-prefix")).trim()) throw new Error("Checkout changed");
  const status = await git(cwd, "status", "--porcelain", "-z", "-uall", "--ignore-submodules=none");
  if (!status || status.split("\0").some(row => row && !row.startsWith(" M "))) {
    throw new Error("Only unstaged modifications to tracked files can be reversed");
  }
  const diff = await git(cwd, "diff", "--no-ext-diff", "--no-textconv", "--full-index", "--binary", base);
  if (!diff || diff.includes("\uFFFD") || diff.includes("GIT binary patch") || diff.includes("Subproject commit")) {
    throw new Error("Unsupported patch");
  }
  return diff;
}

const hash = (diff: string) => createHash("sha256").update(diff).digest("hex");

export async function seal(cwd: string, base: string) {
  return { base, digest: hash(await patch(cwd, base)) };
}

export async function rollback(cwd: string, cp: {base: string; digest: string}, apply: boolean) {
  const diff = await patch(cwd, cp.base);
  if (hash(diff) !== cp.digest) throw new Error("Files changed after checkpoint");
  if (apply) {
    const child = exec("git", ["apply", "--reverse", "--whitespace=nowarn"], { cwd });
    child.child.stdin?.on("error", () => {}).end(diff);
    await child;
  }
  return diff;
}
