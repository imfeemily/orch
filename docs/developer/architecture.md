# Architecture

orch is a pure library (`core`) wrapped by a daemon, with two thin clients (CLI and MCP server). Nothing in `core` knows about sockets or the CLI.

```
 CLI ──────┐               ┌─ router
           ├─ ~/.orch/sock ┤  runner (spawns agents)
 MCP ──────┘   daemon      │  detector, reset time
                           │  handoff (prompt + git)
                           └─ state.json
```

## Modules

| Path | Responsibility |
|---|---|
| `src/core/types.ts` | Shared types: `Config`, `RunFn`, `TaskResult`, `Outcome`, ... |
| `src/core/config.ts` | Defaults, YAML loading and merge, validation, `initConfig`, `orchHome` |
| `src/core/router.ts` | `pickRoute`: rule match, cooldown skip, model/effort for the rule's agent, context name for either agent |
| `src/core/agent-args.ts` | `buildAgentArgs`: insert model/effort and context-preset flags before the `--` guard |
| `src/core/runner.ts` | `runCommand`: spawn without a shell, stream stdout, timeout, abort, `ORCH_DEPTH` |
| `src/core/detector.ts` | `classify`: `ok`, `limited`, `auth` or `failed` from exit code and output |
| `src/core/output.ts` | `parseAgentOutput`: the answer, error text and token usage from Claude JSON, Codex JSONL or plain text; anything unexpected falls back to the raw text |
| `src/core/usage.ts` | `Ledger` (`usage.jsonl`, never throws), `summarize`, `billableTokens`, `parseDuration` |
| `src/core/roles.ts` | `planRoles` (role, list or team to ordered names), `buildRolePrompt`, `extractHandoff`, `capHandoffs` |
| `src/core/select-roles.ts` | `selectRoles`: keyword rules that pick roles from a prompt (question gives none; capped by priority); no model call |
| `src/core/readiness.ts` | `createReadinessChecker`: installed, logged in, capability and cooldown checks with free commands, cached for 60 seconds |
| `src/core/team.ts` | `runRoles`: the single-role, team and dry-run flows; runs each role as a `runTask`, writes artifacts, applies the failure and abort rules |
| `src/core/reset.ts` | `parseResetTime`: reset time from a limit message (clock, epoch, relative) |
| `src/core/handoff.ts` | `buildHandoff`: original prompt, `git status`, diff or `--stat`, summary |
| `src/core/state.ts` | `StateStore`: cooldowns and the last 50 jobs, atomic JSON writes |
| `src/core/orchestrator.ts` | `runTask`: the whole flow, one failover, recursion guard |
| `src/daemon/*` | Socket server, client helpers (`sendRequest`, `connectOrStart`), protocol types |
| `src/cli/*` | `parseArgs`, shared `USAGE` text, the `orch` entry point |
| `src/mcp/index.ts` | MCP stdio server exposing `orch_run` and `orch_status` |

## Data flow of `runTask`

1. Reject when `depth >= 1` (an orch-started agent called orch).
2. `pickRoute` chooses an agent that is not cooling down, plus the matching rule's model/effort/context. An explicit `context` on the request wins over the rule's; an unknown name is rejected before anything runs. The preset's flags for the chosen agent are added to its argv, and a failover uses the same preset name with the other agent's flags. All agents cooling returns status `unavailable`.
3. `runAttempt` builds argv with `buildAgentArgs`, runs it, **parses the output** into answer, error text and usage, then **scrubs the prompt out of that text** (CLIs echo it, and the handoff text itself contains "rate limit") before classifying. Every attempt is appended to the usage ledger. JSON agents are not streamed: their raw stdout is machine output, so the CLI prints the final answer once.
4. `limited` sets a cooldown: the parsed reset time, else `defaultCooldownSec`.
5. On anything but `ok`: if the caller aborted, stop. If the other agent is cooling, return `failed`. Otherwise build the handoff (asking the first agent for a summary only after a plain `failed`) and run the other agent once, without the rule's model.
6. Every outcome except `rejected` appends a job record.

## Classification

