// A builder on an old version can find what changed since, so the changelog cannot fall behind.
// Its first version heading is Unreleased or the version in TEMPLATE_VERSION. That version and
// every tagged version have a section.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const changelog = () => readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
const sections = () => [...changelog().matchAll(/^## (Unreleased|\d+\.\d+\.\d+)[ \t]*$/gm)].map((m) => m[1]);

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
  if (!versions.length) return t.skip("this checkout has no version tags; fetch them with `git fetch --tags`");
  const found = new Set(sections());
  assert.deepEqual(versions.filter((v) => !found.has(v)), [], "add a CHANGELOG.md section for each tagged version");
});

test("every released version in the changelog says what changed", () => {
  const parts = changelog().split(/^## (\d+\.\d+\.\d+)[ \t]*$/m);
  assert.ok(parts.length > 1, "CHANGELOG.md has no released version");
  for (let i = 1; i < parts.length; i += 2) {
    const body = parts[i + 1].split(/^## /m)[0];
    assert.match(body, /^- \S/m, `CHANGELOG.md says nothing changed in ${parts[i]}`);
  }
});

test("the workflow fetches the tags the changelog test reads", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/verify.yml"), "utf8");
  assert.match(workflow, /^ {10}fetch-depth: 0$/m, "a checkout without the tags makes the tagged-version test skip on GitHub");
});

test("RELEASE.md keeps the release rules, held or still the owner's to decide", () => {
  const rules = readFileSync(join(ROOT, "RELEASE.md"), "utf8").match(/^## Release rules\n([\s\S]*?)(?=^## )/m)?.[1];
  assert.ok(rules, "RELEASE.md has no '## Release rules' section");
  assert.match(rules, /^### What the code already holds\n\n(- .+\n)+/m);
  const proposals = rules.split(/^### Proposals\n/m)[1];
  assert.ok(proposals, "the release rules have no '### Proposals' section");
  const subjects = [
    "which number a change raises", "what breaks `product.json` and `plan.json` for a site",
    "what breaks a generated site", "what a builder is told", "the order of a release",
  ];
  for (const subject of subjects) {
    assert.ok(new RegExp(`^- (Decision|Decided on \\d{4}-\\d{2}-\\d{2}): ${subject.replace(/[.$]/g, "\\$&")}\\. \\S`, "m").test(proposals), `the release rules have lost: ${subject}`);
  }
});
