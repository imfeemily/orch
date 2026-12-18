#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { clientConfig, mergeClientConfig } from "../core/mcp-config.js";
import { initConfig, orchHome } from "../core/config.js";
import { connectOrStart, isAlive, sendRequest } from "../daemon/client.js";
import { parseArgs } from "./args.js";
import { Ledger, billableTokens, parseDuration, summarize } from "../core/usage.js";
import { finalOutputToPrint } from "./render.js";
import { loadConfig } from "../core/config.js";
import { pickOnlyRoute } from "../core/tiers.js";
import { selectRoles } from "../core/select-roles.js";
import { formatTier, formatAssets, formatPlan, formatRoles, formatSelection } from "../core/plan-report.js";
import { formatUsage } from "./usage-report.js";
import { USAGE } from "./usage.js";

async function main(): Promise<number> {
  const cmd = parseArgs(process.argv.slice(2));
  const sock = join(orchHome(), "sock");

  switch (cmd.name) {
    case "worker": {
      if (Number(process.env.ORCH_DEPTH)) throw new Error("Nested worker setup is disabled");
      const dir = join(orchHome(), "workers");
      mkdirSync(dir, { recursive: true });
      const path = join(dir, cmd.worker + ".json");
      writeFileSync(path, JSON.stringify(cmd.argv) + "\n", { flag: "wx", mode: 0o600 });
      console.log(path);
      return 0;
    }
    case "setupWorkflow":
    case "ship": {
      if (Number(process.env.ORCH_DEPTH)) throw new Error("Nested workflow setup or shipping is disabled");
      const { savePlan, loadPlan } = await import("../core/workflow-config.js");
      const cwd = process.cwd();
      if (cmd.name === "setupWorkflow") {
        console.log(savePlan(orchHome(), cmd.workflow, cwd, cmd.steps, cmd.checks, loadConfig()));
      } else {
        const { ship } = await import("./ship.js");
        await ship(cwd, loadPlan(orchHome(), cmd.workflow, cwd).checks, cmd.branch, cmd.message, cmd.push);
      }
      return 0;
    }
    case "help":
      console.log(USAGE);
      return 0;

    case "usage": {
      const ledger = new Ledger(join(orchHome(), "usage.jsonl"));
      const entries = ledger.readSince(Date.now() - parseDuration(cmd.since)!);
      console.log(formatUsage(summarize(entries, cmd.by), cmd.since));
      return 0;
    }

    case "explain": {
      const cfg = loadConfig();
      console.log(cmd.only ? formatTier(pickOnlyRoute(cfg, cmd.only, cmd.prompt)) : formatSelection(selectRoles(cfg, cmd.prompt)));
      return 0;
    }

    case "mcp-config": {
      const cfg = clientConfig(cmd.client, { home: homedir(), cwd: resolve(cmd.cwd ?? process.cwd()), platform: process.platform, appData: process.env.APPDATA });
      const existing = existsSync(cfg.path) ? readFileSync(cfg.path, "utf8") : undefined;
      const merged = mergeClientConfig(existing, cfg);
      if (!cmd.write) {
        console.log(`# ${cfg.path}`);
        console.log(merged.text.trimEnd());
        console.log(`\n# add it yourself, or run: orch mcp-config ${cmd.client} --write`);
        return 0;
      }
      if (merged.change === "unchanged") {
        console.log(`${cfg.path} already has orch`);
        return 0;
      }
      mkdirSync(dirname(cfg.path), { recursive: true });
      writeFileSync(cfg.path, merged.text);
      console.log(`${merged.change} orch in ${cfg.path}; restart ${cmd.client} to load it`);
      return 0;
    }

    case "init": {
      const path = join(orchHome(), "config.yaml");
      console.log(initConfig(path) === "created" ? `created ${path}` : `${path} already exists, left unchanged`);
      return 0;
    }

    case "daemon": {
      if (cmd.action === "start") {
        await connectOrStart(sock);
        console.log("orch daemon running");
        return 0;
      }
      if (!(await isAlive(sock))) {
        console.log("orch daemon not running");
        return 0;
      }
      await sendRequest(sock, { type: "shutdown" }, () => {});
      console.log("orch daemon stopped");
      return 0;
    }

    case "status": {
      await connectOrStart(sock);
      const m = await sendRequest(sock, { type: "status" }, () => {});
      if (m.type !== "status") throw new Error("unexpected reply from daemon");
      for (const agent of ["claude", "codex"] as const) {
        const until = m.cooldowns[agent] ?? 0;
        const left = Math.ceil((until - Date.now()) / 60000);
        console.log(`${agent}: ${left > 0 ? `cooling down, ${left}m left` : "available"}`);
      }
      const rows = summarize(new Ledger(join(orchHome(), "usage.jsonl")).readSince(Date.now() - 86_400_000), "agent");
      const tokens = (a: string) => (rows.find((r) => r.key === a)?.billableTokens ?? 0).toLocaleString("en-US");
      console.log(`tokens (24h): claude ${tokens("claude")}, codex ${tokens("codex")}`);
      for (const j of m.jobs.slice(-10)) {
        const when = new Date(j.at).toISOString();
        console.log(
          `${when} ${j.status} ${j.agent ?? "-"}${j.failedOver ? " (failover)" : ""}${j.model ? ` [${j.model}]` : ""}${j.context ? ` <${j.context}>` : ""}${j.role ? ` {${j.role}}` : ""} ${j.promptPreview}`,
        );
      }
      return 0;
    }

    case "rollback": {
      if (Number(process.env.ORCH_DEPTH) > 0) throw new Error("Nested rollback refused");
      await connectOrStart(sock);
      const reply = await sendRequest(sock, { type: "rollback", id: cmd.id, cwd: process.cwd(), apply: cmd.apply }, () => {});
      if (reply.type !== "diff") throw new Error(reply.type === "error" ? reply.message : "Restart daemon");
      console.log(cmd.apply ? "Reversed tracked edits" : reply.text);
      return 0;
    }
    case "migrate": {
      await connectOrStart(sock);
      const reply = await sendRequest(sock, { type: "migrate" }, () => {});
      if (reply.type !== "migrated") throw new Error(reply.type === "error" ? reply.message : "Restart daemon");
      console.log(JSON.stringify(reply.counts));
      return 0;
    }
    case "ui": {
      await connectOrStart(sock);
      const list = async () => {
        const reply = await sendRequest(sock, { type: "jobs" }, () => {});
        if (reply.type !== "jobs") throw new Error(reply.type === "error" ? reply.message : "Restart daemon");
        return reply.jobs;
      };
      await list();
      const { dashboard } = await import("./dashboard.js");
      const app = await dashboard(list);
      console.log(app.url);
      await new Promise<void>(resolve => app.server.once("close", resolve));
      return 0;
    }
    case "jobs":
    case "cancel":
    case "logs":
    case "attach": {
      await connectOrStart(sock);
      let cursor = 0;
      for (;;) {
        const reply = await sendRequest(sock, cmd.name === "jobs" ? { type: "jobs" }
          : { type: cmd.name === "cancel" ? "cancel" : "inspect", id: cmd.id }, () => {});
        if (reply.type !== "jobs") throw new Error(reply.type === "error" ? reply.message : "Restart the daemon");
        if (cmd.name !== "attach") {
          console.log(JSON.stringify(reply.jobs, null, 2));
          return 0;
        }
        const job = reply.jobs[0];
        for (const event of job.events?.slice(cursor) ?? []) console.error(JSON.stringify(event));
        cursor = job.events?.length ?? 0;
        if (!["queued", "running", "cancelling"].includes(job.status)) {
          console.log(job.output || job.status);
          return job.status === "ok" ? 0 : 1;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    case "run": {
      await connectOrStart(sock);
      const depth = Number(process.env.ORCH_DEPTH ?? 0) || 0;
      const final = await sendRequest(
        sock,
        {
          type: "run",
          background: cmd.background,
          checkpoint: cmd.checkpoint,
          adaptive: cmd.adaptive,
          native: cmd.native,
          workflow: cmd.workflow,
          startWith: cmd.startWith,
          requestId: cmd.requestId,
          parent: cmd.parent,
          prompt: cmd.prompt,
          cwd: resolve(cmd.cwd ?? process.cwd()),
          depth,
          context: cmd.context,
          role: cmd.role,
          roles: cmd.roles,
          team: cmd.team,
          dryRun: cmd.dryRun,
          requireCodex: cmd.requireCodex,
          keepGoing: cmd.keepGoing,
          auto: cmd.auto,
          sequential: cmd.sequential,
          only: cmd.only,
        },
        (m) => {
          if (m.type === "chunk") process.stdout.write(m.text);
          else if (m.type === "progress") process.stderr.write(`orch: ${m.text}\n`);
        },
      );
      if (final.type === "jobs") {
        console.log(final.jobs[0].id);
        return 0;
      }
      if (final.type === "error") throw new Error(final.message);
      if (final.type !== "result") throw new Error("unexpected reply from daemon");
      const r = final.result;
      if (r.status === "planned") {
        if (r.selection) console.log(formatSelection(r.selection));
        console.log(formatPlan(r));
        return 0;
      }
      process.stdout.write(finalOutputToPrint(r.streamed === true, r.output));
      if (r.selection) console.error(formatSelection(r.selection));
      const roleReport = formatRoles(r);
      if (roleReport) console.error(roleReport);
      const assetReport = formatAssets(r);
      if (assetReport) console.error(assetReport);
      if (r.failedOver) console.error(`\norch: switched agent, finished with ${r.agent}`);
      if (r.status !== "ok") {
        console.error(`orch: ${r.status}${r.message ? `: ${r.message}` : ""}`);
        return 1;
      }
      return 0;
    }
  }
}

main().then(
  (code) => process.exit(code),
  (err: Error) => {
    console.error(`orch: ${err.message}`);
    process.exit(1);
  },
);
