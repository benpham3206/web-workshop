// A stranger who opens the repository learns from the README whether they may reuse the code.
// While there is no license file, the README says so near the top. Once one exists, it stops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const NOTICE = "This repository has no license yet, so nobody else may reuse its code until the owner chooses one.";
const UNDECIDED = "The owner has not decided which license that will be.";
const TOP = 40;

test("the README says whether there is a license", () => {
  // A comment is not shown on the rendered page, so a notice inside one is a notice nobody reads.
  const readme = readFileSync(join(ROOT, "README.md"), "utf8").replace(/<!--[\s\S]*?(-->|$)/g, "");
  const licensed = readdirSync(ROOT).some((name) => /^(LICENSE|COPYING)(\.(md|txt))?$/.test(name) && statSync(join(ROOT, name)).isFile());
  if (licensed) {
    assert.ok(!readme.includes(NOTICE), "a license file exists, so the README must stop saying there is none");
    return;
  }
  const top = readme.split("\n").slice(0, TOP).join("\n");
  assert.ok(top.includes(NOTICE), `the README's first ${TOP} lines must say there is no license`);
  assert.ok(top.includes(UNDECIDED), `the README's first ${TOP} lines must say the owner has not decided`);
});
