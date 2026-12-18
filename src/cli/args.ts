import { MCP_CLIENTS, type McpClient } from "../core/mcp-config.js";
import type { AgentName } from "../core/types.js";
import { parseDuration } from "../core/usage.js";

function agentOf(v: string | undefined): AgentName {
  if (v !== "claude" && v !== "codex") throw new Error("--only requires claude or codex");
  return v;
}

export type Command =
  | { name: "worker"; worker: string; argv: string[] }
  | { name: "setupWorkflow"; workflow: string; steps: string[]; checks: string[][] }
  | { name: "ship"; workflow: string; branch: string; message: string; push: boolean }
  | {
      name: "run";
      background?: boolean;
      workflow?: string;
      startWith?: string;
      checkpoint?: boolean;
      adaptive?: boolean;
      native?: boolean;
      requestId?: string;
      parent?: string;
      prompt: string;
      cwd?: string;
      context?: string;
      role?: string;
      roles?: string[];
      team?: string;
      dryRun?: boolean;
      requireCodex?: boolean;
      keepGoing?: boolean;
      auto?: boolean;
      sequential?: boolean;
      only?: AgentName;
    }
  | { name: "explain"; prompt: string; only?: AgentName }
  | { name: "mcp-config"; client: McpClient; write: boolean; cwd?: string }
  | { name: "rollback"; id: string; apply: boolean }
  | { name: "migrate" }
  | { name: "ui" }
  | { name: "jobs" }
  | { name: "logs" | "attach" | "cancel"; id: string }
  | { name: "status" }
  | { name: "init" }
  | { name: "usage"; since: string; by: "agent" | "model" | "context" | "role" }
  | { name: "daemon"; action: "start" | "stop" }
  | { name: "help" };

