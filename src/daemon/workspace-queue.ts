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

/** A queued cancellation removes only that waiter. Ownership stays with the active run. */
export class WorkspaceQueue {
  private readonly queues = new Map<string, Array<() => void>>();

  acquire(cwd: string, signal?: AbortSignal): Promise<() => void> {
    signal?.throwIfAborted();
    const key = workspaceKey(cwd);
    const queue = this.queues.get(key) ?? [];
    this.queues.set(key, queue);
    return new Promise((resolve, reject) => {
      const cancel = () => {
        const index = queue.indexOf(grant);
        if (index >= 0) queue.splice(index, 1);
        reject(signal?.reason);
      };
      const grant = () => {
        signal?.removeEventListener("abort", cancel);
        resolve(() => {
          if (queue[0] !== grant) return;
          queue.shift();
          if (queue.length) queue[0]();
          else this.queues.delete(key);
        });
      };
      queue.push(grant);
      if (queue.length === 1) grant();
      else signal?.addEventListener("abort", cancel, { once: true });
    });
  }
}
