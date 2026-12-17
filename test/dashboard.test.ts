import { expect, it } from "vitest";
import { dashboard } from "../src/cli/dashboard.js";

it("exposes only read-only, non-sensitive job metadata", async () => {
  const app = await dashboard(async () => [{ id: "a", created: 1, session: "a", cwd: "/secret", status: "ok", prompt: "private", events: [{ type: "attempt.finished", agent: "claude", attemptId: "a", sessionId: "secret", tokens: 12, outcome: "ok" }] }]);
  try {
    const res = await fetch(app.url + "jobs");
    expect(await res.json()).toEqual([{ id: "a", created: 1, status: "ok", events: [{ type: "attempt.finished", agent: "claude", tokens: 12, outcome: "ok" }] }]);
    expect((await fetch(app.url, { method: "POST" })).status).toBe(403);
    expect((await fetch(new URL("/", app.url))).status).toBe(404);
  } finally { app.server.close(); }
});
