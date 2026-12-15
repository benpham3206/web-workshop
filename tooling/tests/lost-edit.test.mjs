// An edit the site makes while update or adopt runs is the site's, and the run leaves it alone.
// The plan looks at each file once, and the write comes later. Each test makes the edit in that gap,
// just before the write of the file it is for, and then checks the file, the report, and the manifest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { digest } from "../../scripts/facts.mjs";
import { loadInputs, readJson, ROOT } from "../lib/inputs.mjs";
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

/** Run `work`, and make the site's edit to `path` at the first write of the run, which is the manifest's note.
    @param {string} path @param {string} text @param {() => void} work */
function editAtTheFirstWrite(path, text, work) {
  let first = true;
  disk.replace = (...args) => {
    if (first) {
      first = false;
      writeFileSync(path, text);
    }
    return replace(...args);
  };
  try {
    work();
  } finally {
    disk.replace = replace;
  }
}

/** Every file of a site with its text, without the packages. @param {string} project */
const held = (project) => Object.fromEntries(readdirSync(project, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name)).sort().map((path) => [path, readFileSync(path, "utf8")]));

/** The files that differ between two readings of a site. @param {Record<string, string>} before @param {Record<string, string>} after */
const changed = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => before[path] !== after[path]);

for (const input of ["product.json", "plan.json"]) {
  test(`when the site edits ${input} while update runs, update writes nothing, because every page follows from it`, () => {
    const project = join(folder(), "site");
    generate(named(), project);
    const before = held(project);
    const edited = join(project, input);
    editAtTheFirstWrite(edited, SITE_EDIT, () => {
      assert.throws(() => update(project, { apply: true, given: named("Second line.") }), new RegExp(`${input} changed while update ran, so it wrote nothing`));
    });
    assert.deepEqual(changed(before, held(project)), [edited], "the edit is the only change, and the manifest is as it was");
    assert.equal(readFileSync(edited, "utf8"), SITE_EDIT);
  });
}

/** Run `work` with the site's edit to `path` made inside the write of `target`, after that write was asked for and before
    it looks at the disk for the last time. @param {string} target @param {string} path @param {string} text @param {() => void} work */
function editInsideTheWrite(target, path, text, work) {
  disk.replace = (destination, data, mode, unchanged) => replace(destination, data, mode, destination === target ? () => {
    writeFileSync(path, text);
    return unchanged?.() ?? true;
  } : unchanged);
  try {
    work();
  } finally {
    disk.replace = replace;
  }
}

for (const target of ["product.json", "plan.json"]) {
  for (const input of ["product.json", "plan.json"]) {
    test(`when the site edits ${input} just as update writes ${target}, both are as the site left them and nothing else changed`, () => {
      const project = join(folder(), "site");
      generate(named(), project);
      const before = held(project);
      editInsideTheWrite(join(project, target), join(project, input), SITE_EDIT, () => {
        assert.throws(() => update(project, { apply: true, given: named("Second line.") }), new RegExp(`${input} changed while update ran, so it wrote nothing`));
      });
      assert.deepEqual(changed(before, held(project)), [join(project, input)]);
      assert.equal(readFileSync(join(project, input), "utf8"), SITE_EDIT);
      update(project, { apply: true, given: named("Second line.") });
      assert.equal(readJson(join(project, "src/data/facts.json")).product.one_line, "Second line.", "the next run writes all of it");
    });
  }
}

test("an input edited while update runs stops it when neither input has to be written", () => {
  const { project, path } = site();
  unlinkSync(join(project, path));
  const before = held(project);
  const own = join(project, "product.json");
  editAtTheFirstWrite(own, SITE_EDIT, () => {
    assert.throws(() => update(project, { apply: true }), /product\.json changed while update ran, so it wrote nothing/);
  });
  assert.deepEqual(changed(before, held(project)), [own]);
});

