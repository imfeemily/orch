# Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `Failed to authenticate: OAuth session expired` | Claude is logged out. Open `claude`, run `/login`. orch reports it as "not logged in" and fails over. |
| `The '<model>' model is not supported when using Codex with a ChatGPT account` | Wrong model slug in `~/.codex/config.toml` or in a rule. Pick one from `/model` inside `codex` and test with `codex exec -c model='"<slug>"' "say pong"`. The slug can differ from the display name. |
| `You've hit your usage limit` | A real limit. orch puts that agent on cooldown until the reset time in the message, and uses the other agent. See `orch status`. |
| `Not inside a trusted directory` (Codex) | Run in a git repository, or add `--skip-git-repo-check` to Codex's `args`. |
| `orch daemon did not start` | Run `node "$(npm root -g)/claude-codex-orch/dist/daemon/index.js"` in a terminal to see the error, often a typo in `config.yaml`. |
| `orch usage` shows nothing, or tokens stay 0 | orch fell back to plain text: you overrode `args` without the JSON flag, or the CLI changed its output format. Re-add `--output-format json` (Claude) or `--json` (Codex), or set `output: text` to stop expecting JSON. |
| A `--context` preset makes the agent fail with an unknown option | The agent CLI does not know a flag in the preset (feature names differ by version). Edit that preset under `contexts` in `~/.orch/config.yaml`, then `orch daemon stop`. |
| With `context: lean` an agent ignores your global permissions or instructions | By design: `lean` skips user-level settings. Put needed permissions in the agent's `args` (for example `--permission-mode acceptEdits`) or in the project's own settings. |
| `role "x" skipped: not logged in ...` | The role needs Codex and Codex is not ready. Follow the reason (for example `codex login`), or add `--require-codex` to stop instead of skipping. |
| `designer` skipped with `context preset disables image generation` | You passed a context preset (such as `minimal`) that turns off Codex image generation. Use `lean` or no preset for image roles. |
| `designer` finished but `assets:` shows no files | The role did not write into `.orch/runs/<run-id>/assets/<role>/`. orch lists real files only, so read the role's answer in `.orch/runs/<run-id>/designer.md` and rerun. |
| `--auto` picked fewer roles than you expected | The prompt has no matching words, or `auto.maxRoles` cut some (the output lists them). Check with `orch explain "<prompt>"`, add words under `auto.keywords`, or raise `auto.maxRoles`. |
| `unknown role` or `unknown team` | The name is not in `roles` or `teams`; the message lists the valid names. |
| A team stopped and later roles show `not-run` | A role failed after failover. Fix the cause and rerun, or use `--keep-going`. Full answers are in `.orch/runs/<run-id>/`. |
| `developer` or `tester` cannot edit files | The role is missing the agent's permission flags. The built-in roles carry them; add `agentArgs` to your own roles that write. |
| Config edits are ignored | The daemon reads the config once. Run `orch daemon stop`; the next command restarts it. |
| `cwd must be an existing absolute directory` | The MCP client sent a missing path. Pass an absolute `cwd`. |
| Long task times out from Codex | Raise `tool_timeout_sec` for the `orch` MCP server in `~/.codex/config.toml`. |

## Checking what orch did

```bash
orch status
```

Shows cooldowns and the last jobs, with `(failover)` and the model when one was used. A rate limit appears as a cooldown; a plain failure does not.

## Known limitations

- Multi-byte characters can be garbled if a chunk boundary splits them.
- `orch daemon stop` during a running task can remove the next daemon's socket.
- No overall timeout on the main task run.
- No Windows support.

An explicit Claude JSON error now counts as failure even when the CLI exits with code zero.

`No such built-in module: node:sqlite` — Node.js 22.13+ required for background jobs. Restart with `orch daemon stop`.

## Background history

For “Request ID already used for different input”, inspect the original job before assigning a new key. For “Daemon is draining active jobs”, wait for shutdown or cancel the relevant background job. If interrupted, inspect Git and check for surviving processes before resuming. Native continuation requires a saved provider UUID and standard arguments. Omit --native to use bounded text history. If a checkpoint cannot be reversed, inspect the files manually and preserve external edits. Migration requires idle workers and a fresh legacy-backup directory. Never overwrite an earlier backup.

If an upgraded client gets “unknown request type”, stop the older daemon and restart under Node 22.13+.

### Workflow or delivery stopped

For Unknown workflow or Workflow directory is not approved, check ORCH_HOME and the real checkout path. For Unknown workflow role, check the role and spelling of role=worker. Cannot switch capability role means to keep the assigned image worker. For a missing worker, inspect workers/NAME.json, authentication and daemon PATH. Restart the daemon after an upgrade. If setup reports EEXIST, edit the existing worker file. For Verification failed, run the checks locally. Inspect git status and git diff --cached before retrying --ship.
