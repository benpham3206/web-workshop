// `make ci-local` stands in for the Verify workflow, so it has to run the same commands and
// tell the truth about what ran. These tests use a stand-in for the shell; none runs a check.
import { test } from "node:test";
import assert from "node:assert/strict";
import {markdown, record, run, 
} from "../scripts/ci-local.mjs";

const machine = { os: "darwin 27.3.0 arm64", node: "v22.23.1", npm: "11.6.0" };
const about = { commit: "a".repeat(40), tree: "b".repeat(40), uncommitted: false, machine, ranAt: "2026-12-13T20:00:00.000Z" };
/** A summary as the test runner prints one.
    @param {string} mark @param {number} tests @param {number} pass @param {number} fail
    @param {number} cancelled @param {number} skipped @param {number} todo */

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
