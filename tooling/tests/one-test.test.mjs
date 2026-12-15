// tooling/one-test.mjs is the command the mutant runner runs for each break. It exits 0 when the one test
// ran and passed, 1 when it ran and failed, and 75 when it did not run at all: the test was skipped, was not
// found, or could not start, or the build or the copy before it failed. The runner reads 75 as "not run" and
// fails, so a break is only ever caught by a test that ran and failed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const ONE = join(ROOT, "tooling/one-test.mjs");
const DID_NOT_RUN = 75;

/** @type {string[]} */
const scratch = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "one-test-"));
  scratch.push(path);
  return path;
};
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })));

/**
 * Runs one-test.mjs in a folder that holds `files`.
 * @param {Record<string, string>} files
 * @param {string} argument
 * @param {(folder: string) => Record<string, string>} [env] what to add to the environment, given the folder
 * @param {(folder: string) => void} [prepare]
 */
function run(files, argument, env = () => ({}), prepare = () => {}) {
  const cwd = folder();
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(cwd, name, ".."), { recursive: true });
    writeFileSync(join(cwd, name), text);
  }
  prepare(cwd);
  const ran = spawnSync(process.execPath, [ONE, argument], { cwd, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: "", ...env(cwd) } });
  return { status: ran.status, out: ran.stdout + ran.stderr };
}

const HEAD = 'import { test } from "node:test";\nimport assert from "node:assert/strict";\n';

test("a test that ran and passed exits 0", () => {
  assert.equal(run({ "a.test.mjs": `${HEAD}test("works", () => assert.ok(true));\n` }, "a.test.mjs::works").status, 0);
});

test("a test that ran and failed exits 1, which is how a break is caught", () => {
  const { status, out } = run({ "a.test.mjs": `${HEAD}test("works", () => assert.ok(false));\n` }, "a.test.mjs::works");
  assert.equal(status, 1, out);
});

test("a test that fails with megabytes to say still exits 1, and what it prints is short", () => {
  const { status, out } = run({ "a.test.mjs": `${HEAD}test("works", () => { console.log("a".repeat(3_000_000)); assert.ok(false); });\n` }, "a.test.mjs::works");
  assert.equal(status, 1, out.slice(-500));
  assert.ok(out.length < 100_000, `it printed ${out.length} characters`);
});

test("a test whose hook fails exits 75, because what failed is not the test", () => {
  for (const hook of ["before", "beforeEach", "afterEach", "after"]) {
    const { status, out } = run({ "a.test.mjs": `import { ${hook} } from "node:test";\n${HEAD}${hook}(() => { throw new Error("no setup"); });\ntest("works", () => {});\n` }, "a.test.mjs::works");
    assert.equal(status, DID_NOT_RUN, `${hook}\n${out}`);
  }
  assert.equal(run({ "a.test.mjs": `import { before } from "node:test";\n${HEAD}before(() => {});\ntest("works", () => assert.fail("failureType: 'hookFailed'"));\n` }, "a.test.mjs::works").status, 1, "a test that only talks of a hook failed by itself");
});

test("a test that is skipped exits 75, not 0 or 1", () => {
  const { status, out } = run({ "a.test.mjs": `${HEAD}test("works", { skip: "no openssl here" }, () => {});\n` }, "a.test.mjs::works");
  assert.equal(status, DID_NOT_RUN, out);
  assert.match(out, /skipped/);
});

test("a test that skips itself after an await exits 75", () => {
  const { status, out } = run({ "a.test.mjs": `${HEAD}test("works", async (t) => { await Promise.resolve(); t.skip("late"); });\n` }, "a.test.mjs::works");
  assert.equal(status, DID_NOT_RUN, out);
});

test("a test name that matches nothing exits 75", () => {
  const { status, out } = run({ "a.test.mjs": `${HEAD}test("works", () => assert.ok(true));\n` }, "a.test.mjs::another name");
  assert.equal(status, DID_NOT_RUN, out);
  assert.match(out, /did not run/);
});

test("a test file that is not there exits 75", () => {
  assert.equal(run({}, "missing.test.mjs::works").status, DID_NOT_RUN);
});

test("a test file that cannot start, as when a break makes its imports fail, exits 75 and is not a catch", () => {
  const { status, out } = run({ "a.test.mjs": `${HEAD}import "./not-there.mjs";\ntest("works", () => assert.ok(true));\n` }, "a.test.mjs::works");
  assert.equal(status, DID_NOT_RUN, out);
});

test("a test file with a syntax error exits 75", () => {
  assert.equal(run({ "a.test.mjs": "test(\n" }, "a.test.mjs::works").status, DID_NOT_RUN);
});

test("a build that fails before a test under tests/ exits 75", () => {
  const { status, out } = run(
    { "tests/a.test.mjs": `${HEAD}test("works", () => assert.ok(true));\n` }, "tests/a.test.mjs::works",
    // A stand-in npx, so nothing is downloaded and the build fails.
    (cwd) => ({ PATH: `${join(cwd, "bin")}:${process.env.PATH}` }),
    (cwd) => {
      mkdirSync(join(cwd, "bin"));
      writeFileSync(join(cwd, "bin/npx"), "#!/bin/sh\necho the build broke\nexit 1\n");
      chmodSync(join(cwd, "bin/npx"), 0o755);
    },
  );
  assert.equal(status, DID_NOT_RUN, out);
  assert.match(out, /the build failed/);
});

test("a copy of the packages that fails exits 75", () => {
  const { status, out } = run({ "tests/a.test.mjs": `${HEAD}test("works", () => assert.ok(true));\n` }, "tests/a.test.mjs::works", undefined, (cwd) => {
    symlinkSync(join(cwd, "no-such-folder"), join(cwd, "node_modules"));
  });
  assert.equal(status, DID_NOT_RUN, out);
  assert.match(out, /could not be copied/);
});

test("a call with no test named is a usage error, 2", () => {
  assert.equal(run({}, "a.test.mjs").status, 2);
});
