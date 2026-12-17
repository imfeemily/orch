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
  sessionId?: string;
  tokens?: number;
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
  sessionId(config: AgentConfig, stdout: string): string | undefined;
  resumeArgs(config: AgentConfig, id: string): string[];
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function cli(agent: AgentName): ProviderAdapter {
  const claude = agent === "claude";
  const format = claude ? "claude-json" : "codex-jsonl";
  return {
    execute,
    sessionId(config, stdout) {
      if (config.output !== format) return;
      try {
        const data = JSON.parse(claude ? stdout : stdout.trimStart().split("\n", 1)[0]);
        const id = claude ? data.session_id : data.type === "thread.started" ? data.thread_id : undefined;
        if (typeof id === "string" && uuid.test(id)) return id;
      } catch { /* plain text fallback */ }
    },
    resumeArgs(config, id) {
      const expected = claude ? ["-p", "--output-format", "json", "--", "{prompt}"] : ["exec", "--json", "--", "{prompt}"];
      if (!uuid.test(id) || config.output !== format || JSON.stringify(config.args) !== JSON.stringify(expected)) {
        throw new Error("Native resume requires the standard provider arguments and a session UUID");
      }
      return claude ? ["--resume", id, ...config.args] : ["exec", "resume", "--json", id, "--", "{prompt}"];
    },
  };
}

export const providers: Record<AgentName, ProviderAdapter> = {
  claude: cli("claude"),
  codex: cli("codex"),
};
