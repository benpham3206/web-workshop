// The site's rules for a visitor point at real files and real tests, and BEHAVIORS.md is their render.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BY_HAND, load, PAGE, problems, render } from "../scripts/behaviors.mjs";

const data = load();
const rules = data.groups.flatMap((group) => group.rules);

test("every rule names a file that exists and checks that exist", () => {
  assert.deepEqual(problems(data), []);
});

test("BEHAVIORS.md is what the rules render", () => {
  assert.equal(readFileSync(PAGE, "utf8"), render(data), "Run node scripts/behaviors.mjs after changing tests/behaviors.json.");
});

test("a rule that points at nothing is reported by name", () => {
  const broken = structuredClone(data);
  const [first, second, third] = broken.groups.flatMap((group) => group.rules);
  first.held_by = "src/no-such-file.astro";
  second.checks = ["tests/site.test.mjs#a test nobody wrote"];
  third.checks = [BY_HAND];
  third.gap = "";
  const found = problems(broken);
  assert.ok(found.includes(`rule ${first.id} is held by a file that does not exist: src/no-such-file.astro`));
  assert.ok(found.includes(`rule ${second.id}: tests/site.test.mjs has no test named "a test nobody wrote"`));
  assert.ok(found.includes(`rule ${third.id} is checked only by hand, so gap must say what the builder does`));
  assert.equal(found.length, 3);
});

test("a rule serves a level a release must meet, and two rules never share an id", () => {
  const broken = structuredClone(data);
  const [first, second] = broken.groups.flatMap((group) => group.rules);
  first.level = "timeless";
  second.id = first.id;
  const found = problems(broken);
  assert.ok(found.some((line) => line.includes("level must be one of great, outstanding")));
  assert.ok(found.some((line) => line.includes("the id is used twice")));
});

test("most rules have a test, and each one checked only by hand says what is left", () => {
  const byHand = rules.filter((rule) => rule.checks.every((check) => check === BY_HAND));
  assert.ok(byHand.length * 4 <= rules.length, "more than a quarter of the rules have no automated check");
  for (const rule of byHand) assert.ok(rule.gap.length > 0, rule.id);
});
