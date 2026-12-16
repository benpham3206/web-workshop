// The CI matrix runs the same generated-site tests that make verify ALL=1 runs locally.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { counts } from "../scripts/ci-local.mjs";

const cases = new Map([
  ["colors", ["factory", "a generated site with its own colors"]],
  ["dew", ["factory", "a generated site with Dew on"]],
  ["world", ["factory", "a generated site whose home is the world"]],
  ["smallest", ["site-only", "a site made from the smallest product"]],
]);

const [part, mode] = process.argv.slice(2);
const selected = cases.get(part);
assert.ok(selected, `Unknown generated site: ${part}`);

const command = (/** @type {string} */ program, /** @type {string[]} */ args) =>
  execFileSync(program, args, { encoding: "utf8" }).trim();

if (mode === "key") {
  // Only a fresh GitHub checkout can reuse these passes. The image's version stands for the packages it comes with.
  // The generated sites read the templates, fixtures, scripts, sources, and lockfile. The guides
  // and the root project summaries are never copied into a site or read by any of these four tests.
  const { AGAIN, ImageOS, ImageVersion, RUNNER_ARCH } = process.env;
  if (process.env.GITHUB_ACTIONS === "true" && AGAIN !== "1" && ImageOS && ImageVersion && RUNNER_ARCH && !command("git", ["status", "--porcelain"])) {
    const summaries = new Set(["README.md", "CHANGELOG.md", "GOAL.md", "RELEASE.md", "SECURITY.md"]);
    const source = command("git", ["ls-tree", "-rz", "HEAD"]).split("\0").filter((entry) => {
      const path = entry.slice(entry.indexOf("\t") + 1);
      return path && !path.startsWith("docs/") && !summaries.has(path);
    });
    const tools = [process.version, command("npm", ["--version"]), command("make", ["--version"]), command("uname", ["-sr"])];
    // Playwright's WebKit revision is pinned by the lockfile. Check the version of system Chrome,
    // or use the pinned Playwright Chromium shell the workflow installed as a fallback.
    if (part !== "colors") {
      const chrome = spawnSync("google-chrome", ["--version"], { encoding: "utf8" });
      tools.push(chrome.status === 0 ? chrome.stdout.trim() : "Playwright Chromium");
    }
    console.log(createHash("sha256").update(JSON.stringify([part, source, ImageOS, ImageVersion, RUNNER_ARCH, tools])).digest("hex"));
  }
} else {
  const directory = process.env.PASS_DIRECTORY;
  const key = process.env.PASS_KEY;
  const receipt = directory && key ? join(directory, "pass.json") : null;
  if (mode === "show-pass") {
    assert.ok(receipt);
    const saved = JSON.parse(readFileSync(receipt, "utf8"));
    assert.equal(saved.key, key);
    assert.equal(saved.part, part);
    assert.match(saved.commit, /^[a-f0-9]{40}$/);
    assert.match(saved.run, /^\d+$/);
    console.log(`NOT RUN AGAIN. Generated site ${part} passed at ${saved.commit.slice(0, 7)} in GitHub run ${saved.run}.`);
  } else {
    assert.equal(mode, undefined);
    const [file, name] = selected;
    // On GitHub a missing WebKit fails a site's Safari test. On a change only the example installs it, so here the test
    // says it was skipped. With AGAIN=1 every part installs it, and a missing one fails again.
    const env = { ...process.env, ALL: "1", ...(process.env.AGAIN !== "1" && { GITHUB_ACTIONS: "" }) };
    const done = spawnSync(process.execPath, ["--test", "--test-reporter=tap", `--test-name-pattern=^${name}`,
      `tooling/tests/${file}.test.mjs`], { encoding: "utf8", env });
    process.stdout.write(done.stdout ?? "");
    process.stderr.write(done.stderr ?? "");
    assert.ifError(done.error);
    assert.equal(done.status, 0);
    assert.deepEqual(counts(done.stdout), { passed: 1, failed: 0, skipped: 0 }, `The ${part} test did not run exactly once.`);
    assert.ok(done.stdout.includes(`\nok 1 - ${name}`), `The ${part} test was not selected.`);
    if (receipt) {
      writeFileSync(receipt, JSON.stringify({ key, part, commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID }));
    }
  }
}
