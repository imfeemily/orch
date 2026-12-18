# Usage

## Commands

```bash
orch run "add a health check endpoint"          # runs in the current directory
orch run --cwd ~/code/app "fix the failing test"
orch run --context lean "fix the typo in README"   # skip user-level hooks, plugins and skills
orch run --team standard "add a test for clamp()"   # developer, tester, reviewer (see Roles)
orch status                                     # cooldowns and recent jobs
orch init                                       # create ~/.orch/config.yaml if missing
orch daemon start                               # optional: it starts on demand
orch daemon stop                                # required after editing config.yaml
orch usage --since 7d --by model                # token usage from the ledger
```

- `orch run` prints the agent's final answer (an agent configured with `output: text` streams it live) and exits non-zero if both agents fail. When it fails over you will see `orch: switched agent, finished with <agent>` on stderr.
- `orch status` shows each agent as `available` or `cooling down, Nm left`, followed by the last jobs. A job that used a rule's model shows it in brackets.
- State lives in `~/.orch/state.json` (cooldowns and the last 50 jobs). Set `ORCH_HOME` to use another directory.

The complete command list is generated from the code: see the [CLI reference](/reference/cli).

## Roles

Run a task through specialised roles instead of one general call. Plain `orch run` is unchanged.

```bash
orch run --role reviewer "review the last commit"             # one role
orch run --team standard "add a test for clamp()"             # a named team
orch run --roles developer,tester "fix the bug in parser.ts"  # your own list, in order
orch run --team standard --dry-run "add a test for clamp()"   # show the plan, spend nothing
orch run --auto "fix the typo in README"                      # roles chosen for you (see Roles)
orch explain "fix the typo in README"                         # which roles --auto would pick, and why
```

- `--role`, `--roles` and `--team` cannot be combined. `--dry-run`, `--require-codex` and `--keep-going` only apply with one of them; without one orch rejects them instead of ignoring them.
- `--auto` selects the roles from the prompt (no model call); `--no-auto` turns off `auto.enabled` for one run. `--auto` cannot be combined with `--role`, `--roles` or `--team`. `orch explain "<prompt>"` shows the selection without running.
- `--only claude` or `--only codex` runs the task on that one agent only (single mode). orch sorts the task into a **small**, **medium** or **large** tier with plain keywords (no model call) and uses that agent's model and effort for the tier; there is no failover, so a failure or cooldown is reported as is. It cannot be combined with `--role`, `--roles`, `--team`, `--auto` or `--dry-run`. `orch explain --only claude "<prompt>"` shows the tier and the model without running. See [Tiers](/guide/configuration#tiers-single-agent-mode).
- `--` ends the options: everything after it is the prompt, even words that start with `--` (`orch run -- "explain what --force does"`).
- Team runs print one progress line per role on stderr (`orch: developer: started (claude)`, `orch: developer: ok`), so a long run is not silent. The answer still goes to stdout.
- `--dry-run` prints the roles, their agents and the number of model calls without running anything.
- `--require-codex` stops before anything runs when a role needs Codex and Codex is not ready; without it that role is skipped.
- `--keep-going` continues with the remaining roles after one fails; by default the team stops.
- `--sequential` runs one role at a time. By default adjacent read-only roles (such as `reviewer` and `security`) run in parallel, which saves time but not tokens.

See [Roles](/guide/roles) for what each role does, handoffs and artifacts.

## Editors and chat apps

```bash
orch mcp-config vscode --write   # also: cursor, claude-desktop; without --write it only prints
```

`orch mcp-config <vscode|cursor|claude-desktop>` prints the MCP entry and the file it belongs in; `--write` adds it without touching other servers. See [Editors and chat apps](/guide/editors).

## Usage and cost

orch records every agent attempt in `~/.orch/usage.jsonl` (kept for 90 days) and reads token counts from the agent's JSON output.

```bash
orch usage                         # last 24 hours, per agent
orch usage --since 7d --by model   # last 7 days, per model
orch usage --by context            # compare context presets
orch usage --by role               # what each role cost
```

- `tasks` counts distinct tasks (a failover is still one task, and a whole team run counts as one task); `tokens` adds up every attempt of those tasks, including the failed one before a failover.
- The token figure is *billable tokens*: input excluding cache reads, plus output (reasoning is already inside output). It is an approximation for tracking quota, not the vendor's own accounting.
- Claude also reports a cost in USD; Codex reports tokens only.
- `orch status` shows the last 24 hours per agent, and the MCP `orch_run` result ends with `tokens=<n>` (billable tokens of all attempts).
- Agents are started in JSON mode (`--output-format json` for Claude, `--json` for Codex), so `orch run` prints only the final answer, once, when the agent finishes.

## From Claude Code and Codex (MCP)

```bash
claude mcp add orch -- orch-mcp
codex mcp add orch -- orch-mcp
```

If your Codex version has no `codex mcp add`, add this to `~/.codex/config.toml`:

```toml
[mcp_servers.orch]
command = "orch-mcp"
tool_timeout_sec = 1800   # Codex's default tool timeout is short; real tasks take minutes
```

Tools:

- `orch_run({ prompt, cwd?, context?, role?, roles?, team?, auto?, dryRun?, requireCodex?, keepGoing? })` runs a task and returns the agent's output followed by a `[orch] status=... agent=... failedOver=...` line. `cwd` defaults to the server's directory and must be an existing directory.
- `orch_status()` returns cooldowns and recent jobs as JSON.

Cancelling a call stops the running agent.

## How a task runs

1. **Route.** The first rule whose `match` regex fits the prompt picks the agent (and its `model`/`effort`); otherwise `defaultAgent`. An agent in cooldown is skipped.
2. **Run.** The agent starts headless (`claude -p`, `codex exec`) in the target directory.
3. **Fail over once.** On a non-zero exit the other agent gets the task. Only a rate-limit match puts the first agent on cooldown, until the reset time in the message when there is one, otherwise `defaultCooldownSec`. A "not logged in" error is reported with the fix and sets no cooldown.
4. **Hand over cheaply.** The second agent receives the original prompt and `git status`. The diff is inlined only when it is 4000 characters or less; otherwise `git diff --stat` and the agent reads files itself. A summary from the first agent is requested only after a plain failure.
5. **Guard.** Agents started by orch cannot call orch again (`ORCH_DEPTH`).

## Concurrent requests

One daemon runs one request at a time per Git checkout, in arrival order. A CLI run in the repository root and an MCP run in a subdirectory share a queue. Separate checkouts can run concurrently. Outside Git, the queue uses the resolved working directory.

Keep the client connected while waiting. Disconnecting cancels a queued run. Status and dry runs bypass the queue. Separate read-only requests also queue, while parallel roles within one team retain their existing behavior. Other daemons and external editors can still change files.

## Durable jobs (Node 22.13+)

Restart the daemon after upgrading. Run `orch run --background --request-id ticket-42 "review this change"` to get a job ID. Retry the same request with the same optional key to retrieve that ID. A changed request needs another key. Use `orch jobs` for the latest 100 jobs, `orch logs ID` for saved events and output, `orch attach ID` to follow, and `orch cancel ID` to stop. Disconnecting leaves a background job running.

From the same directory, `orch continue ID "add tests"` or `orch resume ID` starts a new background turn with up to four prior prompt and answer excerpts. Specify agent and role options again. Check the files first after a crash. Unfinished work becomes interrupted and is never automatically retried. Stopping the daemon gracefully waits for background tasks.

MCP supports background and requestId on orch_run plus orch_jobs and orch_inspect. All clients using the same daemon can read saved jobs. Background mode keeps prompts, answers and attempt metadata in orch.db under ORCH_HOME indefinitely. Pattern masking is incomplete. Keep secrets out of prompts and output. Foreground state and usage files remain separate.

## Guarded rollback

From a clean Git root, `orch run --checkpoint "edit existing files"` starts a background job. Use `orch diff ID` or `orch rollback ID` to preview its forward patch, then `orch rollback ID --apply` to reverse it. Stop other editors first. The daemon compares HEAD and the patch hash at completion and again before reversal. New, staged, deleted, binary or subsequently edited files can prevent recovery. Ignored files are outside this protection. This is not a backup. Failover now includes observed status before and after the first attempt, with basic secret masking on generated context.

## Approved workflows

Run `orch workflow feature "add tests"` after saving this example in `$ORCH_HOME/workflows.json` with your exact trusted absolute directory. Each role receives the previous answer. Verification commands run in order without a shell, with a two-minute timeout each. A nonzero exit sends the last 6,000 characters back to the final role for a bounded repair. Only approve trusted projects and commands. An agent can change the scripts that checks execute.

```json
{"feature":{"cwd":"/absolute/project","steps":["architecture","developer"],"checks":[["npm","test"]],"repairs":1,"maxTokens":50000}}
```

The optional token threshold stops subsequent roles based on reported usage. It cannot cap a single call. Missing usage stops a budgeted workflow. A zero exit means the command succeeded, not necessarily that tests ran.

## Job monitor

From your project directory, start a background review and print its ID. This calls a real agent and can use tokens. If you already have background jobs, run just `orch ui`.

```bash
JOB_ID=$(orch run --background --role reviewer "Review the checkout flow for duplicate orders")
echo "$JOB_ID"
orch ui
```

Open the private URL printed by `orch ui` on the same machine. The read-only dashboard refreshes every three seconds and shows up to 100 recent background jobs.

![orch ui with a completed job expanded to show Claude hitting a limit and Codex finishing the review](/img/orch-ui.png)

*Example with simulated data.* Search for `c1567465` in the example above or paste your own job ID. Select **completed** under **All statuses**, then expand the **Job ID**. Claude reported `limited` after 2.2 seconds. Codex finished with `ok` after 18.4 seconds and reported 2,150 tokens. The job succeeded even though the first attempt did not.

