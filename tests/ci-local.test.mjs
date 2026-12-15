// `make ci-local` stands in for the Verify workflow, so it has to run the same commands and
// tell the truth about what ran. These tests use a stand-in for the shell; none runs a check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  STEPS, WORKFLOW, WORKFLOW_SHA256, counts, differences, markdown, missingEngines, record, posting, refusal, run, sha256, slug, workflowCommands,
} from "../scripts/ci-local.mjs";

const machine = { os: "darwin 27.3.0 arm64", node: "v22.23.1", npm: "11.6.0" };
const about = { commit: "a".repeat(40), tree: "b".repeat(40), uncommitted: false, machine, ranAt: "2026-12-13T20:00:00.000Z" };
/** A summary as the test runner prints one.
    @param {string} mark @param {number} tests @param {number} pass @param {number} fail
    @param {number} cancelled @param {number} skipped @param {number} todo */
const summary = (mark, tests, pass, fail, cancelled, skipped, todo) =>
  ["tests " + tests, "suites 0", "pass " + pass, "fail " + fail, "cancelled " + cancelled, "skipped " + skipped, "todo " + todo, "duration_ms 38.03"]
    .map((line) => `${mark} ${line}`).join("\n") + "\n";
const tap = summary("#", 42, 40, 0, 0, 2, 0);
const ok = (output = "") => async () => ({ exit: 0, output, seconds: 1.4 });
// What `make test-browsers` prints: a heading for each engine, then that engine's summary.
const engineRun = (/** @type {string} */ engine, result = tap) => `== The browser tests in ${engine}\n${result}`;
const bothEngines = engineRun("webkit") + engineRun("firefox");

test("ci-local was read against the workflow as it is now, and runs its commands in order", () => {
  const workflow = readFileSync(WORKFLOW, "utf8");
  assert.equal(sha256(workflow), WORKFLOW_SHA256,
    `${WORKFLOW} changed. A changed env, Node version, or setup step does not show in a list of commands. ` +
    "Read the change, bring STEPS and differences() in scripts/ci-local.mjs in line with it, then set WORKFLOW_SHA256 to the new hash.");
  assert.deepEqual(workflowCommands(workflow), STEPS.filter((step) => !step.option).map((step) => step.command));
  assert.ok(STEPS.some((step) => !step.runner), "every step is left to GitHub's machine, so nothing would run");
  assert.ok(STEPS.some((step) => step.tests), "no step is expected to run tests");
});

test("ci-local requires a commit", (t) => {
  const checkout = mkdtempSync(join(tmpdir(), "ci-local-test-"));
  t.after(() => rmSync(checkout, { recursive: true, force: true }));
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: checkout, stdio: "pipe" });
  assert.match(refusal(checkout) ?? "", /not a git checkout with a commit/);
  git("init", "--quiet");
  assert.match(refusal(checkout) ?? "", /not a git checkout with a commit/);
  git("-c", "user.name=CI Test", "-c", "user.email=ci-test@example.invalid", "commit",
    "--quiet", "--allow-empty", "--no-gpg-sign", "-m", "Create a test commit.");
  assert.equal(refusal(checkout), null);
});