export function parseArgs(argv: string[]): Command {
  const [cmd, ...rest] = argv;
  if (cmd === "diff" || cmd === "rollback") {
    if (!rest[0] || rest.length > 2 || (rest.length === 2 && (cmd !== "rollback" || !["--apply", "--dry-run"].includes(rest[1])))) throw new Error("Expected job ID and optional --apply");
    return { name: "rollback", id: rest[0], apply: rest[1] === "--apply" };
  }
  if (cmd === "worker") {
    if (!["copilot", "cursor", "antigravity", "grok"].includes(rest[0]) || !rest[1] || rest[1].startsWith("-"))
      throw new Error("Expected orch worker copilot|cursor|antigravity|grok COMMAND [ARGS...]");
    return { name: "worker", worker: rest[0], argv: rest.slice(1) };
  }
  if (cmd === "workflow") {
    const [workflow, ...args] = rest;
    if (!workflow) throw new Error("Expected workflow name and task");
    if (args[0] === "--setup") {
      const checks: string[][] = [];
      for (let i = 2; i < args.length; i += 2) {
        if (args[i] !== "--check" || !args[i+1]?.trim()) throw new Error("Expected --check 'command args'");
        checks.push(args[i+1].trim().split(/\s+/));
      }
      if (!args[1] || !checks.length) throw new Error("Expected steps and --check");
      return { name: "setupWorkflow", workflow, steps: args[1].split(","), checks };
    }
    if (args[0] === "--ship") {
      const [, branch, message, flag] = args;
      if (!branch || !message?.trim() || args.length > 4 || (flag !== undefined && flag !== "--push"))
        throw new Error("Expected --ship BRANCH MESSAGE [--push]");
      return { name: "ship", workflow, branch, message, push: flag === "--push" };
    }
    let startWith: string | undefined;
    let dryRun = false;
    while (args[0]?.startsWith("--")) {
      const flag = args.shift();
      if (flag === "--") break;
      if (flag === "--dry-run") dryRun = true;
      else if (flag === "--start-with" && args[0]) startWith = args.shift();
      else throw new Error("Invalid workflow option " + flag);
    }
    const prompt = args.join(" ").trim();
    if (!prompt && !dryRun) throw new Error("Expected workflow name and task");
    return { name: "run", workflow, prompt, startWith, dryRun };
  }
  if (cmd === "migrate" && !rest.length) return { name: "migrate" };
  if (cmd === "ui" && !rest.length) return { name: "ui" };
  if (cmd === "jobs" && !rest.length) return { name: "jobs" };
  if (cmd === "logs" || cmd === "attach" || cmd === "cancel") {
    if (rest.length !== 1) throw new Error("Expected one job ID");
    return { name: cmd, id: rest[0] };
  }
  if (cmd === "run" || cmd === "continue" || cmd === "resume") {
    const parent = cmd === "run" ? undefined : rest.shift();
    if (cmd !== "run" && !parent) throw new Error("Missing parent job ID");
    if (cmd === "resume" && !rest.length) rest.push("Check the working tree and continue the unfinished task.");
    let native = false;
    let adaptive = false;
    let checkpoint = false;
    let background = !!parent;
    let requestId: string | undefined;
    let cwd: string | undefined;
    let context: string | undefined;
    let role: string | undefined;
    let roles: string[] | undefined;
    let team: string | undefined;
    let dryRun = false;
    let requireCodex = false;
    let keepGoing = false;
    let sequential = false;
    let auto: boolean | undefined;
    let only: AgentName | undefined;
    const words: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--") {
        words.push(...rest.slice(i + 1)); // everything after -- is the prompt, even words that look like flags
        break;
      }
      if (rest[i] === "--cwd") {
        cwd = rest[++i];
        if (!cwd) throw new Error("--cwd requires a directory");
        continue;
      }
      if (rest[i] === "--context") {
        context = rest[++i];
        if (!context) throw new Error("--context requires a preset name");
        continue;
      }
      if (rest[i] === "--role") {
        role = rest[++i];
        if (!role) throw new Error("--role requires a role name");
        continue;
      }
      if (rest[i] === "--roles") {
        roles = (rest[++i] ?? "").split(",").map((r) => r.trim()).filter(Boolean);
        if (roles.length === 0) throw new Error("--roles requires a comma-separated list of role names");
        continue;
      }
      if (rest[i] === "--team") {
        team = rest[++i];
        if (!team) throw new Error("--team requires a team name");
        continue;
      }
      if (rest[i] === "--auto") {
        if (auto === false) throw new Error("choose only one of --auto and --no-auto");
        auto = true;
        continue;
      }
      if (rest[i] === "--no-auto") {
        if (auto === true) throw new Error("choose only one of --auto and --no-auto");
        auto = false;
        continue;
      }
      if (rest[i] === "--only") {
        only = agentOf(rest[++i]);
        continue;
      }
      if (rest[i] === "--native") { native = true; continue; }
      if (rest[i] === "--adaptive") { adaptive = true; background = true; continue; }
      if (rest[i] === "--checkpoint") { checkpoint = true; background = true; continue; }
      if (rest[i] === "--background") { background = true; continue; }
      if (rest[i] === "--request-id") {
        requestId = rest[++i];
        if (!requestId) throw new Error("Missing request ID");
        continue;
      }
      if (rest[i] === "--dry-run") { dryRun = true; continue; }
      if (rest[i] === "--require-codex") { requireCodex = true; continue; }
      if (rest[i] === "--keep-going") { keepGoing = true; continue; }
      if (rest[i] === "--sequential") { sequential = true; continue; }
      words.push(rest[i]);
    }
    const prompt = words.join(" ").trim();
    if (!prompt) throw new Error("usage: orch run [--cwd DIR] <prompt>");
    if (native && !parent) throw new Error("--native requires a parent job");
    if (requestId && !background) throw new Error("--request-id requires --background");
    if (background && dryRun) throw new Error("--background cannot use --dry-run");
    const chosen = [role !== undefined && "--role", roles !== undefined && "--roles", team !== undefined && "--team"].filter(Boolean);
    if (chosen.length > 1) throw new Error(`choose only one of ${chosen.join(" and ")}`);
    if (auto === true && chosen.length > 0) throw new Error(`choose only one of --auto and ${chosen.join(" and ")}`);
    if (only && (chosen.length > 0 || auto === true)) throw new Error(`--only cannot be combined with ${chosen.length > 0 ? chosen.join(" or ") : "--auto"}`);
    return {
      ...(native ? { native } : {}),
      ...(adaptive ? { adaptive } : {}),
      ...(checkpoint ? { checkpoint } : {}),
      ...(background ? { background, requestId, parent } : {}),
      name: "run", prompt, cwd, context, role, roles, team,
      ...(dryRun ? { dryRun } : {}), ...(requireCodex ? { requireCodex } : {}), ...(keepGoing ? { keepGoing } : {}),
      ...(auto !== undefined ? { auto } : {}),
      ...(sequential ? { sequential } : {}),
      ...(only ? { only } : {}),
    };
  }
  if (cmd === "explain") {
    let only: AgentName | undefined;
    const words: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--only") only = agentOf(rest[++i]);
      else words.push(rest[i]);
    }
    const prompt = words.join(" ").trim();
    if (!prompt) throw new Error("usage: orch explain [--only claude|codex] <prompt>");
    return { name: "explain", prompt, ...(only ? { only } : {}) };
  }
  if (cmd === "mcp-config") {
    const client = rest[0];
    if (!MCP_CLIENTS.includes(client as McpClient)) throw new Error(`usage: orch mcp-config <${MCP_CLIENTS.join("|").replace(/\|/g, ", ")}> [--write] [--cwd DIR]`);
    let write = false;
    let cwd: string | undefined;
    for (let i = 1; i < rest.length; i++) {
      if (rest[i] === "--write") write = true;
      else if (rest[i] === "--cwd") {
        cwd = rest[++i];
        if (!cwd) throw new Error("--cwd requires a directory");
      } else throw new Error(`unknown option: ${rest[i]}`);
    }
    return { name: "mcp-config", client: client as McpClient, write, ...(cwd ? { cwd } : {}) };
  }
  if (cmd === "usage") {
    let since = "24h";
    let by: "agent" | "model" | "context" | "role" = "agent";
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--since") {
        since = rest[++i] ?? "";
        if (parseDuration(since) === null) {
          throw new Error("invalid --since: expected a number and unit like 30m, 24h or 7d");
        }
      } else if (rest[i] === "--by") {
        const v = rest[++i];
        if (v !== "agent" && v !== "model" && v !== "context" && v !== "role") throw new Error("--by must be agent, model, context or role");
        by = v;
      } else {
        throw new Error(`unknown option: ${rest[i]}`);
      }
    }
    return { name: "usage", since, by };
  }
  if (cmd === "status") return { name: "status" };
  if (cmd === "init") return { name: "init" };
  if (cmd === "daemon" && (rest[0] === "start" || rest[0] === "stop")) {
    return { name: "daemon", action: rest[0] };
  }
  if (!cmd || cmd === "help" || cmd === "--help") return { name: "help" };
  throw new Error(`unknown command: ${cmd}`);
}
