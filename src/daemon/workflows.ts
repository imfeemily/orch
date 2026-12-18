import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { workflow } from "../core/workflow.js";
import { assignments, loadPlan } from "../core/workflow-config.js";
import { buildRolePrompt } from "../core/roles.js";
import { runRoles } from "../core/team.js";
import { runCommand } from "../core/runner.js";
import type { TaskResult } from "../core/types.js";

export async function verify(checks: string[][], cwd: string, signal: AbortSignal, progress: (text: string) => void) {
  for (const [command, ...args] of checks) {
    signal.throwIfAborted();
    progress("checking " + command);
    const result = await runCommand(command, args, "", { cwd, depth: 0, signal, timeoutMs: 120000 });
    if (result.exitCode !== 0) return (result.stdout + "\n" + result.stderr).slice(-6000);
  }
  return null;
}

export async function runWorkflow(home: string, name: string, deps: Parameters<typeof runRoles>[0],
  cwd: string, task: string, signal: AbortSignal, progress: (text: string) => void,
  startWith?: string, dryRun?: boolean): Promise<TaskResult> {
  const plan = loadPlan(home, name, cwd);
  const { config } = deps;
  const steps = assignments(plan.steps, config, startWith);
  const labels = steps.map(s => s.label);
  const attempts: TaskResult["attempts"] = [];
  if (dryRun) return {
    status: "ok", output: [labels.join(" -> "), ...plan.checks.map(args => JSON.stringify(args)),
      "repairs=" + plan.repairs, "maxTokens=" + (plan.maxTokens ?? "none")].join("\n"),
    agent: null, attempts, failedOver: false,
  };
  let last: TaskResult["agent"] = null;
  let failedOver = false;
  const report = await workflow({ ...plan, steps: labels }, task, async (label, prompt) => {
    signal.throwIfAborted();
    progress("role " + label);
    const { role, agent } = steps.find(s => s.label === label)!;
    const def = config.roles[role];
    if (agent && agent !== "claude" && agent !== "codex") {
      last = null;
      const path = join(home, "workers", agent + ".json");
      const registered = existsSync(path);
      const prefix = registered ? [fileURLToPath(new URL("./worker.js", import.meta.url)), path] : [];
      const result = await deps.run(registered ? process.execPath : "orch-" + agent,
        [...prefix, "--", "{prompt}"], buildRolePrompt(def, prompt, [], false),
        { cwd, depth: 0, signal, timeoutMs: 600000 });
      return result.exitCode === 0 ? { status: "ok", output: result.stdout }
        : { status: "failed", output: agent + " failed: " + (result.stderr || result.stdout) };
    }
    const scoped = agent ? { ...config, roles: { ...config.roles, [role]: { ...def, agent, strictAgent: true } } } : config;
    const step = await runRoles({ ...deps, config: scoped }, { role, cwd, task: prompt, signal, depth: 0 });
    last = step.agent;
    failedOver ||= step.failedOver;
    attempts.push(...step.attempts);
    return step;
  }, () => verify(plan.checks, cwd, signal, progress));
  return {
    status: report.status === "verified" ? "ok" : "failed",
    output: [report.status, labels.some(s => s.includes("=")) && labels.join(" -> "), report.output, report.feedback].filter(Boolean).join("\n"),
    agent: last, attempts, failedOver,
  };
}
