import { buildAgentArgs, type ModelChoice } from "./agent-args.js";
import { classify, relevantText } from "./detector.js";
import { parseAgentOutput } from "./output.js";
import type { AgentConfig, AgentName, Outcome, RunFn, RunOptions } from "./types.js";

export interface AttemptEvent {
  type: "attempt.started" | "attempt.finished";
  attemptId: string;
  agent: AgentName;
  outcome?: Outcome;
  durationMs?: number;
}

async function execute(cfg: AgentConfig, choice: ModelChoice, prompt: string, opts: RunOptions, run: RunFn) {
  const result = await run(cfg.command, buildAgentArgs(cfg, choice), prompt, {
    ...opts,
    onChunk: cfg.output === "text" ? opts.onChunk : undefined,
    ...(cfg.timeoutSec ? { timeoutMs: cfg.timeoutSec * 1000 } : {}),
  });
  const parsed = parseAgentOutput(cfg.output, result.stdout);
  // Echoed handoff prompts can themselves mention a rate limit.
  const scrub = (s: string) => s.split(prompt).join("");
  const judged = {
    exitCode: cfg.output === "claude-json" && parsed.errorText && result.exitCode === 0 ? 1 : result.exitCode,
    stdout: scrub(parsed.errorText ?? parsed.text),
    stderr: scrub(result.stderr),
  };
  return { result, parsed, outcome: classify(judged, cfg.limitPatterns, cfg.authPatterns), detail: relevantText(judged) };
}

export interface ProviderAdapter {
  execute: typeof execute;
}

export const providers: Record<AgentName, ProviderAdapter> = {
  claude: { execute },
  codex: { execute },
};
