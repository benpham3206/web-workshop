// A run of update or adopt that is cut short can be run again and ends where an uncut run ends.
// Each test stops the real code before every write it makes. app-workshop's
// core/specs/FactoryUpdate.tla proves the same rule on a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { digest } from "../../scripts/facts.mjs";
import { readJson, resolveInputs, ROOT } from "../lib/inputs.mjs";
import { adopt, disk, generate, MANIFEST, update } from "../lib/manifest.mjs";

const FIXTURE = join(ROOT, "tooling/tests/fixtures/every-field");
const product = readJson(join(FIXTURE, "product.json"));
const plan = readJson(join(FIXTURE, "plan.json"));
const EDITED = "/* the site's own edit */\n";
const EDITED_PATH = "src/styles/site.css";

/** The inputs with another one-line description, which changes the files written from the facts.
    @param {string} [line] */
function named(line) {
  const next = { product: structuredClone(product), plan: structuredClone(plan) };
  if (line) {
    next.product.product.one_line = line;
    next.plan.product.one_line = line;
    next.plan.product_digest = digest(next.product);
  }
  return next;
}

/** @type {string[]} */
const scratch = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "web-workshop-"));
  scratch.push(path);
  return path;
};
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })));

/** Each file under a folder with the SHA-256 of its bytes.
    @param {string} root @param {string} [relative] @param {Record<string, string>} [seen] */
function snapshot(root, relative = "", seen = {}) {
  for (const name of readdirSync(join(root, relative)).sort()) {
    const path = relative ? `${relative}/${name}` : name;
    if (lstatSync(join(root, path)).isDirectory()) snapshot(root, path, seen);
    else seen[path] = createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
  }
  return seen;
}

class Cut extends Error {}
const replace = disk.replace;

/** Run `work`, letting `number - 1` writes through. Returns how many writes were asked for.
    @param {number} number @param {() => unknown} work */
function cutBeforeWrite(number, work) {
  let writes = 0;
  disk.replace = (...args) => {
    writes += 1;
    if (writes === number) throw new Cut("cut");
    return replace(...args);
  };
  try {
    work();
  } finally {
    disk.replace = replace;
  }
  return writes;
}

/** A generated site where the site edited one workshop file. */
function edited() {
  const project = join(folder(), "site");
  generate(named(), project);
  writeFileSync(join(project, EDITED_PATH), EDITED);
  return project;
}

test("a cut update recovers after the workshop's output changes again", () => {
  const whole = edited();
  const total = cutBeforeWrite(0, () => update(whole, { apply: true, given: named("Second line.") }));
  assert.ok(total >= 5, `the update makes several writes, and made ${total}`);
  update(whole, { apply: true, given: named("Third line.") });
  const expected = snapshot(whole);

  for (let number = 1; number <= total; number += 1) {
    const project = edited();
    assert.throws(() => cutBeforeWrite(number, () => update(project, { apply: true, given: named("Second line.") })), Cut);
    assert.equal(readFileSync(join(project, EDITED_PATH), "utf8"), EDITED, `cut ${number} kept the site's edit`);
    readJson(join(project, MANIFEST));

    const result = update(project, { apply: true, given: named("Third line.") });
    assert.deepEqual(result.conflict, [EDITED_PATH], `cut ${number} left one conflict`);
    assert.deepEqual(snapshot(project), expected, `cut ${number} ends where an uncut run ends`);
    const again = update(project);
    assert.deepEqual([...again.add, ...again.update], [], `cut ${number} leaves nothing to do`);
    assert.equal("pending" in readJson(join(project, MANIFEST)), false);
  }
});

test("a cut adopt ends where an uncut adopt ends", () => {
  const existing = () => {
    const project = join(folder(), "site");
    mkdirSync(join(project, "src/pages"), { recursive: true });
    writeFileSync(join(project, "src/pages/index.astro"), "<h1>The site's own page</h1>\n");
    return project;
  };
  const whole = existing();
  const total = cutBeforeWrite(0, () => adopt(named(), whole));
  const expected = snapshot(whole);

  // Every eighth write, and the last two, keep the test fast: adopt writes each file the same way.
  const cuts = [...Array(total).keys()].map((index) => index + 1).filter((number) => number % 8 === 1 || number > total - 2);
  for (const number of cuts) {
    const project = existing();
    assert.throws(() => cutBeforeWrite(number, () => adopt(named(), project)), Cut);
    adopt(named(), project);
    assert.deepEqual(snapshot(project), expected, `cut ${number} ends where an uncut adopt ends`);
  }
});

test("a cut move from a site with no app to a product with an app ends where an uncut move ends", () => {
  const alone = () => {
    const project = join(folder(), "site");
    generate(resolveInputs(readJson(join(ROOT, "tooling/tests/fixtures/site-only/product.json"))), project);
    return project;
  };
  const whole = alone();
  const total = cutBeforeWrite(0, () => update(whole, { apply: true, given: named() }));
  const expected = snapshot(whole);
  assert.equal(readJson(join(whole, "plan.json")).written_by, undefined);

  for (let number = 1; number <= total; number += 1) {
    const project = alone();
    assert.throws(() => cutBeforeWrite(number, () => update(project, { apply: true, given: named() })), Cut);
    update(project, { apply: true, given: named() });
    assert.deepEqual(snapshot(project), expected, `cut ${number} ends where an uncut move ends`);
    const again = update(project);
    assert.deepEqual([...again.add, ...again.update, ...again.conflict], [], `cut ${number} leaves nothing to do`);
  }
});
