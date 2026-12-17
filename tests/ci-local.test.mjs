// `make ci-local` stands in for the Verify workflow, so it has to run the same commands and
// tell the truth about what ran. These tests use a stand-in for the shell; none runs a check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { markdown, record, run, sha256, STEPS, WORKFLOW, WORKFLOW_SHA256, WORKSHOP_PARTS, WORKSHOP_WORKFLOW_SHA256, workflowCommands } from "../scripts/ci-local.mjs";

const machine = { os: "darwin 27.3.0 arm64", node: "v22.23.1", npm: "11.6.0" };
const about = { commit: "a".repeat(40), tree: "b".repeat(40), uncommitted: false, machine, ranAt: "2026-12-13T20:00:00.000Z" };

test("ci-local was read against the workflow as it is now, and runs its commands in order", () => {
  const workshop = existsSync("tooling/factory.mk");
  const workflow = readFileSync(workshop ? "templates/site/verify.yml" : WORKFLOW, "utf8");
  assert.equal(sha256(workflow), WORKFLOW_SHA256,
    `${WORKFLOW} changed. A changed env, Node version, or setup step does not show in a list of commands. ` +
    "Read the change, bring STEPS and differences() in scripts/ci-local.mjs in line with it, then set WORKFLOW_SHA256 to the new hash.");
  assert.deepEqual(workflowCommands(workflow), STEPS.filter((step) => !step.option).map((step) => step.command));
  assert.ok(STEPS.some((step) => !step.runner), "every step is left to GitHub's machine, so nothing would run");
  assert.ok(STEPS.some((step) => step.tests), "no step is expected to run tests");
  if (workshop) {
    const root = readFileSync(WORKFLOW, "utf8");
    assert.equal(sha256(root), WORKSHOP_WORKFLOW_SHA256, `Read ${WORKFLOW} against the workshop steps in scripts/ci-local.mjs, then update its hash.`);
    assert.deepEqual(/^\s*part: \[(.*)\]$/m.exec(root)?.[1].split(", "), WORKSHOP_PARTS);
  }
});

test("a step that did not run is never recorded as passed", async () => {
  const steps = [{ command: "one" }, { command: "setup", runner: "Only GitHub's machine needs it." }, { command: "two" }, { command: "three" }];
  /** @type {string[]} */
  const seen = [];
  const results = await run(steps, async (command) => (seen.push(command), { exit: command === "two" ? 1 : 0, output: "", seconds: 1 }));
  assert.deepEqual(seen, ["one", "two"], "a runner step and the steps after a failure are not run");
  assert.deepEqual(results.map((step) => step.state), ["passed", "not run", "failed", "not run"]);
  assert.equal(results[1].reason, "Only GitHub's machine needs it.");
  assert.equal(results[3].reason, "An earlier step failed.");

  const page = markdown(record({ ...about, steps: results }));
  assert.match(page, /^### Local CI: failed, 2 of 4 steps not run$/m);
  assert.match(page, /\| `setup` \| not run\. Only GitHub's machine needs it\. \|/);
  assert.match(page, /\| `three` \| not run\. An earlier step failed\. \|/);
  assert.equal(record({ ...about, steps: results }).result, "failed");
});
