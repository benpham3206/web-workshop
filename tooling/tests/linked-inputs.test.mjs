// product.json and plan.json are one change: a plan is resolved from its product.json, and the site's own
// check fails when they disagree. An update that can write only one of them leaves such a site, so it
// writes neither, says which one is a link, and exits with an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, digest } from "../../scripts/facts.mjs";
import { readJson, ROOT, SiteError } from "../lib/inputs.mjs";
import { generate, update } from "../lib/manifest.mjs";

const FIXTURE = join(ROOT, "tooling/tests/fixtures/every-field");
const product = readJson(join(FIXTURE, "product.json"));
const plan = readJson(join(FIXTURE, "plan.json"));

/** The inputs with another one-line description, which changes both files.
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

/** Each path under a folder: its bytes' hash, or the text of the link. Links are never followed.
    @param {string} root @param {string} [relative] @param {Record<string, string>} [seen] */
function snapshot(root, relative = "", seen = {}) {
  for (const name of readdirSync(join(root, relative)).sort()) {
    const path = relative ? `${relative}/${name}` : name;
    const stat = lstatSync(join(root, path));
    if (stat.isSymbolicLink()) seen[path] = `link:${readlinkSync(join(root, path))}`;
    else if (stat.isDirectory()) snapshot(root, path, seen);
    else seen[path] = createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
  }
  return seen;
}

/** A generated site where one input is a link to a file elsewhere with the same bytes.
    @param {"product.json" | "plan.json"} input */
function linked(input) {
  const project = join(folder(), "site");
  generate(named(), project);
  const elsewhere = join(folder(), input);
  renameSync(join(project, input), elsewhere);
  symlinkSync(elsewhere, join(project, input));
  return { project, elsewhere };
}

for (const input of /** @type {const} */ (["product.json", "plan.json"])) {
  test(`update writes neither input, and names ${input}, when ${input} is a link`, () => {
    const { project, elsewhere } = linked(input);
    const before = snapshot(project);
    const outside = readFileSync(elsewhere, "utf8");
    for (const apply of [false, true]) {
      assert.throws(
        () => update(project, { apply, given: named("Second line.") }),
        (error) => error instanceof SiteError && error.message.includes(input) && error.message.includes("link") && error.message.includes(elsewhere) && error.message.includes("wrote nothing"),
      );
      assert.deepEqual(snapshot(project), before, `a run with apply ${apply} changed the site`);
      assert.equal(readFileSync(elsewhere, "utf8"), outside, "the file the link points at changed");
    }
    assert.deepEqual(check(project), [], "the site still passes its own fact check");
  });
}

test("update exits with an error and writes nothing when an input is a link, from the command line", () => {
  const { project } = linked("plan.json");
  const before = snapshot(project);
  const given = folder();
  writeFileSync(join(given, "product.json"), JSON.stringify(named("Second line.").product));
  mkdirSync(join(given, "resources"));
  writeFileSync(join(given, "resources/plan.json"), JSON.stringify(named("Second line.").plan));
  const run = spawnSync(process.execPath, ["tooling/site.mjs", "update", "--project", project, "--product", join(given, "product.json"), "--apply"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /plan\.json is a link/);
  assert.deepEqual(snapshot(project), before);
});

test("a linked input that already holds what update would write is reported and is no reason to stop", () => {
  const { project } = linked("product.json");
  const result = update(project, { apply: true, given: named() });
  assert.deepEqual([result.add, result.update, result.conflict], [[], [], ["product.json"]]);
});
