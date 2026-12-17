// A builder can say no to a check of taste or layout, and a check that protects a visitor has no way out.
// These tests hold scripts/checks.json, the refusals, and the way a check that is off is reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CHECKS, REASON_LENGTH, refuse } from "../scripts/checks.mjs";

const REASON = "This page is a poster, so no button leads.";
const kept = CHECKS.filter((check) => !check.switch);


/** @param {string[]} problems */
const said = (problems) => problems.join("\n");


/**
 * Runs a test file of one check in a folder whose product.json turns the named checks off, and returns the run.
 * @param {object} options
 * @param {boolean} options.passes whether the check's own assertion holds
 * @param {{ id: string, why: string }[]} options.off
 * @param {string} [options.body] the check's function, as source, in place of one that asserts `passes`
 */
function run({ passes, off, body = `() => assert.ok(${passes}, "the page has two filled buttons")` }) {
  const folder = mkdtempSync(join(tmpdir(), "checks-"));
  try {
    writeFileSync(join(folder, "product.json"), JSON.stringify({ site: { checks_off: off } }));
    writeFileSync(join(folder, "one.test.mjs"),
      `import assert from "node:assert/strict";\nimport { check } from ${JSON.stringify(pathToFileURL(join(process.cwd(), "tests/check.mjs")).href)};\n`
      + `check("one-leading-action", "the page leads with one action", ${body});\n`);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const ran = spawnSync(process.execPath, ["--test", "one.test.mjs"], { cwd: folder, encoding: "utf8", env });
    // A check that is on leaves no record.
    const file = join(folder, "test-results/checks-off.jsonl");
    const records = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
    return { output: ran.stdout, status: ran.status, records: records ? records.split("\n").map((line) => JSON.parse(line)) : [] };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}


test("an unknown id, a short reason, a repeated id, and a check with no switch are each refused with their message", () => {
  const refused = (/** @type {unknown} */ entries) => {
    const { off, problems } = refuse(entries);
    assert.equal(off.size, 0, "a refused list turns no check off");
    return said(problems);
  };
  assert.match(refused([{ id: "no-such-check", why: REASON }]), /^site\.checks_off names no-such-check, which is not a check that can be turned off\. These can: .*menu.*one-leading-action/);
  assert.ok(!refused([{ id: "no-such-check", why: REASON }]).includes("contrast,"), "the ids it offers are only the ones with a switch");
  assert.equal(refused([{ id: "menu", why: "too short" }]),
    `site.checks_off turns menu off with a reason of 9 characters. Give at least ${REASON_LENGTH}, so the next person knows why.`);
  assert.equal(refused([{ id: "menu", why: "x".repeat(REASON_LENGTH - 1) }]).includes("11 characters"), true);
  assert.equal(refused([{ id: "menu", why: " ".repeat(30) + "short" }]).includes("5 characters"), true, "the reason is trimmed before it is counted");
  assert.equal(refused([{ id: "menu", why: REASON }, { id: "menu", why: REASON }]), "site.checks_off names menu twice. Name each check once, with one reason.");
  for (const check of kept) {
    assert.equal(refused([{ id: check.id, why: REASON }]), `site.checks_off cannot turn off ${check.id}. ${check.why}`);
  }
  assert.match(refused("menu"), /must be a list/);
  assert.match(refused([{ why: REASON }]), /holds an entry with no id/);
});

test("a check that is off and skips itself is recorded as skipped, never as passed, even when it skips after an await", { timeout: 60_000 }, () => {
  const off = [{ id: "one-leading-action", why: REASON }];
  const reason = "this Chrome draws WebGL in software";
  const bodies = {
    "at once": `(t) => { t.skip(${JSON.stringify(reason)}); }`,
    "after an await": `async (t) => { await new Promise((done) => setTimeout(done, 20)); t.skip(${JSON.stringify(reason)}); }`,
    "with no reason": "(t) => { t.skip(); }",
  };
  for (const [when, body] of Object.entries(bodies)) {
    const ran = run({ passes: true, off, body });
    assert.equal(ran.status, 0, ran.output);
    assert.match(ran.output, new RegExp(`^ok 1 - the page leads with one action # SKIP off: ${REASON}$`, "m"), when);
    assert.deepEqual(ran.records.map((line) => [line.id, line.outcome]), [["one-leading-action", "skipped"]], `a check that skipped itself ${when} was recorded as passed`);
  }
  assert.equal(run({ passes: true, off, body: bodies["after an await"] }).records[0].detail, reason, "the record keeps the reason the test gave");
  // Node never calls a test whose options skip it.
  for (const [skip, detail] of /** @type {const} */ ([[JSON.stringify(reason), reason], ["true", ""]])) {
    const ran = run({ passes: true, off, body: `{ skip: ${skip} }, () => { throw new Error("it ran"); }` });
    assert.match(ran.output, new RegExp(`^ok 1 - the page leads with one action # SKIP off: ${REASON}$`, "m"));
    assert.deepEqual(ran.records.map((line) => [line.id, line.outcome, line.detail]), [["one-leading-action", "skipped", detail]], `a check whose options say skip: ${skip}`);
  }
  // A test that skips and then fails has not skipped.
  const both = run({ passes: true, off, body: `(t) => { t.skip("x"); throw new Error("the page has two filled buttons"); }` });
  assert.deepEqual(both.records.map((line) => line.outcome), ["failed"]);
  // With the check on, a test that skips itself is skipped as before, and leaves no record.
  const on = run({ passes: true, off: [], body: bodies["at once"] });
  assert.match(on.output, /^ok 1 - the page leads with one action # SKIP /m);
  assert.deepEqual(on.records, []);
});