test("an input edited after the pages were on their way is reported by update and by adopt", () => {
  const { project, path } = site();
  const own = join(project, "product.json");
  /** @type {string[]} */
  let late = [];
  editInsideTheWrite(join(project, path), own, SITE_EDIT, () => { ({ late } = update(project, { apply: true, given: named("Second line.") })); });
  assert.deepEqual(late, ["product.json"]);
  assert.equal(readFileSync(own, "utf8"), SITE_EDIT);

  const taken = join(folder(), "site");
  mkdirSync(taken);
  editInsideTheWrite(join(taken, path), join(taken, "product.json"), SITE_EDIT, () => { ({ late } = adopt(named(), taken)); });
  assert.deepEqual(late, ["product.json"]);
  assert.deepEqual(update(project, { given: named("Third line.") }).late, [], "a run that only looks has nothing to report");
});

test("adopt writes nothing when product.json or plan.json appears while it writes the other", () => {
  for (const [target, input] of [["product.json", "product.json"], ["product.json", "plan.json"], ["plan.json", "product.json"]]) {
    const project = join(folder(), "site");
    mkdirSync(project);
    editInsideTheWrite(join(project, target), join(project, input), SITE_EDIT, () => {
      assert.throws(() => adopt(named(), project), new RegExp(`${input} changed while adopt ran, so it wrote nothing`));
    });
    assert.deepEqual(Object.values(held(project)), [SITE_EDIT], `${input} during the write of ${target}`);
  }
});

test("a product.json behind a link that is edited while update runs is seen too", () => {
  const project = join(folder(), "site");
  generate(named(), project);
  const real = join(folder(), "product.json");
  const own = join(project, "product.json");
  writeFileSync(real, readFileSync(own));
  unlinkSync(own);
  symlinkSync(real, own);
  /** @type {string[]} */
  let late = [];
  editAtTheFirstWrite(real, SITE_EDIT, () => { ({ late } = update(project, { apply: true, given: named() })); });
  assert.deepEqual(late, ["product.json"]);
});

test("the command fails and names the input when one was edited while the pages were written", () => {
  const { project, path } = site();
  const loader = join(folder(), "edit.mjs");
  writeFileSync(loader, `import { disk } from ${JSON.stringify(join(ROOT, "tooling/lib/manifest.mjs"))};
import { writeFileSync } from "node:fs";
const replace = disk.replace;
disk.replace = (to, ...rest) => { if (to === ${JSON.stringify(join(project, path))}) writeFileSync(${JSON.stringify(join(project, "product.json"))}, "edited"); return replace(to, ...rest); };
`);
  const pair = folder();
  const next = named("Second line.");
  writeFileSync(join(pair, "product.json"), JSON.stringify(next.product));
  writeFileSync(join(pair, "plan.json"), JSON.stringify(next.plan));
  const ran = spawnSync(process.execPath, ["--import", loader, join(ROOT, "tooling/site.mjs"), "update", "--project", project, "--product", join(pair, "product.json"), "--plan", join(pair, "plan.json"), "--apply"], { encoding: "utf8" });
  assert.equal(ran.status, 1, ran.stdout + ran.stderr);
  assert.match(ran.stderr, /^Error: product\.json changed while update ran\. The other files follow from the version before that edit\. Run update/m);
});

test("a site with no app that edits its own product.json while update runs gets no plan from the older one", () => {
  const project = join(folder(), "site");
  const alone = readJson(join(ROOT, "tooling/tests/fixtures/site-only/product.json"));
  generate(loadInputs(join(ROOT, "tooling/tests/fixtures/site-only/product.json")), project);
  const own = join(project, "product.json");
  const line = (/** @type {string} */ one_line) => `${JSON.stringify({ ...alone, product: { ...alone.product, one_line } }, null, 2)}\n`;
  writeFileSync(own, line("The line update read."));
  const before = held(project);
  editAtTheFirstWrite(own, line("The line typed meanwhile."), () => {
    assert.throws(() => update(project, { apply: true }), /product\.json changed while update ran, so it wrote nothing/);
  });
  assert.deepEqual(changed(before, held(project)), [own]);
  assert.equal(readFileSync(own, "utf8"), line("The line typed meanwhile."));
  update(project, { apply: true });
  assert.equal(readJson(join(project, "src/data/facts.json")).product.one_line, "The line typed meanwhile.", "the next run carries it");
});
