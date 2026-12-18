import { expect, it } from "vitest";
import { workflow } from "../src/core/workflow.js";

it("orders dependencies, repairs once and requires successful verification", async () => {
  const steps: string[] = [];
  let checks = 0;
  const result = await workflow({ steps: ["architecture", "developer"], repairs: 1 }, "task",
    async (role, prompt) => {
      steps.push(role);
      if (steps.length === 3) expect(prompt).toContain("failed test");
      return { status: "ok", output: "answer" };
    }, async () => ++checks === 1 ? "failed test" : null);
  expect(steps).toEqual(["architecture", "developer", "developer"]);
  expect(result.status).toBe("verified");
  expect(checks).toBe(2);
});

it("stops at the token budget instead of retrying indefinitely", async () => {
  const result = await workflow({ steps: ["developer"], repairs: 2, maxTokens: 10 }, "task",
    async () => ({ status: "ok", output: "", usage: { inputTokens: 9, outputTokens: 1, cacheReadTokens: 0 } }),
    async () => "error");
  expect(result.status).toBe("budget_exhausted");
  expect(result.tokens).toBe(10);
});

it("accepts an explicit CLI prefix for a workflow worker", async () => {
  const { parseArgs } = await import("../src/cli/args.js");
  expect(parseArgs(["worker", "copilot", "copilot", "-p"])).toEqual({ name: "worker", worker: "copilot", argv: ["copilot", "-p"] });
});

it("preserves other plans, refuses duplicate setup and resolves every first worker", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { DEFAULT_CONFIG } = await import("../src/core/config.js");
  const { assignments, savePlan, loadPlan } = await import("../src/core/workflow-config.js");
  const home = mkdtempSync(join(tmpdir(), "plan-"));
  const save = (name: string) => savePlan(home, name, home, ["developer=claude", "tester=codex"], [["npm", "test"]], DEFAULT_CONFIG);
  save("one");
  save("two");
  expect(() => save("one")).toThrow(/exists/);
  const plan = loadPlan(home, "one", home);
  for (const agent of ["codex", "claude", "copilot", "cursor", "antigravity", "grok"]) {
    expect(assignments(plan.steps, DEFAULT_CONFIG, agent).map(step => step.agent)).toEqual([agent, "codex"]);
  }
  expect(() => assignments(plan.steps, DEFAULT_CONFIG, "unknown")).toThrow();
});
