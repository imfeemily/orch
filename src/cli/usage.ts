export const USAGE = `usage:
  orch migrate                    archive legacy state and usage once
  orch ui                         local read-only job dashboard
  orch worker WORKER COMMAND [ARGS...]   register an external CLI prefix
  orch workflow NAME --setup ROLE=WORKER,... --check "npm test" [--check "npm run build"]
  orch workflow NAME [--start-with WORKER] [--dry-run] [--] <task>
                                   claude, codex, copilot, cursor, antigravity or grok
  orch workflow NAME --ship BRANCH MESSAGE [--push]   verify staged edits and commit
  orch diff ID                    preview a --checkpoint job patch
  orch rollback ID [--apply]      preview or reverse unchanged tracked edits
  orch jobs                       list recent background jobs
  orch logs ID                    inspect a saved job and attempt events
  orch attach ID                  follow an existing job
  orch cancel ID                  request cancellation
  orch continue ID [--native] <prompt>       start another background turn in this directory
  orch resume ID                  continue unfinished work as a new turn
  orch run [--background] [--adaptive] [--checkpoint] [--request-id KEY] [--cwd DIR] [--context NAME] [--role NAME | --team NAME | --roles A,B | --auto | --no-auto] [--dry-run] [--require-codex] [--keep-going] [--sequential] [--only claude|codex] <prompt>
                                   run a task (fails over between claude and codex); roles split it into steps
  orch explain [--only claude|codex] <prompt>
                                   show which roles --auto would pick, or with --only the tier and model, and why (no model call)
  orch mcp-config <vscode|cursor|copilot|antigravity|claude-desktop> [--write] [--cwd DIR]
                                   print (or with --write add) the orch MCP entry for an editor or chat app
  orch status                     show cooldowns and recent jobs
  orch init                       create ~/.orch/config.yaml if missing
  orch usage [--since 24h|7d] [--by agent|model|context|role]   token usage from the ledger
  orch daemon start|stop`;
