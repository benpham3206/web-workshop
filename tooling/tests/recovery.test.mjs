// A run of update or adopt that is cut short can be run again and ends where an uncut run ends.
// Each test stops the real code before every write it makes. app-workshop's
// core/specs/FactoryUpdate.tla proves the same rule on a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { digest } from "../../scripts/facts.mjs";
import { readJson, ROOT } from "../lib/inputs.mjs";
import { disk, generate, MANIFEST, update } from "../lib/manifest.mjs";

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

const replace = disk.replace;

/** Run `work`, letting `number - 1` writes through and failing every one after, the writes that put things back too, so
    the site is left as a killed process or a full disk leaves it. Returns how many writes were asked for.
    @param {number} number @param {() => unknown} work */
function cutBeforeWrite(number, work) {
  let writes = 0;
  disk.replace = (...args) => {
    writes += 1;
    if (number && writes >= number) throw new Error("cut short");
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

/** The line each input and the pages hold, so a site that disagrees with itself shows. @param {string} project */
const lines = (project) => ["product.json", "plan.json", "src/data/facts.json"].map((path) => {
  const held = readJson(join(project, path));
  return (held.product.product ?? held.product).one_line ?? held.one_line;
});

test("a plain update finishes one that stopped between product.json and plan.json", () => {
  const second = named("Second line.");
  const whole = edited();
  const old = snapshot(whole);
  const total = cutBeforeWrite(0, () => update(whole, { apply: true, given: second }));
  const done = snapshot(whole);

  const ends = new Set();
  for (let from = 1; from <= total; from += 1) {
    const project = edited();
    assert.throws(() => cutBeforeWrite(from, () => update(project, { apply: true, given: second })), /cut short/);
    const torn = new Set(lines(project).slice(0, 2)).size > 1;
    assert.equal(update(project).resumed, torn, `stopped at ${from}, a look says whether it would finish the last run`);
    assert.equal(update(project, { apply: true }).resumed, torn);
    const after = snapshot(project);
    const end = JSON.stringify(after) === JSON.stringify(done) ? "new" : "old";
    if (end === "old") assert.deepEqual({ ...after, [MANIFEST]: "" }, { ...old, [MANIFEST]: "" }, `stopped at ${from}, the site is whole`);
    if (torn) assert.equal(end, "new");
    assert.equal("pending_inputs" in readJson(join(project, MANIFEST)), false);
    ends.add(`${torn ? "torn" : "whole"} ${end}`);
  }
  assert.ok(ends.has("torn new") && ends.has("whole old") && ends.has("whole new"), [...ends].join(", "));
});

test("an update that cannot write plan.json puts product.json back as it was, and says why", () => {
  const project = edited();
  const own = join(project, "product.json");
  chmodSync(own, 0o600);
  const mode = statSync(own).mode;
  const before = snapshot(project);
  disk.replace = (destination, ...rest) => {
    if (destination.endsWith("plan.json")) throw new Error("no space left on device");
    return replace(destination, ...rest);
  };
  try {
    assert.throws(() => update(project, { apply: true, given: named("Second line.") }), /could not write product\.json and plan\.json, so it wrote nothing: no space left on device\./);
  } finally {
    disk.replace = replace;
  }
  assert.deepEqual(snapshot(project), before);
  assert.equal(statSync(own).mode, mode, "and as private as it was");
  update(project, { apply: true, given: named("Second line.") });
  assert.equal(statSync(own).mode, mode, "an input that is written keeps the mode the site gave it");
});

test("the command finishes an update whose process was killed between the two inputs, and says so", () => {
  const project = edited();
  const given = folder();
  const next = named("Second line.");
  writeFileSync(join(given, "product.json"), JSON.stringify(next.product));
  writeFileSync(join(given, "plan.json"), JSON.stringify(next.plan));
  const killer = join(given, "kill.mjs");
  writeFileSync(killer, `import { disk } from ${JSON.stringify(join(ROOT, "tooling/lib/manifest.mjs"))};
const replace = disk.replace;
disk.replace = (to, ...rest) => { if (to.endsWith("plan.json")) process.kill(process.pid, "SIGKILL"); return replace(to, ...rest); };
`);
  const run = (/** @type {string[]} */ node, /** @type {string[]} */ ...args) =>
    spawnSync(process.execPath, [...node, join(ROOT, "tooling/site.mjs"), "update", "--project", project, ...args, "--apply"], { encoding: "utf8", timeout: 60_000 });
  const killed = run(["--import", killer], "--product", join(given, "product.json"), "--plan", join(given, "plan.json"));
  assert.notEqual(killed.status, 0);
  assert.deepEqual(lines(project).slice(0, 2), ["Second line.", product.product.one_line], "the kill came between the two");
  const ran = run([]);
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /^The last update stopped between product\.json and plan\.json\. This one finishes it/m);
  assert.deepEqual(lines(project), ["Second line.", "Second line.", "Second line."]);
});
