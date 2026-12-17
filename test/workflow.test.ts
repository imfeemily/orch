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
