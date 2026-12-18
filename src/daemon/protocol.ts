import type { AgentName, JobEntry, TaskResult } from "../core/types.js";

export type Request =
  | {
      type: "run";
      background?: boolean;
      workflow?: string;
      startWith?: string;
      checkpoint?: boolean;
      adaptive?: boolean;
      native?: boolean;
      requestId?: string;
      parent?: string;
      prompt: string;
      cwd: string;
      depth: number;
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
  | { type: "rollback"; id: string; cwd: string; apply: boolean }
  | { type: "migrate" }
  | { type: "jobs" }
  | { type: "inspect" | "cancel"; id: string }
  | { type: "status" }
  | { type: "shutdown" };

export type Message =
  | { type: "migrated"; counts: { jobs: number; usage: number } }
  | { type: "diff"; text: string }
  | { type: "jobs"; jobs: import("./jobs.js").Job[] }
  | { type: "chunk"; text: string }
  | { type: "progress"; text: string }
  | { type: "result"; result: TaskResult }
  | { type: "status"; cooldowns: Partial<Record<AgentName, number>>; jobs: JobEntry[] }
  | { type: "ok" }
  | { type: "error"; message: string };
