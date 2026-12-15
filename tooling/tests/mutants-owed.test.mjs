// A test that reads a document has to be able to fail when the document is wrong, so tooling/mutants.json
// holds a break for each one. These tests hold the two commands that enforce it: tooling/mutants-owed.mjs finds
// the tests that read a document and have no mutant, and tooling/one-test.mjs is the command the mutant
// runner uses to run one test of a copy. Each runs here on a small project that this file writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const OWED = join(ROOT, "tooling/mutants-owed.mjs");
const ONE = join(ROOT, "tooling/one-test.mjs");

/**
 * A folder of files for one case, under dist-site, which Git ignores and `make verify` may rebuild.
 * @param {Record<string, string>} files
 */
function project(files) {
  const home = join(ROOT, "dist-site");
  mkdirSync(home, { recursive: true });
  const folder = mkdtempSync(join(home, "owed-"));
  test.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** The runner's own variables would make a test run inside this one report to it. */
function cleanEnv() {
  const env = { ...process.env };
  for (const name of ["NODE_TEST_CONTEXT", "MAKEFLAGS", "MFLAGS", "MAKELEVEL"]) delete env[name];
  return env;
}

/**
 * What the command says for a project, and whether it failed.
 * @param {string} folder
 * @param {string[]} mutants the tests the mutants file names
 * @param {string[]} tests the test files to run
 */
function owes(folder, mutants, tests) {
  writeFileSync(join(folder, "mutants.json"), JSON.stringify({ mutants: mutants.map((name) => ({ test: name })) }));
  const ran = spawnSync(process.execPath, [OWED, "--root", folder, "--mutants", "mutants.json", ...tests], { cwd: folder, encoding: "utf8", env: cleanEnv() });
  return { failed: ran.status !== 0, said: ran.stdout.split("\n").filter((line) => line.startsWith("mutants owed:")).join("\n") };
}

test("a test that reads a Markdown file owes a mutant, and stops owing it once a mutant names the test", () => {
  const folder = project({
    "NOTES.md": "# Notes\n",
    "read.test.mjs": 'import { test } from "node:test";\nimport { readFileSync } from "node:fs";\n'
      + 'test("the notes say hello", () => { readFileSync("NOTES.md", "utf8"); });\n',
  });
  const without = owes(folder, [], ["read.test.mjs"]);
  assert.ok(without.failed, "a test that reads NOTES.md with no mutant must fail the run");
  assert.match(without.said, /read\.test\.mjs::the notes say hello reads NOTES\.md and no mutant/);
  const withOne = owes(folder, ["read.test.mjs::the notes say hello"], ["read.test.mjs"]);
  assert.ok(!withOne.failed, withOne.said);
  assert.match(withOne.said, /each of the 1 tests that read a document has a mutant/);
});

test("a workflow and dependabot.yml are documents, and a read after an await still belongs to its test", () => {
  const folder = project({
    ".github/workflows/ci.yml": "name: ci\n",
    ".github/dependabot.yml": "version: 2\n",
    "later.test.mjs": 'import { test } from "node:test";\nimport { readFile } from "node:fs/promises";\n'
      + 'test("the workflow, read late", async () => { await Promise.resolve(); await readFile(".github/workflows/ci.yml", "utf8"); });\n'
      + 'test("the config", async () => { await readFile(".github/dependabot.yml", "utf8"); });\n',
  });
  const found = owes(folder, [], ["later.test.mjs"]);
  assert.ok(found.failed);
  assert.match(found.said, /later\.test\.mjs::the workflow, read late reads \.github\/workflows\/ci\.yml/);
  assert.match(found.said, /later\.test\.mjs::the config reads \.github\/dependabot\.yml/);
});

test("a file that is no document, a write, and a read by the factory's own code owe nothing", () => {
  const folder = project({
    "data.json": "{}\n",
    "NOTES.md": "# Notes\n",
    "lib.mjs": 'import { readFileSync } from "node:fs";\nexport const notes = () => readFileSync("NOTES.md", "utf8");\n',
    "quiet.test.mjs": 'import { test } from "node:test";\nimport { readFileSync, writeFileSync } from "node:fs";\nimport { notes } from "./lib.mjs";\n'
      + 'test("reads data, writes notes, and calls the factory", () => { readFileSync("data.json", "utf8"); writeFileSync("OUT.md", "x"); notes(); });\n',
  });
  const found = owes(folder, [], ["quiet.test.mjs"]);
  assert.ok(!found.failed, found.said);
});

test("a document read outside any test is flagged, because no mutant can name the test that needs it", () => {
  const folder = project({
    "NOTES.md": "# Notes\n",
    "top.test.mjs": 'import { test } from "node:test";\nimport { readFileSync } from "node:fs";\n'
      + 'const notes = readFileSync("NOTES.md", "utf8");\ntest("uses the notes", () => { notes.length; });\n',
  });
  const found = owes(folder, ["top.test.mjs::uses the notes"], ["top.test.mjs"]);
  assert.ok(found.failed, "a read at the top of a file must fail the run");
  assert.match(found.said, /NOTES\.md is read outside any test/);
});

test("a failing test fails the run, with or without a mutant", () => {
  const folder = project({
    "bad.test.mjs": 'import { test } from "node:test";\nimport assert from "node:assert/strict";\ntest("fails", () => { assert.equal(1, 2); });\n',
  });
  assert.ok(owes(folder, [], ["bad.test.mjs"]).failed);
});

/**
 * Runs one-test.mjs on a project of three tests, and returns its exit code and what it said.
 * @param {string} folder
 * @param {string} name
 */
function runOne(folder, name) {
  const ran = spawnSync(process.execPath, [ONE, `x.test.mjs::${name}`], { cwd: folder, encoding: "utf8", env: cleanEnv() });
  return { status: ran.status, said: ran.stdout + ran.stderr };
}

test("one-test passes only when exactly the named test ran and passed", () => {
  const folder = project({
    "x.test.mjs": 'import { test } from "node:test";\nimport assert from "node:assert/strict";\n'
      + 'test("holds", () => {});\n'
      + 'test("holds, and more", () => {});\n'
      + 'test("breaks", () => { assert.equal(1, 2); });\n'
      + 'test("waits", (t) => { t.skip("a reason"); });\n'
      + 'test("has (marks) [and] a.dot", () => {});\n',
  });
  assert.equal(runOne(folder, "holds").status, 0, "a test that passes is a pass, and its longer neighbor does not run with it");
  assert.equal(runOne(folder, "has (marks) [and] a.dot").status, 0, "a name with pattern characters is matched as written");
  const broke = runOne(folder, "breaks");
  assert.equal(broke.status, 1);
  assert.match(broke.said, /"breaks" in x\.test\.mjs failed/);
  // 75 is "did not run", which the mutant runner fails on, so neither can read as a test that caught the break.
  const skipped = runOne(folder, "waits");
  assert.equal(skipped.status, 75, "a skipped test did not run, and is neither a pass nor a catch");
  assert.match(skipped.said, /did not run, so it caught nothing: the test was marked SKIP/);
  const none = runOne(folder, "no such test");
  assert.equal(none.status, 75, "a name that matches nothing did not run");
  assert.match(none.said, /did not run, so it caught nothing: no test is named that/);
});

test("one-test asks for a file and a name", () => {
  const ran = spawnSync(process.execPath, [ONE, "x.test.mjs"], { cwd: ROOT, encoding: "utf8", env: cleanEnv() });
  assert.equal(ran.status, 2);
  assert.match(ran.stderr, /give the test as "<file>::<name>"/);
});

test("make verify at the workshop runs the factory tests with the document check, then the mutants", () => {
  const ran = spawnSync("make", ["-n", "verify-steps"], { cwd: ROOT, encoding: "utf8", env: cleanEnv() });
  assert.equal(ran.status, 0, ran.stderr);
  const lines = ran.stdout.split("\n");
  const factory = lines.findIndex((line) => line.includes("tooling/mutants-owed.mjs tooling/tests/"));
  const mutants = lines.findIndex((line) => line.includes("vendor/app-workshop/mutants.py tooling/mutants.json"));
  assert.ok(factory >= 0, "make verify never runs tooling/mutants-owed.mjs on the factory's tests");
  assert.ok(mutants > factory, "make verify never runs the mutants after the factory's tests");
});
