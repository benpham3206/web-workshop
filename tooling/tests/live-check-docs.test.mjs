// What a host must do is held by `make live-check`, so the prose that used to hold it goes. A rule stated
// in two places drifts, and a builder reads the prose and trusts it. The site's AGENTS.md names the command
// in one sentence, and the command's rules live in scripts/live-check.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RULES } from "../../scripts/live-check.mjs";
import { ROOT } from "../lib/inputs.mjs";

const read = (/** @type {string} */ path) => readFileSync(join(ROOT, path), "utf8");
// A function, so each test reads the file itself and tooling/mutants.json can name the tests that need a break.
const agents = () => read("templates/site/AGENTS.md");

/** The text of one hazard: from its bold name to the next hazard or the next heading. @param {string} name */
function hazard(name) {
  const start = agents().indexOf(`- **${name}`);
  assert.notEqual(start, -1, `templates/site/AGENTS.md has no hazard named "${name}"`);
  const rest = agents().slice(start + 1);
  const end = rest.search(/\n- \*\*|\n## /);
  return rest.slice(0, end === -1 ? undefined : end);
}

test("the hazard 'What a host must do' is one sentence that names the command", () => {
  const text = hazard("What a host must do");
  assert.match(text, /`make live-check SITE=https:\/\//);
  assert.match(text, /HOST=github-pages/, "it says what a builder on GitHub Pages adds");
  assert.equal(text.trim().split("\n").length, 1, "the hazard is one paragraph, with no list under it");
  assert.equal((text.replace(/`[^`]*`/g, "").match(/[.?!](\s|$)/g) ?? []).length, 1, "the hazard is one sentence");
});

test("no rule the command checks is still stated as prose beside it", () => {
  const text = hazard("What a host must do");
  for (const stale of [/ssl_buffer_size/, /max-age=31536000/, /Brotli|gzip/, /trailing slash/, /RFC 8446/, /no-cache/, /HTTP\/2/]) {
    assert.doesNotMatch(text, stale, `the hazard still states ${stale}, which the command checks`);
  }
});

test("the hazard 'Security policy is a meta tag' names the command for what a meta tag cannot do", () => {
  const text = hazard("Security policy is a meta tag");
  assert.match(text, /frame-ancestors/);
  assert.match(text, /`make live-check`/);
  assert.doesNotMatch(text, /move it to a host/, "the command now says when to move, so the prose does not");
  assert.doesNotMatch(text, /cannot send headers/, "which hosts cannot send headers is the command's host table, with the page it was read on");
});

test("the file map lists the command's script, and the commands lists name the command", () => {
  assert.match(agents(), /^scripts\/live-check\.mjs {2,}/m);
  assert.match(read("README.md"), /^make live-check\b.*#/m);
  assert.match(read("templates/site/README.md"), /^make live-check\b.*#/m);
});

test("every rule the command checks has a reason a builder can read in docs/reference/live-check-reference.md", () => {
  const reference = read("docs/reference/live-check-reference.md");
  for (const rule of RULES) assert.ok(reference.includes(`\`${rule.id}\``), `${rule.id} is in the command and not in the reference`);
});

test("the changelog says what a builder can now do", () => {
  const unreleased = read("CHANGELOG.md").split(/^## /m).find((section) => section.startsWith("Unreleased")) ?? "";
  assert.match(unreleased, /make live-check SITE=https:\/\//);
  assert.match(unreleased, /GitHub Pages/);
});
