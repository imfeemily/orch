import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

function workspaceKey(cwd: string): string {
  const start = realpathSync(cwd);
  for (let dir = start; ; dir = dirname(dir)) {
    // Linked checkouts use a .git file instead of a directory.
    if (existsSync(join(dir, ".git"))) return dir;
    if (dirname(dir) === dir) return start;
  }
}

/** One FIFO per checkout. Each tail resolves even if its request throws. */
export class WorkspaceQueue {
  private readonly tails = new Map<string, Promise<void>>();

  async acquire(cwd: string): Promise<() => void> {
    const key = workspaceKey(cwd);
    const previous = this.tails.get(key);
    let release!: () => void;
    const tail = new Promise<void>(resolve => { release = resolve; });
    this.tails.set(key, tail);
    await previous;
    return () => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
      release();
    };
  }
}
