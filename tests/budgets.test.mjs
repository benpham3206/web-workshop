import { test } from "node:test";
import assert from "node:assert/strict";
import { budgets } from "../scripts/budgets.mjs";
import baseline from "./budgets.baseline.json" with { type: "json" };

test("budgets stay at or below the baseline", () => {
  for (const [key, value] of Object.entries(budgets)) {
    assert.ok(Object.hasOwn(baseline, key), `budgets.${key} is missing from tests/budgets.baseline.json.`);
    assert.ok(
      value <= baseline[key],
      `budgets.${key} rose from ${baseline[key]} to ${value}. Cut the cost instead of raising the budget (AGENTS.md rule 5). Lowering a budget is fine; lower tests/budgets.baseline.json with it.`,
    );
  }

  for (const key of Object.keys(baseline)) {
    assert.ok(Object.hasOwn(budgets, key), `budgets.${key} was removed. Keep the budget (AGENTS.md rule 5).`);
  }
});
