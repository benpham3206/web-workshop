// An edit the site makes while update or adopt runs is the site's, and the run leaves it alone.
// The plan looks at each file once, and the write comes later. Each test makes the edit in that gap,
// just before the write of the file it is for, and then checks the file, the report, and the manifest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { digest } from "../../scripts/facts.mjs";
import { readJson, ROOT } from "../lib/inputs.mjs";
import { adopt, disk, generate, MANIFEST, update } from "../lib/manifest.mjs";

const FIXTURE = join(ROOT, "tooling/tests/fixtures/every-field");
const product = readJson(join(FIXTURE, "product.json"));
const plan = readJson(join(FIXTURE, "plan.json"));
const SITE_EDIT = "/* made while the update ran */\n";
const sha = (/** @type {string | Buffer} */ data) => createHash("sha256").update(data).digest("hex");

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
// The real path, because update and adopt write through it and the tests compare paths.
const folder = () => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "web-workshop-")));
  scratch.push(path);
  return path;
};
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })));

const replace = disk.replace;

/** Run `work`, and just before the write of `target` make the site's edit there.
    @template T
    @param {string} target the absolute path of the file about to be written
    @param {() => T} work
    @returns {T} */
function editJustBefore(target, work) {
  disk.replace = (destination, ...rest) => {
    if (destination === target) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, SITE_EDIT);
    }
    return replace(destination, ...rest);
  };
  try {
    return work();
  } finally {
    disk.replace = replace;
  }
}

/** A generated site, and the last workshop file a second line would change. */
function site() {
  const project = join(folder(), "site");
  generate(named(), project);
  const [path] = update(project, { given: named("Second line.") }).update.filter((file) => !["product.json", "plan.json"].includes(file)).slice(-1);
  return { project, path: /** @type {string} */ (path) };
}

test("update leaves a file the site edited after the plan, reports it, and records what it wrote", () => {
  const { project, path } = site();
  const before = readJson(join(project, MANIFEST)).files[path];
  const result = editJustBefore(join(project, path), () => update(project, { apply: true, given: named("Second line.") }));

  assert.equal(readFileSync(join(project, path), "utf8"), SITE_EDIT, "the site's edit is still there");
  assert.ok(result.conflict.includes(path), "the file is reported as a conflict");
  assert.ok(!result.update.includes(path), "the file is not reported as written");
  assert.equal(readJson(join(project, MANIFEST)).files[path], before, "the manifest still holds the hash of the last file the workshop wrote");
  const next = update(project, { given: named("Second line.") });
  assert.ok(next.conflict.includes(path), "the next update reports the edit as a conflict too");
  assert.ok(result.update.length > 0 && !result.update.includes(path), "the other files were still written");
});

test("update leaves a file that appeared after the plan saw it absent", () => {
  const { project, path } = site();
  unlinkSync(join(project, path));
  const result = editJustBefore(join(project, path), () => update(project, { apply: true }));

  assert.equal(readFileSync(join(project, path), "utf8"), SITE_EDIT, "the file the site wrote is still there");
  assert.ok(result.conflict.includes(path), "the file is reported as a conflict");
  assert.ok(!result.add.includes(path), "the file is not reported as added");
  assert.notEqual(readJson(join(project, MANIFEST)).files[path], sha(SITE_EDIT), "the manifest does not call the site's file the workshop's");
});

test("update reports the conflict from the file the site has now, with a diff", () => {
  const { project, path } = site();
  const result = editJustBefore(join(project, path), () => update(project, { apply: true, given: named("Second line.") }));
  const diff = result.diffs.find((entry) => entry.path === path);
  assert.equal(diff?.site, SITE_EDIT);
});

test("adopt leaves a file that appeared after it saw the path absent, and does not record it as the workshop's", () => {
  const project = join(folder(), "site");
  mkdirSync(project, { recursive: true });
  const target = join(project, "src/styles/site.css");
  const result = editJustBefore(target, () => adopt(named(), project));

  assert.equal(readFileSync(target, "utf8"), SITE_EDIT, "the site's file is still there");
  assert.ok(result.differs.includes("src/styles/site.css"), "adopt reports it as a file that differs");
  assert.ok(!result.written.includes("src/styles/site.css"));
  assert.equal(readJson(join(project, MANIFEST)).files["src/styles/site.css"], undefined, "the manifest does not record it");
});

test("when the site edits one input after the plan, update writes neither, because the two are one change", () => {
  const project = join(folder(), "site");
  generate(named(), project);
  const edited = join(project, "plan.json");
  // The first write of a run is the manifest's note of what it is about to write. The site edits plan.json then.
  let first = true;
  disk.replace = (...args) => {
    if (first) {
      first = false;
      writeFileSync(edited, SITE_EDIT);
    }
    return replace(...args);
  };
  /** @type {ReturnType<typeof update>} */
  let result;
  try {
    result = update(project, { apply: true, given: named("Second line.") });
  } finally {
    disk.replace = replace;
  }
  assert.equal(readFileSync(edited, "utf8"), SITE_EDIT, "the site's edit is still there");
  assert.deepEqual(result.conflict.filter((path) => path.endsWith(".json")).sort(), ["plan.json", "product.json"], "both inputs are reported");
  assert.equal(readJson(join(project, "product.json")).product.one_line, product.product.one_line, "product.json was not written alone");
});
