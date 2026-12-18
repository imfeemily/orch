import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

const workflow = (name: string) => parse(readFileSync(".github/workflows/" + name + ".yml", "utf8"));

it("defaults to archive verification and limits npm OIDC to explicit publication", () => {
  const npm = workflow("npm");
  expect(npm.on.workflow_dispatch.inputs.publish.default).toBe(false);
  expect(npm.jobs.verify.permissions?.["id-token"]).toBeUndefined();
  expect(npm.jobs.publish.needs).toBe("verify");
  expect(npm.jobs.publish.steps.at(-1).run).toContain("npm stage publish");
  expect(npm.jobs.publish.steps.at(-1).run).toContain("::error::");
  expect(npm.jobs.publish.if).toContain("inputs.publish");
  expect(npm.jobs.publish.permissions["id-token"]).toBe("write");
});

it("checks the deployed revision from a separate Pages job", () => {
  expect(workflow("pages").jobs.verify.needs).toBe("deploy");
});
