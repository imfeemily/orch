# How it works

orch sits between your tools and the two coding agents. Everything runs on your machine, using the Claude Code and Codex subscriptions you already have.

## Architecture

![The CLI and orch-mcp reach one daemon over a Unix socket. It queues tasks, selects a provider and starts Claude Code or Codex.](/img/architecture.svg)

The terminal runs `orch` directly. MCP clients such as Claude Code, Codex and editors talk to `orch-mcp` over stdio. Both paths reach the same local daemon over a Unix socket. The dashed line shows how `orch ui` reads job status without submitting tasks.

The daemon queues runs per checkout. For each attempt the router selects a provider, and the adapter launches its CLI. The daemon stores cooldowns and recent tasks in `state.json`, usage in `usage.jsonl` and background jobs and sessions in `orch.db`.

## Failover

![A task is classified into a tier, routed and run; on a rate limit or failure orch records a cooldown, writes a handoff note and finishes on the other agent](/img/failover.svg)

When an agent hits a rate limit or fails, orch records a cooldown (using the reset time the agent reports), builds a handoff from the original prompt, your `git diff` and a short summary, and finishes the task on the other agent. With `--only` it does not fail over and tells you instead.

## Roles and teams

![Developer, then tester, then reviewer and security in parallel, collected as artifacts; the designer role uses Codex to make images](/img/roles.svg)

A team runs roles in order and passes a short handoff from each to the next. Adjacent read-only roles (reviewer, security) run in parallel, which saves time but not tokens. The designer role needs Codex because only Codex can make images. See [Roles](/guide/roles).
