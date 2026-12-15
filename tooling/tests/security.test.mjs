// A person who finds a hole can find where to report it, and Dependabot reads a config it understands.
// The allowed keys come from GitHub's Dependabot options reference, read on 2026-12-14:
// https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
// yaml comes with @astrojs/check. The workshop's package.json gains no dependency for one test.
import { parse } from "yaml";
import { ROOT } from "../lib/inputs.mjs";

const TOP_KEYS = ["version", "updates", "registries", "multi-ecosystem-groups"];
const UPDATE_KEYS = [
  "package-ecosystem", "directory", "directories", "schedule", "allow", "assignees", "commit-message", "cooldown",
  "exclude-paths", "groups", "ignore", "insecure-external-code-execution", "labels", "milestone",
  "multi-ecosystem-group", "open-pull-requests-limit", "pull-request-branch-name", "rebase-strategy", "registries",
  "target-branch", "vendor", "versioning-strategy",
];
const SCHEDULE_KEYS = ["interval", "day", "time", "timezone", "cronjob"];
const GROUP_KEYS = ["applies-to", "dependency-type", "exclude-patterns", "group-by", "patterns", "update-types"];
const IGNORE_KEYS = ["dependency-name", "versions", "update-types"];

/**
 * The parts of .github/dependabot.yml these tests read.
 * @typedef {object} Update
 * @property {string} package-ecosystem
 * @property {string} directory
 * @property {{ interval: string }} schedule
 * @property {Record<string, { patterns: string[], "update-types": string[] }>} [groups]
 * @property {{ "dependency-name": string, versions: string[] }[]} [ignore]
 */
/** @returns {{ version: number, updates: Update[] }} */
const dependabot = () => parse(readFileSync(join(ROOT, ".github/dependabot.yml"), "utf8"));

/** @param {object} object @param {string[]} allowed */
function unknown(object, allowed) {
  return Object.keys(object).filter((key) => !allowed.includes(key));
}

test("SECURITY.md says how to report a hole privately, and the README links to it", () => {
  const path = join(ROOT, "SECURITY.md");
  assert.ok(existsSync(path), "write SECURITY.md at the root");
  const policy = readFileSync(path, "utf8");
  assert.match(policy, /Report a vulnerability/, "name GitHub's private reporting button");
  assert.match(policy, /Report it privately through GitHub, never in a public issue\./, "send the reporter to the private channel");
  assert.match(policy, /put no detail of the hole in it/, "keep the detail out of the issue that asks for a private route");
  assert.doesNotMatch(policy, /[\w.+-]+@[\w-]+\.[\w.]+/, "name no personal address");
  assert.match(readFileSync(join(ROOT, "README.md"), "utf8"), /\]\(SECURITY\.md\)/, "link SECURITY.md from the README");
});

test("the Dependabot config uses only documented keys and proposes monthly grouped updates", () => {
  const config = dependabot();
  assert.equal(config.version, 2);
  assert.deepEqual(unknown(config, TOP_KEYS), []);
  assert.deepEqual(config.updates.map((update) => update["package-ecosystem"]).sort(), ["github-actions", "npm"]);
  for (const update of config.updates) {
    const name = update["package-ecosystem"];
    assert.deepEqual(unknown(update, UPDATE_KEYS), [], name);
    assert.deepEqual(unknown(update.schedule, SCHEDULE_KEYS), [], name);
    assert.equal(update.schedule.interval, "monthly", name);
    assert.equal(update.directory, "/", `${name} reads the repository's root`);
    const groups = Object.values(update.groups ?? {});
    for (const group of groups) assert.deepEqual(unknown(group, GROUP_KEYS), [], name);
    assert.deepEqual(
      groups.map((group) => [group.patterns, group["update-types"]]),
      [[["*"], ["minor", "patch"]], [["*"], ["major"]]],
      `${name} proposes minor and patch updates in one group and major updates in another, each for every dependency`,
    );
    for (const rule of update.ignore ?? []) assert.deepEqual(unknown(rule, IGNORE_KEYS), [], name);
  }
});

test("Dependabot proposes no version that needs a newer Node than .nvmrc", () => {
  const npm = dependabot().updates.find((update) => update["package-ecosystem"] === "npm");
  assert.ok(npm, "dependabot.yml has no npm entry");
  const ignored = Object.fromEntries((npm.ignore ?? []).map((rule) => [rule["dependency-name"], rule.versions]));
  assert.equal(readFileSync(join(ROOT, ".nvmrc"), "utf8").trim(), "22.22.0", "the Node pin moved; read these ignores again");
  assert.deepEqual(ignored.astro, [">=7.4.2"]);
  assert.deepEqual(ignored["@astrojs/react"], [">7.1.8"]);
});
