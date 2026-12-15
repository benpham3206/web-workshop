import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { budgets, checkOptional } from "../scripts/budgets.mjs";
import baseline from "./budgets.baseline.json" with { type: "json" };

const switches = readFileSync("src/site.ts", "utf8");
test("the disabled mascot leaves no code in dist", { skip: /mascot:\s*true/.test(switches) }, () => {
  const all = readdirSync("dist", { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  assert.ok(checkOptional(all, readFileSync("dist/index.html", "utf8"), switches));
});

test("budgets stay at or below the baseline", () => {
  /** @type {Record<string, number>} */
  const ceilings = baseline;
  for (const [key, value] of Object.entries(budgets)) {
    assert.ok(Object.hasOwn(baseline, key), `budgets.${key} is missing from tests/budgets.baseline.json.`);
    const ceiling = ceilings[key];
    assert.ok(Number.isFinite(value), `budgets.${key} must be a finite number.`);
    assert.ok(Number.isFinite(ceiling), `The baseline for budgets.${key} must be a finite number.`);
    assert.ok(
      value <= ceiling,
      `budgets.${key} rose from ${ceiling} to ${value}. Cut the cost instead of raising the budget (AGENTS.md rule 5). Lowering a budget is fine; lower tests/budgets.baseline.json with it.`,
    );
  }

  for (const key of Object.keys(baseline)) {
    assert.ok(Object.hasOwn(budgets, key), `budgets.${key} was removed. Keep the budget (AGENTS.md rule 5).`);
  }
});
