// A builder on an old version can find what changed since, so the changelog cannot fall behind.
// Its first version heading is Unreleased or the version in TEMPLATE_VERSION. That version and
// every tagged version have a section.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const sections = () =>
  [...readFileSync(join(ROOT, "CHANGELOG.md"), "utf8").matchAll(/^## (Unreleased|\d+\.\d+\.\d+)[ \t]*$/gm)].map((m) => m[1]);

test("the changelog's first section is Unreleased or the current version", () => {
  const version = readFileSync(join(ROOT, "TEMPLATE_VERSION"), "utf8").trim();
  const found = sections();
  assert.ok(found.length, "CHANGELOG.md has no '## Unreleased' or '## X.Y.Z' heading");
  assert.ok(["Unreleased", version].includes(found[0]), `the first section must be Unreleased or ${version}`);
  assert.ok(found.includes(version), `TEMPLATE_VERSION reads ${version}, and CHANGELOG.md has no section for it`);
});

test("every tagged version has a changelog section", (t) => {
  let tags;
  try {
    tags = execFileSync("git", ["tag", "--list", "v*"], { cwd: ROOT, encoding: "utf8" });
  } catch {
    return t.skip("git could not list the tags");
  }
  const versions = tags.split(/\s+/).filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag)).map((tag) => tag.slice(1));
  const found = new Set(sections());
  assert.deepEqual(versions.filter((v) => !found.has(v)), [], "add a CHANGELOG.md section for each tagged version");
});
