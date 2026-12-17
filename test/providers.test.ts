import { expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/core/config.js";
import { providers } from "../src/core/providers.js";

it.each(["claude", "codex"] as const)("delegates %s without streaming structured output", async agent => {
  const provider = providers[agent];
  const response = agent === "claude" ? '{"result":"done"}' :
    '{"type":"thread.started","thread_id":"x"}\n{"type":"item.completed","item":{"type":"agent_message","text":"done"}}';
  const result = await provider.execute(DEFAULT_CONFIG.agents[agent], {}, "hello", {
    cwd: "/", depth: 0, onChunk: () => {},
  }, async (_, args, prompt, opts) => {
    expect(opts.onChunk).toBeUndefined();
    expect(prompt).toBe("hello");
    expect(args).toContain("--");
    return { stdout: response, stderr: "", exitCode: 0 };
  });
  expect(result.parsed.text).toBe("done");
  expect(result.outcome).toBe("ok");
});

it("honors a Claude error envelope even on exit zero", async () => {
  const res = await providers.claude.execute(DEFAULT_CONFIG.agents.claude, {}, "hello",
    { cwd: "/", depth: 0 }, async () => ({
      stdout: '{"is_error":true,"result":"rate limit"}', stderr: "", exitCode: 0,
    }));
  expect(res.outcome).toBe("limited");
});
