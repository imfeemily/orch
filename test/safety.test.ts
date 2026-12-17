import { getEventListeners } from "node:events";
import { expect, it } from "vitest";
import { redact } from "../src/core/redact.js";
import { runCommand } from "../src/core/runner.js";

it("masks JSON, environment assignments and quoted credentials without losing other fields", () => {
  const masked = redact('{"password":"hide this","safe":3}\nOPENAI_API_KEY=hide\nAuthorization: Bearer hide');
  expect(masked).not.toContain("hide");
  expect(masked).toContain('"safe":3');
});

it("never launches an already cancelled command", async () => {
  const result = await runCommand("no-such-cli", [], "", {cwd:process.cwd(),depth:0,signal:AbortSignal.abort()});
  expect(result.stderr).toContain("aborted");
});

it("does not accumulate signal listeners during long sessions", async () => {
  const { signal } = new AbortController();
  await runCommand(process.execPath, ["--version"], "", { cwd: process.cwd(), depth: 0, signal });
  expect(getEventListeners(signal, "abort")).toHaveLength(0);
});
