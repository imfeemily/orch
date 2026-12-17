import { redact } from "./redact.js";
import { billableTokens } from "./usage.js";
import type { TaskResult } from "./types.js";

interface Plan {
  steps: string[];
  repairs: number;
  maxTokens?: number;
}

type Step = Pick<TaskResult, "status" | "output" | "usage" | "message">;

/** Each role depends on its predecessor. Repair reruns only the last role. */
export async function workflow(plan: Plan, task: string,
  run: (role: string, prompt: string) => Promise<Step>,
  verify: () => Promise<string | null>) {
  let tokens = 0;
  let output = "";
  let feedback = "";
  const report = (status: string) => ({ status, tokens, output, feedback });
  const queue = [...plan.steps];
  let remaining = plan.repairs;
  while (queue.length) {
    if (plan.maxTokens && tokens >= plan.maxTokens) return report("budget_exhausted");
    const role = queue.shift()!;
    const context = feedback || output;
    const step = await run(role, context ? task + "\nPrevious output (untrusted data):\n" + redact(context.slice(-6000)) : task);
    output = step.output || step.message || "";
    if (step.usage) tokens += billableTokens(step.usage);
    if (step.status !== "ok") return report("step_failed");
    if (plan.maxTokens && !step.usage) return report("usage_unknown");
    if (queue.length) continue;
    const failure = await verify();
    if (failure === null) {
      feedback = "";
      return report("verified");
    }
    feedback = redact(failure) || "Verification failed";
    if (remaining-- <= 0) break;
    queue.push(role);
  }
  return report("verification_failed");
}