`classify` checks, in order: exit code 0 is `ok`; a `limitPatterns` match is `limited`; an `authPatterns` match is `auth`; anything else is `failed`. Only stderr and the **last 20 lines of the parsed output** (the agent's error text when it reported one, otherwise its answer) are searched, so an agent's work text that mentions "rate limit" cannot trigger a cooldown.

## Daemon protocol

Newline-delimited JSON over `~/.orch/sock` (mode 0600).

- Requests: `{type:"run", prompt, cwd, depth}`, `{type:"status"}`, `{type:"shutdown"}`
- Replies: zero or more `{type:"chunk", text}` then one of `result`, `status`, `ok`, `error`

The server validates `cwd` (absolute, existing directory). Each connection owns an `AbortController`; closing the socket aborts the running agent and prevents failover.

A client starts the daemon on demand (`connectOrStart`) after loading the config itself, so a broken config fails loudly in the client instead of silently in the background.

## State

`~/.orch/state.json`: `{ cooldowns: { claude?: ms, codex?: ms }, jobs: JobEntry[] }`. Missing or corrupt files read as empty. Writes go to a temp file and are renamed.

## Roles

A role is config, not an engine: `runRoles` plans the role names (`planRoles`), checks readiness for roles that need a capability, and calls `runTask` once per role with `role` set. In `runTask` a role replaces the rule lookup (`pickRoleRoute`): its agent, model, effort and context apply, its `agentArgs` for the running agent are added before the `--` guard, and a role that needs a capability never fails over. Roles in a team run in sequence, except that adjacent read-only roles (`writes: false`) run together in batches of at most `pipeline.maxParallel` (`groupSteps` and `Promise.all`; each batch starts from the same handoff snapshot and is folded back in plan order, so reports do not depend on which call finishes first); each role's full answer is saved to `.orch/runs/<run-id>/<role>.md` and a short handoff (the `## Handoff` section, or the last 1,500 characters) is passed on within `pipeline.handoffChars`. The run id is also the ledger `taskId`, so `orch usage --by role` groups a team's calls. Roles that need a capability get an assets directory (`.orch/runs/<run-id>/assets/<role>/`) created by orch and named in their prompt; the files found there afterwards are reported as the role's `assets`, never names taken from model text. `runAuto` wraps `runRoles`: `selectRoles` picks the roles (a question picks none and runs one plain `runTask`) and the selection is attached to the result. The daemon uses `runAuto` when a request has `auto: true`, or when `auto.enabled` is set, the request has no selector and `auto` is not `false`. Team runs report progress through `TeamRequest.onProgress`; the daemon forwards it as `progress` messages next to `chunk`, and the CLI prints them on stderr. `plan-report.ts` lives in `src/core` because both the CLI and the MCP server format plans with it. Files are written owner-only, state and ledger writes are best-effort, and a second daemon start is stopped by a lock file.

Plain `orch run` never touches this path: with `auto.enabled` false and no role field the daemon calls only `runTask`.

## Usage ledger

`~/.orch/usage.jsonl` is an append-only JSON Lines file with one entry per attempt (`at`, `taskId`, `agent`, `model?`, `outcome`, `usage?`, `durationMs`, `promptChars`). A failover writes two entries with the same `taskId`. Writes never throw, corrupt lines are skipped on read, and the daemon trims entries older than 90 days at start. `orch usage` and `orch status` read the file directly; no daemon round trip.

Token units: `inputTokens` excludes cache reads (Claude's cache creation counts as input; Codex's cached input is subtracted), and `billableTokens = inputTokens + outputTokens`.

## Design decisions worth knowing

- **Single failover.** More hops waste tokens and risk ping-pong.
- **Cooldown only for limits.** A plain failure should not bench a healthy agent.
- **Model names are not portable.** A rule's `model` is used only with that rule's agent.
- **No shell, one argv element.** The prompt can contain anything; `--` keeps it from being parsed as a flag.
- **Config is read once** by the daemon; restart after editing.

## Workspace queue

Each daemon owns an in-memory FIFO keyed by the nearest ancestor containing a .git file or directory after resolving symlinks. The fallback is the canonical cwd. The queue covers the entire request including team steps and failover. A finally block releases the slot even on errors. Recursive requests bypass admission so the depth guard can reject them without waiting on the parent.

The provider registry in `core/providers.ts` shares a CLI adapter across Claude and Codex, applying configured argument templates and output decoders. Each task attempt emits start and finish events with a unique ID.

Background requests use daemon/jobs.ts. The daemon records a unique receipt before execution, tracks attempts in SQLite and owns the abort controller. The next opening of the database marks abandoned requests interrupted. Foreground state.json and usage.jsonl are unchanged. SQLite loads lazily.

## Persisted execution and safety

The socket accepts jobs, inspect, cancel, migrate and rollback alongside run, status and shutdown. Durable runs return a receipt before the queue admits them. Duplicate keys use a digest of the request. Only the owner of the daemon socket opens the store. Shutdown refuses new work and waits for admitted work before closing the socket. External processes can outlive a crash.

An adaptive run changes only the default provider for its request. The router still checks rules and cooldowns. Session context carries up to four bounded turns. Native mode uses an exact provider UUID for standard CLI templates. The handoff includes observed pre-attempt status and current status. Neither observation attributes edits to an author.

The checkpoint stores HEAD and a hash of the final tracked text patch. The restore command regenerates the patch under the daemon queue and checks the hash before invoking git apply in reverse. This cannot exclude external file writers.

Workflow definitions come from the daemon home and require an approved canonical directory. The queue covers every sequential step and verification attempt. Reported token thresholds apply between roles. The dashboard reads the latest 100 job summaries and displays only IDs, creation times, statuses and selected attempt metadata.

A client sends background and workflow runs as `submit` on the wire. This makes legacy daemons reject the message before starting an ordinary task.

Structured handoff reports use bounded allowlisted string arrays with a fallback for older text summaries. When a session UUID is available it replaces the default last-session selector for summary calls.

Abort signals remove waiting clients from the FIFO without releasing the active slot.

Role routing uses built-in agent preferences merged with YAML overrides. Before adding prior session context, the daemon checks the current request for artwork intent. A standalone designer uses the single-role readiness check. Mixed selections retain the designer first under the cap and include saved asset paths in bounded handoffs.

### Workflow assignments

CLI and MCP send a workflow name and optional startWith. The daemon validates all assignments before execution. Explicit built-in assignments use a request-local strictAgent role copy. External workers receive a role prompt through RunFn and return plain text without native attempts or usage. Dry runs resolve assignments without calling workers or checks. Only the local CLI exposes setup and shipping. Shipping reruns checks independently of daemon jobs, compares HEAD and index trees, and pushes the exact local commit after checking its parent and tree. It has no workspace lock. Use an exclusive checkout.
