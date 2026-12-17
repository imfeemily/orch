import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { workflow } from "../core/workflow.js";
import { runRoles } from "../core/team.js";
import { runCommand } from "../core/runner.js";
import type { TaskResult } from "../core/types.js";

const schema = z.object({
  cwd: z.string().startsWith("/"),
  steps: z.array(z.string().min(1)).min(1).max(12),
  checks: z.array(z.array(z.string()).min(1)).min(1).max(8),
  repairs: z.number().int().min(0).max(3).default(0),
  maxTokens: z.number().int().positive().optional(),
}).strict();

export async function runWorkflow(home: string, name: string, deps: Parameters<typeof runRoles>[0],
  cwd: string, task: string, signal: AbortSignal, progress: (text: string) => void): Promise<TaskResult> {
  const plans = JSON.parse(readFileSync(join(home, "workflows.json"), "utf8"));
  if (!Object.hasOwn(plans, name)) throw new Error("Unknown workflow");
  const plan = schema.parse(plans[name]);
  if (realpathSync(cwd) !== plan.cwd) throw new Error("Workflow directory is not approved");
  for (const role of plan.steps) {
    if (!Object.hasOwn(deps.config.roles, role)) throw new Error("Unknown workflow role " + role);
  }
  const attempts: TaskResult["attempts"] = [];
  const report = await workflow(plan, task, async (role, prompt) => {
    signal.throwIfAborted();
    progress("role " + role);
    const step = await runRoles(deps, { role, cwd, task: prompt, signal, depth: 0 });
    attempts.push(...step.attempts);
    return step;
  }, async () => {
    for (const [command, ...args] of plan.checks) {
      signal.throwIfAborted();
      progress("checking " + command);
      const result = await runCommand(command, args, "", { cwd, depth: 0, signal, timeoutMs: 120000 });
      if (result.exitCode !== 0) return (result.stdout + "\n" + result.stderr).slice(-6000);
    }
    return null;
  });
  return {
    status: report.status === "verified" ? "ok" : "failed",
    output: [report.status, report.output, report.feedback].filter(Boolean).join("\n"),
    agent: attempts.at(-1)?.agent ?? null, attempts, failedOver: false,
  };
}
