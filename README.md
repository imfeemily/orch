# orch · Claude Code + Codex

![orch: one task, two coding agents](https://raw.githubusercontent.com/imfeemily/orch/main/docs/public/img/hero.jpg)

**orch** runs coding tasks in your local checkout through Claude Code or Codex. Start from the terminal or an MCP client. If the selected agent fails or hits a usage limit, orch can hand the task to the other agent once, including the original prompt and Git context.

[Documentation](https://imfeemily.github.io/orch/) · [CLI guide](docs/guide/usage.md) · [Configuration](docs/guide/configuration.md) · [Changelog](CHANGELOG.md)

**ภาษาไทย** · [เริ่มต้นใช้งาน](docs/th/guide/getting-started.md) · [คู่มือคำสั่งและตัวอย่าง](docs/th/guide/usage.md) · [เชื่อมต่อแอปและ IDE](docs/th/guide/editors.md) · [ตั้งค่า](docs/th/guide/configuration.md)

## Install v1.1.0

Use macOS or Linux with Git, npm and **Node.js 22.13+** for the full feature set. Foreground runs also support Node.js 20. Install and sign in to both `claude` and `codex` on the machine that runs orch if you want failover.

If upgrading, let active tasks finish and run `orch daemon stop` with the old CLI first. Install the compiled package from GitHub Releases.

```bash
npm install -g https://github.com/imfeemily/orch/releases/download/v1.1.0/claude-codex-orch-1.1.0.tgz
orch init
orch status
```

`orch init` preserves an existing config. The daemon starts on demand. An agent marked `available` has no recorded cooldown. Check login separately in each provider CLI.

**Upgrading from 0.4?** Keep your existing `ORCH_HOME`. When idle, optionally run `orch migrate` to back up legacy state and usage in `legacy-backup/` and archive them in SQLite once. The original files remain active. [Upgrade guide](docs/guide/usage.md#upgrade-from-04)

## Try it in a real project

Switch from the orch source directory to your own Git checkout. Start with a plan that makes no model calls.

```bash
cd ~/Projects/my-shop
git status --short
orch explain "Fix duplicate orders when a customer clicks twice"
orch run --team standard --dry-run "Prevent duplicate orders and add a regression test"
```

The built-in `standard` team runs **developer → tester → reviewer**. Remove `--dry-run` when you are ready for the agents to edit files and spend tokens.

```bash
orch run --team standard "Prevent duplicate orders and add a regression test"
git diff
orch usage --since 7d --by role
```

| Goal | Command |
| --- | --- |
| Let routing rules choose a provider | `orch run "Add a health check endpoint"` |
| Work in another project | `orch run --cwd ~/code/app "Fix the failing test"` |
| Plan roles from keywords | `orch run --auto --dry-run "Add tests for checkout"` |
| Ask for a review | `orch run --role reviewer "Review the current diff"` |
| Run selected roles in order | `orch run --roles developer,tester --sequential "Fix cart totals"` |
| Pin one provider and disable failover | `orch run --only codex "Fix the parser"` or `orch run --only claude "Review the parser"` |
| Inspect usage by model | `orch usage --since 7d --by model` |

[Roles and teams](docs/guide/roles.md) · [Full command guide](docs/guide/usage.md)

## Artwork and role defaults

Codex handles images, implementation and tests. Claude handles architecture, code review and security. For artwork alone, try `orch run --role designer "สร้างภาพประกอบสำหรับร้านกาแฟ"`. For a mixed task, preview `orch explain "Create a logo and add it to the header"`, then use `orch run --auto --require-codex` with the same prompt. [Role defaults and overrides](docs/guide/roles.md)

Existing role overrides in your configuration take precedence. Restart your MCP client after upgrading.

## Connect Claude Code or Codex

Run the command for your client from the project directory. Make sure the client can find `orch-mcp` on its PATH.

```bash
# Claude Code
claude mcp add orch -- orch-mcp
claude mcp list

# OpenAI Codex CLI
codex mcp add orch -- orch-mcp
codex mcp list
```

For Claude Desktop, VS Code or Cursor, preview the entry with `orch mcp-config claude-desktop` and add it with `orch mcp-config claude-desktop --write`. Substitute `vscode` or `cursor` as needed, then restart the client. [Editor setup](docs/guide/editors.md)

`orch-mcp` uses local stdio. ChatGPT in a browser cannot connect directly to this executable. The dashboard URL is for viewing jobs only.

Try this first in a connected client, replacing the path with your project's absolute path.

> เรียก orch_status แล้วใช้ orch_run โดยกำหนด cwd เป็น /Users/emily/Projects/my-shop, team เป็น standard และ dryRun เป็น true เพื่อวางแผนแก้ปัญหาสั่งซื้อซ้ำ สรุปแผนเป็นภาษาไทย ยังไม่ต้องแก้ไฟล์

| MCP tool | Purpose |
| --- | --- |
| `orch_status` | Read cooldowns and recent task history. |
| `orch_run` | Run a prompt in `cwd`. Set `background: true` to receive a job ID. |
| `orch_jobs` | List recent background jobs. |
| `orch_inspect` | Read a job by `id`, including its prompt, attempts and output. |
| `orch_resume` | Start a new turn with `id`, `cwd` and `prompt` in the original directory. |
| `orch_cancel` | Request cancellation with `id` and `confirm: true` after user confirmation. |

## Background jobs and sessions

Foreground work is cancelled when the client disconnects. Use `--background` to close the terminal while the daemon continues running.

```bash
JOB_ID=$(orch run --background --request-id shop-42 "Review cart totals")
orch jobs
orch logs "$JOB_ID"
orch attach "$JOB_ID"
```

- **Retry safely.** Resending the same request with the same optional key returns the existing ID. Use a new key for different input.
- **Continue.** From the same directory, run `orch continue "$JOB_ID" "Add regression tests"`. This creates a new background job with excerpts from up to four prior turns. Reapply any role or provider options. Use `--native` with standard provider arguments to reuse a recorded session UUID when the same provider is selected.
- **Cancel.** Run `orch cancel "$JOB_ID"`. A queued job leaves the queue immediately. Closing `orch attach` only stops monitoring.
- **Recover.** A crash leaves unfinished jobs marked `interrupted` when the database reopens. Check for surviving processes and inspect Git before using `orch resume "$JOB_ID"`. Work is never replayed automatically.

## Monitor jobs with `orch ui`

From your project directory, start a background review and print its ID. This calls a real agent and can use tokens. If you already have background jobs, run just `orch ui`.

```bash
JOB_ID=$(orch run --background --role reviewer "Review the checkout flow for duplicate orders")
echo "$JOB_ID"
orch ui
```

Open the private URL printed by `orch ui` on the same machine. The read-only dashboard refreshes every three seconds and shows up to 100 recent background jobs.

![orch ui with a completed job expanded to show Claude hitting a limit and Codex finishing the review](https://raw.githubusercontent.com/imfeemily/orch/main/docs/public/img/orch-ui.png)

*Example with simulated data.* Search for `c1567465` in the example above or paste your own job ID. Select **completed** under **All statuses**, then expand the **Job ID**. Claude reported `limited` after 2.2 seconds. Codex finished with `ok` after 18.4 seconds and reported 2,150 tokens. The job succeeded even though the first attempt did not.

Press Ctrl+C to stop the monitor. The job keeps running. In the same shell, use `orch attach "$JOB_ID"` to follow the job and see the final answer, or `orch logs "$JOB_ID"` to inspect the saved record.

## Guarded rollback

Start at a clean Git root. A checkpoint job runs in the background.

```bash
JOB_ID=$(orch run --checkpoint "Refactor the existing price calculator")
orch attach "$JOB_ID"
orch diff "$JOB_ID"
orch rollback "$JOB_ID" --dry-run
```

After reviewing the patch, use `orch rollback "$JOB_ID" --apply` in the same directory to reverse it. Only unchanged, unstaged edits to tracked text files qualify. The daemon checks HEAD and the final patch hash again. New, deleted, staged, binary or subsequently changed files may prevent reversal. Ignored files are outside this protection. Keep a Git backup and stop external writers first.

## Workflows with verification

For a trusted project, save a named workflow in `~/.orch/workflows.json`. Replace `cwd` with the project's exact absolute path and choose checks that exist in that project.

```json
{
  "feature": {
    "cwd": "/Users/emily/Projects/my-shop",
    "steps": ["architecture", "developer"],
    "checks": [["npm", "run", "build"], ["npm", "test"]],
    "repairs": 2,
    "maxTokens": 50000
  }
}
```

From that directory, run `orch workflow feature "Prevent duplicate orders"`. Roles run sequentially. Each check has a two-minute timeout. A failed check sends feedback to the last role for up to the configured number of repairs (0–3). Choose a final role that can edit files.

A successful check means the command exited with zero. Configure the test runner to fail if it finds no tests. The optional token threshold applies between roles and cannot cap an individual call. Missing usage stops a budgeted workflow. Keep workflow definitions outside the repository and review scripts that agents can modify.

## Routing and failover

![The CLI and orch-mcp connect to a local daemon that queues runs, selects Claude Code or Codex and stores job history](https://raw.githubusercontent.com/imfeemily/orch/main/docs/public/img/architecture.svg?v=1)

1. **Queue.** One daemon queues independent runs in the same Git checkout, including subdirectories. Separate checkouts can run concurrently. Outside Git, the key is the resolved working directory. Parallel roles within a team retain their own scheduling.
2. **Route.** For plain tasks, the first matching regex in `config.yaml` selects a provider. Otherwise orch uses `defaultAgent`. Providers in cooldown are skipped.
3. **Execute.** The daemon runs `claude -p` or `codex exec` in the target directory. `ORCH_DEPTH` prevents recursive delegation.
4. **Hand off once.** If eligible, the other provider receives the prompt, observed Git status and a small diff or diff statistics. After an ordinary failure, orch also requests a bounded summary of decisions, pending work and tests. Treat these claims as unverified. Login and rate-limit failures skip that request.

Only rate limits trigger cooldowns. The daemon uses a reported reset time when possible, otherwise the configured fallback (one hour by default). Pinned runs and roles requiring a specific provider can prevent failover.

**Adaptive routing** is opt-in with `orch run --adaptive --no-auto "Fix the parser"`. It saves a background job and adjusts the default using up to 100 finished attempts in the same directory. Each provider needs at least five samples and a success-rate gap of ten percentage points. Rules and cooldowns still apply. See `orch logs JOB_ID` for the reasoning. CLI success does not establish code quality.

[Failover diagram](docs/public/img/failover.svg) · [Role scheduling](docs/public/img/roles.svg) · [Architecture](docs/developer/architecture.md)

## Configuration and privacy

Edit `~/.orch/config.yaml` and run `orch daemon stop` to reload on the next command. Graceful shutdown waits for ongoing work. This example keeps the built-in JSON output templates and overrides routing only.

```yaml
defaultAgent: claude
rules:
  - match: "typo|rename|quick|small fix"
    agent: codex
    effort: low
    context: lean
  - match: "refactor|architecture|redesign"
    agent: claude
    effort: high
```

Rules can also set a supported `model`. Model and effort choices are provider-specific. Set `timeoutSec` per agent to limit an individual invocation. See [example config](config.example.yaml) and [configuration guide](docs/guide/configuration.md).

Set `ORCH_HOME` to change the default directory `~/.orch`.

| File | Contents |
| --- | --- |
| `sock` | Local daemon socket, owner access only. |
| `state.json` | Cooldowns and the last 50 task records, including prompt previews. |
| `usage.jsonl` | Usage ledger for `orch usage`. |
| `orch.db` | Persistent background prompts, results, sessions, events and migration archives. |

**Trust only local clients you control.** Clients with socket access can run agents with your permissions and read saved jobs. Background history persists indefinitely. Secret masking is partial. Keep credentials out of prompts, outputs and diffs.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Login or OAuth error | Run `/login` inside Claude Code or `codex login`. |
| Unsupported model | Pick a model available to your account and check provider configuration. |
| Missing `node:sqlite` or unknown request type | Stop the old daemon and restart under Node.js 22.13+. |
| Daemon fails to start | Run `node "$(npm root -g)/claude-codex-orch/dist/daemon/index.js"` to inspect startup errors. |

[More troubleshooting](docs/guide/troubleshooting.md) · [คู่มือแก้ไขปัญหา](docs/th/guide/troubleshooting.md)

## Uninstall

Remove the registrations you added, then uninstall the package. Keep your config and history until you have backed up anything you need.

```bash
orch daemon stop
claude mcp remove orch
codex mcp remove orch
npm uninstall -g claude-codex-orch
```

## Multi-agent workflows on main

Build from source with `npm ci && npm run build && npm install -g .` after stopping the old daemon. These commands are newer than v1.1.0.

```bash
orch workflow feature --setup architecture=claude,developer=codex,tester=codex,reviewer=claude --check "npm test"
orch workflow feature --start-with codex --dry-run
orch workflow feature "Implement docs/design.md and cover the acceptance cases"
```

Start in any local terminal or use MCP orch_run with workflow and startWith. [Register external CLIs](docs/guide/configuration.md#workflow-workers) for Copilot, Cursor, Antigravity and Grok. [Review and ship a tested branch](docs/guide/usage.md#choose-a-worker-for-each-step) · [คู่มือภาษาไทย](docs/th/guide/usage.md)
