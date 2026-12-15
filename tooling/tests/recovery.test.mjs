// A run of update or adopt that is cut short can be run again and ends where an uncut run ends.
// Each test stops the real code before every write it makes. app-workshop's
// core/specs/FactoryUpdate.tla proves the same rule on a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

test("a cut update recovers after the workshop's output changes again", () => {
  const whole = edited();
  const total = cutBeforeWrite(0, () => update(whole, { apply: true, given: named("Second line.") }));
  assert.ok(total >= 5, `the update makes several writes, and made ${total}`);
  update(whole, { apply: true, given: named("Third line.") });
  const expected = snapshot(whole);

  for (let number = 1; number <= total; number += 1) {
    const project = edited();
    assert.throws(() => cutBeforeWrite(number, () => update(project, { apply: true, given: named("Second line.") })), /cut short/);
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
    assert.throws(() => cutBeforeWrite(number, () => adopt(named(), project)), /cut short/);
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
    assert.throws(() => cutBeforeWrite(number, () => update(project, { apply: true, given: named() })), /cut short/);
    update(project, { apply: true, given: named() });
    assert.deepEqual(snapshot(project), expected, `cut ${number} ends where an uncut move ends`);
    const again = update(project);
    assert.deepEqual([...again.add, ...again.update, ...again.conflict], [], `cut ${number} leaves nothing to do`);
  }
});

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

test("two runs stopped one after the other, whatever each was for, leave a site the next update mends", () => {
  const second = { apply: true, given: named("Second line.") };
  const whole = edited();
  const total = cutBeforeWrite(0, () => update(whole, second));
  for (const given of [named("Third line."), named("Second line."), null]) {
    for (let one = 1; one <= total; one += 1) {
      for (let two = 1; two <= total; two += 1) {
        const project = edited();
        assert.throws(() => cutBeforeWrite(one, () => update(project, second)), /cut short/);
        try {
          cutBeforeWrite(two, () => update(project, { apply: true, given }));
        } catch (error) {
          assert.match(String(error), /cut short/);
        }
        update(project, { apply: true });
        assert.equal(new Set(lines(project)).size, 1, `stopped at ${one}, then at ${two} of ${given?.product.product.one_line ?? "a plain update"}: ${lines(project)}`);
      }
    }
  }
});

test("a stopped run that had no input to write changes none, and keeps how the site wrote them", () => {
  const project = edited();
  const own = join(project, "product.json");
  const mine = JSON.stringify(readJson(own), null, 7);
  writeFileSync(own, mine);
  rmSync(join(project, "scripts/links.mjs"));
  assert.throws(() => cutBeforeWrite(2, () => update(project, { apply: true })), /cut short/);
  assert.equal(update(project, { apply: true }).resumed, false);
  assert.equal(readFileSync(own, "utf8"), mine);
});

test("the note a stopped run leaves is as private as a file can be, because it holds the inputs' text", { skip: process.platform === "win32" }, () => {
  const project = edited();
  const manifest = join(project, MANIFEST);
  assert.throws(() => cutBeforeWrite(3, () => update(project, { apply: true, given: named("Second line.") })), /cut short/);
  assert.match(readFileSync(manifest, "utf8"), /Second line\./);
  assert.equal(statSync(manifest).mode & 0o077, 0);
  update(project, { apply: true });
  assert.doesNotMatch(readFileSync(manifest, "utf8"), /Second line\./);
  assert.equal(statSync(manifest).mode & 0o777, 0o644);
});

test("a note this version does not write is left alone, and the update asks for the pair or takes one", () => {
  const second = named("Second line.");
  /** @type {((whole: object) => unknown)[]} */
  const notes = [() => ({ held: {}, text: {} }), () => ({ "product.json": { held: "a" } }), () => "cut", () => null, (whole) => ({ ...whole, version: 2 })];
  for (const other of notes) {
    const project = edited();
    assert.throws(() => cutBeforeWrite(3, () => update(project, { apply: true, given: second })), /cut short/);
    const manifest = join(project, MANIFEST);
    const note = other(readJson(manifest).pending_inputs);
    writeFileSync(manifest, JSON.stringify({ ...readJson(manifest), pending_inputs: note }));
    assert.throws(() => update(project, { apply: true }), /was resolved from a different product\.json/, JSON.stringify(note));
    update(project, { apply: true, given: second });
    assert.deepEqual(new Set(lines(project)), new Set(["Second line."]), JSON.stringify(note));
  }
});

test("an input the site edits after a run stopped is not written over from what that run was given", () => {
  for (const [input, typed] of /** @type {const} */ ([["product.json", named("Typed since.").product], ["plan.json", named("Typed since.").plan]])) {
    const project = edited();
    assert.throws(() => cutBeforeWrite(3, () => update(project, { apply: true, given: named("Second line.") })));
    const own = join(project, input);
    writeFileSync(own, JSON.stringify(typed));
    for (const apply of [false, true]) assert.throws(() => update(project, { apply }), /was resolved from a different product\.json/, input);
    assert.equal(readFileSync(own, "utf8"), JSON.stringify(typed));
  }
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

test("plan.json turned into a folder while update writes product.json stops it, and product.json is put back", () => {
  const project = edited();
  const plan = join(project, "plan.json");
  const before = snapshot(project);
  disk.replace = (destination, ...rest) => {
    const wrote = replace(destination, ...rest);
    if (destination.endsWith("product.json") && lstatSync(plan).isFile()) {
      rmSync(plan);
      mkdirSync(plan);
    }
    return wrote;
  };
  try {
    assert.throws(() => update(project, { apply: true, given: named("Second line.") }), /plan\.json changed while update ran, so it wrote nothing/);
  } finally {
    disk.replace = replace;
  }
  delete before["plan.json"];
  assert.deepEqual(snapshot(project), before);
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