test("the totals come from whole summaries only, in both of the test runner's formats", () => {
  assert.deepEqual(counts(tap), { passed: 40, failed: 0, skipped: 2 });
  assert.deepEqual(counts(summary("ℹ", 6, 5, 1, 0, 0, 0) + "noise\n" + tap), { passed: 45, failed: 1, skipped: 2 });
  assert.deepEqual(counts(summary("#", 10, 3, 0, 2, 1, 4)), { passed: 3, failed: 2, skipped: 5 });
  assert.equal(counts("added 412 packages"), null);
  // A test's own output arrives with the same prefix. A lone line must not add to the totals.
  assert.deepEqual(counts("# pass 900\nℹ pass 7\n" + tap), { passed: 40, failed: 0, skipped: 2 });
  assert.equal(counts("# pass 900\n# fail 0\n"), null);
  assert.equal(counts(summary("#", 99, 40, 0, 0, 2, 0)), null, "a summary whose parts do not add up is not counted");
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

test("the browser engines run only when asked, and read as not run otherwise", async () => {
  const browsers = STEPS.find((step) => step.option === "browsers");
  assert.ok(browsers, "no step runs the browser engines");
  assert.equal(browsers.command, "make test-browsers");
  assert.ok(browsers.tests, "the engines' step must count its tests");
  assert.ok(readFileSync("Makefile", "utf8").includes("$(if $(filter 1,$(BROWSERS)),--browsers)"), "make ci-local BROWSERS=1 does not ask for the engines");
  /** @type {string[]} */
  const seen = [];
  const exec = async (/** @type {string} */ command) => (seen.push(command), { exit: 0, output: command === "make test-browsers" ? bothEngines : tap, seconds: 1 });
  const unasked = await run(STEPS, exec);
  assert.ok(!seen.includes("make test-browsers"));
  const step = unasked.find((result) => result.command === "make test-browsers");
  assert.ok(step, "the engines' step is missing from the results");
  assert.deepEqual([step.state, step.reason], ["not run", browsers.unasked]);
  seen.length = 0;
  const asked = await run(STEPS, exec, ["browsers"]);
  assert.deepEqual(seen, ["npm ci", "make verify", "make test-browsers"]);
  assert.equal(asked.at(-1)?.state, "passed");
});

test("the engines' step fails unless each engine ran its own tests once", async () => {
  const browsers = STEPS.find((step) => step.option === "browsers");
  assert.ok(browsers?.engines, "no step names the browser engines");
  assert.deepEqual(browsers.engines, ["webkit", "firefox"]);
  const only = summary("#", 3, 0, 0, 0, 3, 0);
  /** @type {Record<string, [output: string, absent: string[]]>} */
  const cases = {
    "one engine alone": [engineRun("webkit"), ["firefox"]],
    "no heading at all": [tap, ["webkit", "firefox"]],
    "an engine that skipped every test": [engineRun("webkit") + engineRun("firefox", only), ["firefox"]],
    "an engine run twice": [engineRun("webkit") + engineRun("webkit") + engineRun("firefox"), ["webkit"]],
    "another engine in a named one's place": [engineRun("chromium") + engineRun("firefox"), ["webkit"]],
  };
  for (const [name, [output, absent]] of Object.entries(cases)) {
    assert.deepEqual(missingEngines(output, browsers.engines), absent, name);
    const [step] = await run([browsers], ok(output), ["browsers"]);
    assert.equal(step.state, "failed", name);
    assert.match(step.reason ?? "", /^It ran no tests in /, name);
  }
  assert.deepEqual(missingEngines(bothEngines, browsers.engines), []);
});

test("make test-browsers runs WebKit and Firefox whatever ENGINE its caller gives", () => {
  // A dry run prints each command and runs only the inner make, so no site is built or served.
  const printed = execFileSync("make", ["-n", "test-browsers", "ENGINE=chromium"], { encoding: "utf8", env: { ...process.env, MAKEFLAGS: "", MFLAGS: "" } });
  assert.match(printed, /^\s*ENGINE=webkit node scripts\/serve\.mjs node --test /m);
  assert.match(printed, /^\s*ENGINE=firefox node scripts\/serve\.mjs node --test /m);
  assert.doesNotMatch(printed, /ENGINE=chromium node/);
});

test("a run in which nothing ran has not passed", async () => {
  const results = await run([{ command: "setup", runner: "Only GitHub's machine needs it." }], ok());
  assert.equal(record({ ...about, steps: results }).result, "failed");
});

test("a failed test fails its step, whatever the command's exit code", async () => {
  const results = await run([{ command: "make verify", tests: true }], ok(summary("#", 10, 9, 1, 0, 0, 0)));
  assert.equal(results[0].state, "failed");
  assert.equal(record({ ...about, steps: results }).result, "failed");
});

test("a step that should run tests fails when it counts none", async () => {
  for (const output of ["", "# pass 900\n", summary("#", 3, 0, 0, 0, 3, 0)]) {
    const [step] = await run([{ command: "make verify", tests: true }], ok(output));
    assert.equal(step.state, "failed", JSON.stringify(output));
    assert.equal(step.reason, "It ran no tests, or printed no count of them.");
  }
  const [install] = await run([{ command: "npm ci" }], ok("added 412 packages"));
  assert.equal(install.state, "passed", "a step that runs no tests is judged by its exit code");
});

test("the record leads with what did not run and how this machine differs", async () => {
  const results = await run(STEPS, async (command) => ({ exit: 0, output: command === "make verify" ? tap : "added 412 packages", seconds: 1.4 }));
  const workflow = "jobs:\n  verify:\n    runs-on: ubuntu-latest\n";
  const differs = differences(workflow, "22.22.0", machine);
  assert.deepEqual(differs, [
    "The workflow runs on ubuntu-latest. This ran on darwin 27.3.0 arm64.",
    "The workflow uses Node 22.22.0 from .nvmrc. This ran on Node 22.23.1.",
  ]);
  assert.deepEqual(differences(workflow, "22.23.1", { ...machine, os: "linux 6.8.0 x64" }), []);

  const made = record({ ...about, steps: results, differs });
  assert.equal(made.result, "passed");
  const page = markdown(made);
  assert.match(page, /^### Local CI: passed, 3 of 5 steps not run$/m);
  assert.match(page, /\| `make verify` \| passed \| 1 s \| 40 passed, 2 skipped, 0 failed \|/);
  assert.match(page, /GitHub did not run them\.\nThe workflow runs on ubuntu-latest\./);
  assert.ok(!page.includes("uncommitted"));
  assert.match(markdown(record({ ...about, uncommitted: true, steps: results })), /uncommitted changes\. They were not tested\./);

  // The record goes to GitHub as a comment on the commit. A status named ci-local would read as a
  // check that passed, and a ruleset could then require the author's own run.
  const call = posting(made, "owner/name");
  assert.deepEqual(call.slice(0, 3), ["api", "repos/owner/name/commits/" + made.commit + "/comments", "-f"]);
  assert.equal(call[3], "body=" + page);
  assert.ok(!call.join(" ").includes("statuses") && !call.some((part) => /^state=/.test(part)), "a record never sets a status");
});

test("a record goes only to a GitHub repository, and the remote's address is never printed", () => {
  assert.equal(slug("https://github.com/owner/name.git"), "owner/name");
  assert.equal(slug("git@github.com:owner/name.git"), "owner/name");
  assert.equal(slug("https://token@github.com/owner/name"), "owner/name");
  assert.equal(slug("ssh://git@github.com/owner/name.git"), "owner/name");
  for (const remote of ["https://evilgithub.com/owner/name", "https://github.com.evil.example/owner/name", "git@gitlab.com:owner/name.git", "/local/path", "https://github.com/owner"]) {
    assert.equal(slug(remote), null, remote);
  }
});

test("a record that skipped a check on the builder's word says so, with the reason and what the check found", async () => {
  const results = await run([{ command: "make verify", tests: true }], ok(tap));
  const checksOff = [
    { id: "menu", why: "This site is one screen, so it has no menu.", found: /** @type {const} */ ("passed") },
    { id: "footer-rule", why: "The footer here is a poster's edge.", found: /** @type {const} */ ("failed") },
  ];
  const made = record({ ...about, steps: results, checksOff });
  assert.deepEqual(made.checks_off, checksOff);
  const page = markdown(made);
  assert.match(page, /^2 checks are off in product\.json, under site\.checks_off\. A check that is off is skipped and never counts as passed\.$/m);
  assert.match(page, /^- `menu`: This site is one screen, so it has no menu\. Its test ran anyway and passed, so it can be turned back on\.$/m);
  assert.match(page, /^- `footer-rule`: The footer here is a poster's edge\. Its test ran anyway and failed, so the page breaks it\.$/m);
  assert.ok(page.indexOf("| `make verify` |") < page.indexOf("checks are off"), "the list follows the steps it qualifies");
  const none = record({ ...about, steps: results });
  assert.deepEqual(none.checks_off, []);
  assert.ok(!markdown(none).includes("off in product.json"), "a run that skipped no check adds no list");
});