Press Ctrl+C to stop the monitor. The job keeps running. In the same shell, use `orch attach "$JOB_ID"` to follow the job and see the final answer, or `orch logs "$JOB_ID"` to inspect the saved record.

## Adaptive routing

`orch run --adaptive --no-auto "task"` opts into background storage and adjusts the default agent for plain tasks. Existing rules and cooldowns still apply. `orch logs ID` explains the choice. The daemon compares up to 100 finished background attempts in this directory, requiring five per agent and a gap of at least ten percentage points. This measures successful CLI outcomes, not whether the resulting code passed tests.

With the standard CLI arguments, `orch continue ID --native "task"` can reuse the recorded UUID when the same provider is selected. Use a plain job with auto disabled. Other providers use the bounded history. Native sessions may contain earlier sensitive material and require provider support.

## Upgrade from 0.4

Let existing jobs finish and run `orch daemon stop` before changing versions. Use Node 22.13 or newer for persistent features. Keep the original ORCH_HOME. With no jobs running, optional `orch migrate` makes a private legacy-backup directory and archives state.json and usage.jsonl records in the SQLite legacy table once. The original files remain active for status and usage. The archive is separate from background history and includes unmasked legacy data. Preserve all three files before downgrading.

Expand a job ID in the monitor to follow attempts, duration and reported tokens. MCP supports `orch_resume` with id, cwd and prompt, and `orch_cancel` with id and explicit confirm=true.

After a plain failure, orch requests a bounded report covering completed work, pending items, constraints, decisions, failed approaches, tests and next action. It targets the returned provider session UUID with the standard summary templates when available. Treat the report as unverified.

Queued clients can cancel immediately while another job owns the checkout. The next waiting client still waits for that owner.

## Who handles each task

The built-in roles divide work by responsibility. Codex creates and edits images, implements changes and writes tests. Claude plans architecture, reviews the diff and checks security. The `standard` team uses Codex → Codex → Claude. Override a preference with `roles.<name>.agent`. Ordinary roles can fail over. The built-in `designer` requires Codex image generation.

```bash
orch explain "Create a logo and add it to the header"
orch run --role designer "Create a transparent logo for a coffee shop"
orch run --auto --require-codex "Create a logo and add it to the header"
orch run --team standard --dry-run "Fix the checkout total"
```

For plain CLI or MCP requests, explicit English and Thai artwork instructions can activate the designer even when automatic roles are disabled by default. An image-only request uses one designer call. A mixed task prioritizes the designer under the role cap and passes generated paths to the next step. Files go under `.orch/runs/<runId>/assets/designer/`. Use `--require-codex` to stop a mixed run if image generation is unavailable at planning time.

Detection uses keywords. Use `--role designer` for ambiguous requests, `--no-auto` to use ordinary routing, or `--only` to pin a provider. Explicit roles and teams take precedence. The designer has workspace write access, so review the diff after a run.

## Choose a worker for each step

From the checkout root, use a design already in the project. Replace the example checks with real project commands. This example uses the built-in Claude and Codex integrations.

```bash
git switch -c feature/cart
orch workflow cart --setup architecture=claude,developer=codex,tester=codex,reviewer=claude --check "npm run build" --check "npm test"
orch workflow cart --dry-run
orch workflow cart --start-with codex "Implement docs/cart.md and test empty, invalid and successful purchases"
git status --short
git add -- src/cart.ts test/cart.test.ts
git diff --cached
orch workflow cart --ship feature/cart "feat: implement cart" --push
```

Adjust the paths after reviewing the changes. Ship is a separate local action. It reruns the saved checks on the current checkout even if no AI ran. It requires staged changes and no unstaged or untracked files. It rejects main, master, detached HEAD, a branch mismatch and changes during checks. Omit `--push` for a local commit. Push targets the same branch on origin without force. A push failure leaves the local commit intact. Run only in a trusted checkout with no concurrent writers. Review scripts and permissions since workers and hooks can run their own Git commands.

Switch only step one with `--start-with`. Use `--` before a task starting with flags. From any local terminal, including an AI editor, run the same CLI. From a local stdio MCP client, configure `orch-mcp` and call `orch_run` with the following arguments. Change dryRun to false to execute.

```json
{"workflow":"cart","startWith":"cursor","cwd":"/absolute/project","prompt":"Implement docs/cart.md and add tests","dryRun":true}
```

Use `orch mcp-config vscode` for VS Code Copilot, `orch mcp-config copilot` for Copilot CLI, `orch mcp-config cursor` or `orch mcp-config antigravity` to preview local settings. Check the path for your version before adding `--write`. Use `claude mcp add orch -- orch-mcp` or `codex mcp add orch -- orch-mcp`. For Grok use a local client with terminal or stdio MCP access. A hosted chat without local tools cannot access this checkout.

Register external workers once with `orch worker` as described in [configuration](./configuration.md). Then try `orch workflow mixed --setup developer=cursor,tester=copilot,reviewer=grok --check "npm test"` and `orch workflow mixed --start-with antigravity --dry-run`.
