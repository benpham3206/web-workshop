// `make ci-local` stands in for the Verify workflow, so it has to run the same commands and
// tell the truth about what ran. These tests use a stand-in for the shell; none runs a check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PORT, STEPS, WORKFLOW, counts, markdown, record, run, status, workflowCommands } from "../scripts/ci-local.mjs";

const machine = { os: "darwin 27.3.0 arm64", node: "v22.23.1", npm: "11.6.0" };
const about = { commit: "a".repeat(40), tree: "b".repeat(40), uncommitted: false, machine, ranAt: "2026-12-13T20:00:00.000Z" };
const ok = (output = "") => async () => ({ exit: 0, output, seconds: 1.4 });
const tap = "# tests 42\n# pass 40\n# fail 0\n# cancelled 0\n# skipped 2\n# todo 0\n";

test("ci-local runs every command the workflow runs, in the same order", () => {
  assert.deepEqual(workflowCommands(readFileSync(WORKFLOW, "utf8")), STEPS.map((step) => step.command));
  assert.ok(STEPS.some((step) => !step.runner), "every step is left to GitHub's machine, so nothing would run");
});

test("ci-local guards the port the tests serve the site on", () => {
  assert.ok(readFileSync("Makefile", "utf8").includes(`preview --port ${PORT} `));
});

test("the totals come from both of the test runner's formats, summed over every run", () => {
  assert.deepEqual(counts(tap), { passed: 40, failed: 0, skipped: 2 });
  assert.deepEqual(counts("ℹ pass 5\nℹ fail 1\nℹ skipped 0\n" + tap), { passed: 45, failed: 1, skipped: 2 });
  assert.deepEqual(counts("# pass 3\n# fail 0\n# cancelled 2\n# skipped 1\n# todo 4\n"), { passed: 3, failed: 2, skipped: 5 });
  assert.equal(counts("added 412 packages"), null);
});

test("a step that did not run is never recorded as passed", async () => {
  const steps = [{ command: "one" }, { command: "setup", runner: "Only GitHub's machine needs it." }, { command: "two" }, { command: "three" }];
  const seen = [];
  const results = await run(steps, async (command) => (seen.push(command), { exit: command === "two" ? 1 : 0, output: "", seconds: 1 }));
  assert.deepEqual(seen, ["one", "two"], "a runner step and the steps after a failure are not run");
  assert.deepEqual(results.map((step) => step.state), ["passed", "not run", "failed", "not run"]);
  assert.equal(results[1].reason, "Only GitHub's machine needs it.");
  assert.equal(results[3].reason, "An earlier step failed.");

  const page = markdown(record({ ...about, steps: results }));
  assert.match(page, /^### Local CI: failed$/m);
  assert.match(page, /\| `setup` \| not run\. Only GitHub's machine needs it\. \|/);
  assert.match(page, /\| `three` \| not run\. An earlier step failed\. \|/);
  assert.equal(status(record({ ...about, steps: results })).state, "failure");
});

test("a run in which nothing ran has not passed", async () => {
  const results = await run([{ command: "setup", runner: "Only GitHub's machine needs it." }], ok());
  assert.equal(record({ ...about, steps: results }).result, "failed");
});

test("a failed test fails its step, whatever the command's exit code", async () => {
  const results = await run([{ command: "make verify" }], ok("# pass 9\n# fail 1\n# skipped 0\n"));
  assert.equal(results[0].state, "failed");
  assert.equal(record({ ...about, steps: results }).result, "failed");
});

test("the record counts skipped tests, and says GitHub did not run the checks", async () => {
  const results = await run(STEPS, ok(tap));
  const made = record({ ...about, steps: results });
  assert.equal(made.result, "passed");
  const page = markdown(made);
  assert.match(page, /\| `make verify` \| passed \| 1 s \| 40 passed, 2 skipped, 0 failed \|/);
  assert.match(page, /GitHub did not run them\./);
  assert.ok(!page.includes("uncommitted"));
  assert.match(markdown(record({ ...about, uncommitted: true, steps: results })), /uncommitted changes\. They were not tested\./);

  const line = status(made);
  assert.deepEqual([line.state, line.context], ["success", "ci-local"]);
  assert.match(line.description, /not by GitHub\. 80 passed, 4 skipped, 0 failed\.$/);
  assert.ok(line.description.length <= 140);
});
