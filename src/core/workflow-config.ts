import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Config } from "./types.js";

export const worker = z.enum(["claude", "codex", "copilot", "cursor", "antigravity", "grok"]);
const schema = z.object({
  cwd: z.string().startsWith("/"),
  steps: z.array(z.string().min(1)).min(1).max(12),
  checks: z.array(z.array(z.string()).min(1)).min(1).max(8),
  repairs: z.number().int().min(0).max(3).default(0),
  maxTokens: z.number().int().positive().optional(),
}).strict();

function plansAt(path: string): Record<string, unknown> {
  const plans = JSON.parse(readFileSync(path, "utf8"));
  if (!plans || typeof plans !== "object" || Array.isArray(plans)) throw new Error("Expected workflows.json object");
  return plans;
}

export function loadPlan(home: string, name: string, cwd: string) {
  const plans = plansAt(join(home, "workflows.json"));
  if (!Object.hasOwn(plans, name)) throw new Error("Unknown workflow");
  const plan = schema.parse(plans[name]);
  if (realpathSync(cwd) !== plan.cwd) throw new Error("Workflow directory is not approved");
  return plan;
}

export function assignments(steps: string[], config: Config, startWith?: string) {
  return steps.map((step, i) => {
    const [role, value, extra] = step.split("=");
    if (extra !== undefined || !Object.hasOwn(config.roles, role)) throw new Error("Unknown workflow role " + step);
    const configured = worker.optional().parse(value);
    const agent = i === 0 && startWith !== undefined ? worker.parse(startWith) : configured;
    const def = config.roles[role];
    if (def.needs.length && agent && agent !== (def.agent ?? "codex")) throw new Error("Cannot switch capability role " + role);
    return { role, agent, label: agent ? role + "=" + agent : role };
  });
}

export function savePlan(home: string, name: string, cwd: string, steps: string[], checks: string[][], config: Config) {
  if (!/^[\w-]+$/.test(name)) throw new Error("Invalid workflow name");
  const plan = schema.parse({ cwd: realpathSync(cwd), steps, checks });
  assignments(steps, config);
  mkdirSync(home, { recursive: true });
  const path = join(home, "workflows.json");
  const plans = existsSync(path) ? plansAt(path) : {};
  if (Object.hasOwn(plans, name)) throw new Error("Workflow exists. Edit workflows.json or choose another name");
  const tmp = path + "." + process.pid;
  writeFileSync(tmp, JSON.stringify({ ...plans, [name]: plan }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(tmp, path);
  return path;
}
