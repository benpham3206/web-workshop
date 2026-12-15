// A builder can say no to a check of taste or layout, and a check that protects a visitor has no way out.
// These tests hold scripts/checks.json, the refusals, and the way a check that is off is reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { advice, CHECKS, found, lines, note, REASON_LENGTH, refuse } from "../scripts/checks.mjs";

const REASON = "This page is a poster, so no button leads.";
const switchable = CHECKS.filter((check) => check.switch).map((check) => check.id);
const kept = CHECKS.filter((check) => !check.switch);

/** The checks that tests/*.test.mjs name, which a check that is off must be able to skip. */
const named = () => readdirSync("tests").filter((name) => name.endsWith(".test.mjs"))
  .flatMap((name) => [...readFileSync(join("tests", name), "utf8").matchAll(/^check\(\s*"([a-z-]+)"/gm)].map((match) => match[1]));

/** @param {string[]} problems */
const said = (problems) => problems.join("\n");

test("the id one-leading-action is a check with a switch, which app-workshop's example names", () => {
  assert.ok(switchable.includes("one-leading-action"));
  assert.deepEqual(refuse([{ id: "one-leading-action", why: REASON }]), { off: new Map([["one-leading-action", REASON]]), problems: [] });
});

test("each check has an id, a sentence that leads with its purpose, and a switch or the reason it has none", () => {
  assert.ok(CHECKS.length >= 20, "the list of checks is nearly empty");
  assert.equal(new Set(CHECKS.map((check) => check.id)).size, CHECKS.length, "two checks share an id");
  for (const check of CHECKS) {
    assert.match(check.id, /^[a-z][a-z-]*$/, "an id is lowercase words joined by hyphens, the shape product.json's schema allows");
    assert.match(check.says, /^So [a-z].*[^.]\.$/, `${check.id} must lead with its purpose: "So ..., ..."`);
    assert.ok(!check.says.includes("—"), `${check.id} has an em dash`);
    if (check.switch) assert.equal(check.why, undefined, `${check.id} has a switch, so it has no reason to give for lacking one`);
    else assert.ok((check.why ?? "").length >= REASON_LENGTH && /\.$/.test(check.why ?? ""), `${check.id} has no switch and gives no reason`);
  }
  for (const id of ["scripts-and-styles", "no-errors", "works-without-javascript", "reduced-motion", "contrast", "accessibility", "true-facts", "privacy-page", "working-links", "first-paint"]) {
    assert.ok(kept.some((check) => check.id === id), `${id} protects a visitor, and has a place in the list with no switch`);
  }
  for (const id of ["one-leading-action", "menu", "banned-words"]) assert.ok(switchable.includes(id), `${id} is a taste check, and has a switch`);
});

test("each check with a switch is held by a test that names it, and no test names a check without one", () => {
  const used = named();
  assert.deepEqual([...new Set(used)].sort(), [...switchable].sort());
});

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

test("a reason of the least length, and a list of several checks, are accepted", () => {
  const reason = "y".repeat(REASON_LENGTH);
  const entries = [{ id: "menu", why: reason }, { id: "footer-rule", why: `  ${REASON}  ` }];
  assert.deepEqual(refuse(entries), { off: new Map([["menu", reason], ["footer-rule", REASON]]), problems: [] });
  assert.deepEqual(refuse([]), { off: new Map(), problems: [] });
});

test("one wrong entry turns every check back on", () => {
  const { off, problems } = refuse([{ id: "menu", why: REASON }, { id: "no-such-check", why: REASON }, { id: "footer-rule", why: "no" }]);
  assert.equal(off.size, 0);
  assert.equal(problems.length, 2);
});

test("a failure of a check that is on names its id and how to turn it off", () => {
  const text = advice("menu");
  assert.match(text, /This is the check menu\./);
  assert.ok(text.includes('{ "id": "menu", "why": "<at least 12 characters>" }'));
  assert.ok(text.includes("site.checks_off in product.json"));
});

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

test("a check that is on fails with its id and how to turn it off, and one that is off is skipped with its reason", { timeout: 60_000 }, () => {
  const broken = run({ passes: false, off: [] });
  assert.equal(broken.status, 1);
  assert.match(broken.output, /^not ok 1 - the page leads with one action/m);
  assert.ok(broken.output.includes('This is the check one-leading-action. To turn it off, add { "id": "one-leading-action"'), broken.output);
  assert.deepEqual(broken.records, [], "a check that is on leaves no record");

  const off = [{ id: "one-leading-action", why: REASON }];
  const skipped = run({ passes: false, off });
  assert.equal(skipped.status, 0, skipped.output);
  assert.match(skipped.output, new RegExp(`^ok 1 - the page leads with one action # SKIP off: ${REASON}$`, "m"));
  assert.match(skipped.output, /^# pass 0$/m);
  assert.match(skipped.output, /^# skipped 1$/m);
  assert.deepEqual(skipped.records.map((line) => [line.id, line.outcome]), [["one-leading-action", "failed"]]);

  const would = run({ passes: true, off });
  assert.equal(would.status, 0, would.output);
  assert.match(would.output, /^# pass 0$/m, "a check that is off never counts as passed");
  assert.deepEqual(would.records.map((line) => [line.id, line.outcome]), [["one-leading-action", "passed"]]);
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

test("the report says what a check that is off found, and says nothing when none is off", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "checks-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const off = new Map([["menu", REASON], ["footer-rule", "The footer is a poster's edge."], ["plain-code", "Code here is highlighted on purpose."]]);
  assert.deepEqual(found(folder, off).map((one) => one.found), [null, null, null], "with no records no test is said to have run");
  note(folder, { id: "menu", test: "a", outcome: "passed" });
  note(folder, { id: "menu", test: "b", outcome: "passed" });
  note(folder, { id: "footer-rule", test: "c", outcome: "failed", detail: "the rule runs wide" });
  note(folder, { id: "footer-rule", test: "d", outcome: "passed" });
  note(folder, { id: "plain-code", test: "e", outcome: "skipped", detail: "this Chrome draws WebGL in software" });
  const list = found(folder, off);
  assert.deepEqual(list.map((one) => [one.id, one.found]), [["menu", "passed"], ["footer-rule", "failed"], ["plain-code", null]]);
  const printed = lines(list);
  assert.equal(printed[0], "3 checks are off in product.json, under site.checks_off. A check that is off is skipped and never counts as passed.");
  assert.equal(printed[1], `  [off] menu: ${REASON} Its test ran anyway and passed, so it can be turned back on.`);
  assert.ok(printed[2].endsWith("Its test ran anyway and failed, so the page breaks it."));
  assert.ok(printed[3].endsWith("Its test skipped itself and did not run, so nothing says whether it would pass."), printed[3]);
  assert.ok(found(folder, new Map([["menu", REASON]])).every((one) => one.skipped === 0));
  assert.ok(lines(found(folder, new Map([["unseen", REASON]])))[1].endsWith("No test of it ran in this run."));
  // A check with one test that passed and one that skipped itself is not said to have passed whole.
  note(folder, { id: "menu", test: "f", outcome: "skipped" });
  assert.ok(lines(found(folder, new Map([["menu", REASON]])))[1].endsWith("Its test ran anyway and passed, but 1 test skipped itself and did not run, so only part of the check was held."));
  assert.deepEqual(lines([]), []);
  assert.ok(!lines(list, false)[1].includes("Its test"), "where no test ran, the list says no such thing");
});

// A list of off checks that a run can skip printing is a check turned off in silence. So the make targets
// that run the tests have to refuse a wrong entry first, and end with the list, whether or not a test failed.
test("make verify refuses a wrong entry first and ends with the checks that are off, and make test-browsers ends the same way", () => {
  const makefile = readFileSync("Makefile", "utf8");
  const recipe = (/** @type {string} */ target) => new RegExp(`^${target}:.*\\n((?:\\t.*\\n)+)`, "m").exec(makefile)?.[1] ?? "";
  assert.match(recipe("verify"), /\$\(MAKE\)[^;]* verify-steps \|\| status=\$\$\?; node scripts\/checks\.mjs --report \|\| status=1; exit \$\$status\s*$/,
    "make verify must run its steps, then print the list whatever they did, then exit with their status");
  assert.match(recipe("test-browsers"), /^\t@node scripts\/checks\.mjs >\/dev\/null \|\| exit 1;/, "make test-browsers must refuse a wrong entry before it runs a test");
  assert.match(recipe("test-browsers"), /node scripts\/checks\.mjs --report \|\| status=1; exit \$\$status\s*$/, "make test-browsers must end with the list");
  const first = spawnSync("make", ["-n", "verify-steps"], { encoding: "utf8", env: { ...process.env, MAKEFLAGS: "", MAKELEVEL: "" } });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.split("\n")[0], "node scripts/checks.mjs", "the first step of make verify refuses a wrong entry and clears the last run's records");
});
