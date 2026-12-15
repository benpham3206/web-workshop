// Each checkpoint in RELEASE.md has the six parts that the file's own list names.
// A checkpoint sets the bar before its work starts. A missing part is a bar nobody set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const PARTS = ["A builder can", "Pieces", "Checks", "Review", "Decisions", "The tag"];
const SAMPLE = `## Checkpoint 9.9

**A builder can** do one new thing.

### Pieces

| Piece | The test that fails without it |
| --- | --- |
| A piece | Its test |

### Checks

None has run.

### Review

Not done.

### Decisions

- Decision: one call.

### The tag

Not given.
`;
const CUTS = {
  "A builder can": "**A builder can** do one new thing.\n",
  Pieces: "| Piece | The test that fails without it |\n",
  Checks: "### Checks\n\nNone has run.\n",
  Review: "### Review\n\nNot done.\n",
  Decisions: "- Decision: one call.\n",
  "The tag": "### The tag\n\nNot given.\n",
};

/** Each checkpoint's text by its version. */
const checkpoints = (/** @type {string} */ text) =>
  Object.fromEntries([...`${text}\n## `.matchAll(/^## Checkpoint (\d+(?:\.\d+)+)[^\n]*\n([\s\S]*?)(?=^## )/gm)].map((m) => /** @type {const} */ ([m[1], m[2]])));

function missingParts(/** @type {string} */ body) {
  const [intro, ...rest] = body.split(/^### (.+)\n/m);
  /** @type {Record<string, string>} */
  const sections = {};
  for (let i = 0; i < rest.length; i += 2) sections[rest[i].trim()] = rest[i + 1].trim();
  /** @type {Record<string, boolean>} */
  const found = {
    "A builder can": /^\*\*A builder can\*\* \S/m.test(intro),
    Pieces: /^\|.*The test that fails without it.*\n\|[ \t:|-]+\n\|[ \t]*[^|\s]/im.test(sections.Pieces ?? ""),
    Checks: Boolean(sections.Checks),
    Review: Boolean(sections.Review),
    Decisions: /^- Decision: \S/m.test(sections.Decisions ?? ""),
    "The tag": Boolean(sections["The tag"]),
  };
  return PARTS.filter((part) => !found[part]);
}

// Each test reads the file itself, so tooling/mutants.json can name the tests that need a break.
const release = () => readFileSync(join(ROOT, "RELEASE.md"), "utf8");

test("the list near the top of RELEASE.md names the six checkpoint parts in order", () => {
  const section = release().match(/^## What every checkpoint holds\n([\s\S]*?)(?=^## )/m);
  assert.ok(section, "RELEASE.md has no '## What every checkpoint holds' section");
  assert.deepEqual([...section[1].matchAll(/^\d+\. \*\*(.+?)\.\*\*/gm)].map((m) => m[1]), PARTS);
});

test("each checkpoint in RELEASE.md has the six parts", () => {
  const found = checkpoints(release());
  assert.ok(Object.keys(found).length, "RELEASE.md has no '## Checkpoint' section");
  // Add a version here when its checkpoint is written. A checkpoint stays in the file after its tag.
  for (const version of ["0.2.1", "0.3"]) assert.ok(found[version], `RELEASE.md has lost checkpoint ${version}`);
  for (const [version, body] of Object.entries(found)) assert.deepEqual(missingParts(body), [], `checkpoint ${version} is missing a part`);
});

test("a checkpoint without one part is caught", () => {
  assert.deepEqual(missingParts(checkpoints(SAMPLE)["9.9"]), []);
  for (const [part, cut] of Object.entries(CUTS)) assert.deepEqual(missingParts(checkpoints(SAMPLE.replace(cut, ""))["9.9"]), [part], part);
});

test("a Pieces table with no row is caught", () => {
  assert.deepEqual(missingParts(checkpoints(SAMPLE.replace("| A piece | Its test |\n", ""))["9.9"]), ["Pieces"]);
});
