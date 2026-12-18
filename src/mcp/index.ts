#!/usr/bin/env node
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { worker } from "../core/workflow-config.js";
import { z } from "zod";
import { orchHome } from "../core/config.js";
import { billableTokens } from "../core/usage.js";
import { formatPlan, formatSelection } from "../core/plan-report.js";
import { connectOrStart, sendRequest } from "../daemon/client.js";

const sock = join(orchHome(), "sock");
const server = new McpServer({ name: "orch", version: createRequire(import.meta.url)("../../package.json").version });

const text = (t: string, isError = false) => ({
  content: [{ type: "text" as const, text: t }],
  ...(isError ? { isError: true } : {}),
});

async function readJobs(id?: string, cancel = false) {
  if (Number(process.env.ORCH_DEPTH) >= 1) return text("Nested job access refused", true);
  await connectOrStart(sock);
  const reply = await sendRequest(sock, id ? { type: cancel ? "cancel" : "inspect", id } : { type: "jobs" }, () => {});
  if (reply.type !== "jobs") return text(reply.type === "error" ? reply.message : "Restart the daemon", true);
  return text(JSON.stringify(reply.jobs));
}

server.tool("orch_cancel", "Cancel one background job after the user confirms.", {
  id: z.string().uuid(), confirm: z.literal(true),
}, ({ id }) => readJobs(id, true));

server.tool("orch_resume", "Start a new background turn from a finished job in the same directory.", {
  id: z.string().uuid(), prompt: z.string().min(1), cwd: z.string().min(1), requestId: z.string().optional(),
}, async ({ id, prompt, cwd, requestId }) => {
  await connectOrStart(sock);
  const reply = await sendRequest(sock, {
    type: "run", depth: Number(process.env.ORCH_DEPTH) || 0, background: true, parent: id, prompt,
    cwd: resolve(cwd), requestId,
  }, () => {});
  return reply.type === "jobs" ? text(reply.jobs[0].id) : text(reply.type === "error" ? reply.message : "Restart daemon", true);
});

server.tool("orch_jobs", "List recent background jobs.", {}, () => readJobs());
server.tool("orch_inspect", "Read a background job, including its prompt and output.", { id: z.string().min(1) }, ({ id }) => readJobs(id));

server.tool(
  "orch_run",
  "Run a coding task via orch. Routes to Claude Code or Codex and fails over to the other on rate limit or failure. Optionally run it through roles (role, roles, team) or let orch pick roles from the prompt (auto); dryRun shows the plan without running anything.",
  {
    background: z.boolean().optional().describe("Persist the prompt and answer locally and return a job ID."),
    requestId: z.string().optional().describe("Retry key for a background job."),
    workflow: z.string().min(1).optional().describe("Run approved workflow by name in cwd. Use dryRun to preview."),
    startWith: worker.optional().describe("Override the first worker of a named workflow."),
    prompt: z.string().describe("The task for the agent."),
    cwd: z.string().optional().describe("Working directory for the task. Defaults to the server's directory."),
    context: z.string().optional().describe("Name of a context preset from the config (for example lean) that trims what the agent loads."),
    role: z.string().optional().describe("Run one role (for example reviewer) as a single call."),
    roles: z.array(z.string()).optional().describe("Run these roles in order, passing a handoff from each to the next."),
    team: z.string().optional().describe("Run a configured team of roles (quick, standard or full)."),
    dryRun: z.boolean().optional().describe("Show the plan (roles, agents, skips) without running anything."),
    requireCodex: z.boolean().optional().describe("Fail instead of skipping a role that needs Codex when Codex is not ready."),
    keepGoing: z.boolean().optional().describe("Keep running later roles after a role fails."),
    auto: z.boolean().optional().describe("Pick roles from the prompt with keyword rules; false turns auto off for this call."),
    sequential: z.boolean().optional().describe("Run one role at a time even when read-only roles could overlap."),
    only: z.enum(["claude", "codex"]).optional().describe("Use only this agent, with a model and effort chosen by the task's size (small, medium or large) and no failover to the other agent. Cannot be combined with roles, team, auto or dryRun."),
  },
  async ({ background, requestId, workflow, startWith, prompt, cwd, context, role, roles, team, dryRun, requireCodex, keepGoing, auto, sequential, only }) => {
    await connectOrStart(sock);
    const depth = Number(process.env.ORCH_DEPTH ?? 0) || 0;
    const final = await sendRequest(
      sock,
      { type: "run", background, requestId, workflow, startWith, prompt, cwd: resolve(cwd ?? process.cwd()), depth, context, role, roles, team, dryRun, requireCodex, keepGoing, auto, sequential, only },
      () => {},
    );
    if (final.type === "jobs") return text(final.jobs[0].id);
    if (final.type === "error") return text(final.message, true);
    if (final.type !== "result") return text("unexpected reply from daemon", true);
    const r = final.result;
    if (r.status === "planned") return text(`${r.selection ? `${formatSelection(r.selection)}\n` : ""}${formatPlan(r)}`);
    const assets = [...(r.assets ?? []), ...(r.roles ?? []).flatMap((x) => x.assets ?? [])];
    const parts = [
      `status=${r.status}`,
      `agent=${r.agent ?? "-"}`,
      `failedOver=${r.failedOver}`,
      ...(r.usage ? [`tokens=${billableTokens(r.usage)}`] : []),
      ...(r.roles ? [`roles=${r.roles.map((x) => `${x.role}:${x.status}`).join(",")}`] : []),
      ...(r.selection
        ? [`auto=${r.selection.roles.join(",") || "none"}${r.selection.dropped.length ? ` dropped=${r.selection.dropped.join(",")}` : ""}`]
        : []),
      ...(r.message ? [`message=${r.message}`] : []),
    ];
    const footer = `\n\n[orch] ${parts.join(" ")}${assets.length ? `\n[orch] assets:\n${assets.map((a) => `  ${a}`).join("\n")}` : ""}`;
    return text(r.output + footer, r.status !== "ok");
  },
);

const PROMPTS: [name: string, description: string, instruction: (task: string) => string][] = [
  ["orch-fix", "Make a change with orch: the developer role edits the code", (t) => `Call the orch_run tool with prompt: ${JSON.stringify(t)} and role: "developer", then summarise the result for me.`],
  ["orch-review", "Review code with orch: the reviewer role reads and reports", (t) => `Call the orch_run tool with prompt: ${JSON.stringify(`Review: ${t}`)} and role: "reviewer", then summarise the findings for me.`],
  ["orch-explain", "Ask orch a question; it answers without changing files", (t) => `Call the orch_run tool with prompt: ${JSON.stringify(t)} and only: "claude", then give me its answer.`],
];
for (const [name, description, instruction] of PROMPTS) {
  server.prompt(name, description, { task: z.string().describe("What to do, review or explain.") }, ({ task }) => ({
    messages: [{ role: "user" as const, content: { type: "text" as const, text: instruction(task) } }],
  }));
}

server.tool("orch_status", "Show agent cooldowns and recent jobs.", {}, async () => {
  await connectOrStart(sock);
  const m = await sendRequest(sock, { type: "status" }, () => {});
  return text(JSON.stringify(m, null, 2));
});

await server.connect(new StdioServerTransport());
