// The factory's contract: inputs are checked data, every file has one owner, generation is
// repeatable and never overwrites, and update and adopt never change a file the site owns.
// The tests also run make verify outside Git and exercise Dew on a generated site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync,
  unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, digest, EXAMPLE, FACT_FILES } from "../../scripts/facts.mjs";
import { checkInputs, readJson, ROOT, SCHEMAS, SiteError } from "../lib/inputs.mjs";
import { adopt, generate, MANIFEST, update } from "../lib/manifest.mjs";
import { build, OWNERS, ownerOf } from "../lib/render.mjs";
import { problems, unsupported } from "../lib/schema.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */
/** @import { Facts } from "../../src/lib/facts.ts" */
/** @import { SiteFile } from "../lib/render.mjs" */

const FIXTURE = join(ROOT, "tooling/tests/fixtures/every-field");
/** @type {Product & { tokens: Facts["tokens"] }} */
const product = readJson(join(FIXTURE, "product.json"));
/** @type {Plan} */
const plan = readJson(join(FIXTURE, "plan.json"));
const inputs = () => ({ product: structuredClone(product), plan: structuredClone(plan) });
const sha = (/** @type {string | Buffer} */ data) => createHash("sha256").update(data).digest("hex");
// A test that builds a whole site takes minutes. `make verify` leaves it out, and `make verify ALL=1` runs it.
const slow = (/** @type {import("node:test").TestOptions} */ options) => (process.env.ALL === "1" ? options : { ...options, skip: "ALL=1 runs it: it builds a whole site" });

/** A changed spec with the plan app-workshop would resolve for it, for fields the plan copies through.
    @param {(spec: Product & { tokens: Facts["tokens"] }) => unknown} change edits the spec in place */
function variant(change) {
  const next = inputs();
  change(next.product);
  next.plan.product_digest = digest(next.product);
  next.plan.product.one_line = next.product.product.one_line ?? "";
  next.plan.tokens = next.product.tokens ?? null;
  next.plan.site = { world: next.product.site?.world ?? false, home: next.product.site?.home ?? "page" };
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

function site(given = inputs()) {
  const output = join(folder(), "site");
  generate(given, output);
  return output;
}

/** Every path under a folder: its kind, and its bytes or link text. Links are never followed.
    @param {string} root @param {string} [relative] @param {Record<string, string>} [seen] */
function snapshot(root, relative = "", seen = {}) {
  for (const name of readdirSync(join(root, relative)).sort()) {
    const path = relative ? `${relative}/${name}` : name;
    const stat = lstatSync(join(root, path));
    if (stat.isSymbolicLink()) seen[path] = `link:${readlinkSync(join(root, path))}`;
    else if (stat.isDirectory()) snapshot(root, path, seen);
    else seen[path] = sha(readFileSync(join(root, path)));
  }
  return seen;
}

const manifestOf = (/** @type {string} */ root) => readJson(join(root, MANIFEST));
const refuses = (/** @type {() => unknown} */ action, /** @type {string} */ expected) =>
  assert.throws(action, (error) => error instanceof SiteError && error.message.includes(expected));

test("the vendored schemas are the locked copies and use only checked keywords", (t) => {
  const lock = readJson(join(ROOT, "vendor/app-workshop/LOCK.json"));
  for (const [path, entry] of Object.entries(lock.files)) {
    assert.equal(sha(readFileSync(join(ROOT, path))), entry.sha256, `${path} was edited, or the lock is old`);
  }
  for (const path of Object.values(SCHEMAS)) assert.deepEqual([...unsupported(readJson(join(ROOT, path)))], [], path);
  assert.equal(plan.template_version, lock.template_version, "the fixture plan and the lock name different app-workshop versions");
  const source = process.env.APP_WORKSHOP;
  if (!source) return t.diagnostic("APP_WORKSHOP is not set: the copies were not compared with app-workshop itself.");
  for (const [path, entry] of Object.entries(lock.files)) {
    assert.equal(sha(readFileSync(join(source, entry.from))), entry.sha256, `${path} is behind ${entry.from} in app-workshop`);
  }
  assert.equal(readFileSync(join(source, "TEMPLATE_VERSION"), "utf8").trim(), lock.template_version);
});

test("inputs are held to the schemas, and a plan must come from its spec", () => {
  checkInputs(product, plan);
  refuses(() => checkInputs({ ...product, extra: 1 }, plan), "product.json: the file has an unknown key: extra");
  refuses(() => checkInputs({ ...product, schema_version: 1 }, plan), "schema_version must be 2");
  refuses(() => checkInputs({ ...product, product: { ...product.product, slug: "Bad Slug" } }, plan), "product.slug does not match");
  refuses(() => checkInputs({ ...product, product: { ...product.product, slug: "trailing\n" } }, plan), "product.slug does not match");
  refuses(() => checkInputs(product, { ...plan, privacy: { ...plan.privacy, collected: "none" } }), "plan.json: privacy.collected must be array");
  const withoutPrivacy = { ...plan };
  Reflect.deleteProperty(withoutPrivacy, "privacy");
  refuses(() => checkInputs(product, withoutPrivacy), "plan.json: the file is missing privacy");
  const renamed = { ...product, product: { ...product.product, name: "Another Name" } };
  refuses(() => checkInputs(renamed, plan), "plan.json was resolved from a different product.json");
  assert.deepEqual(problems("x", { type: ["object", "null"] }), ["the file must be object or null"]);
});

// The repository is public. A path under somebody's home folder or a temporary folder tells a reader who wrote the file
// and leads nowhere on any other machine. A link is skipped, because it is no file's text.
test("no tracked file names a folder on the machine it was written on", (t) => {
  const own = /(?:\/Users|\/home|[A-Z]:\\Users)[/\\][a-z][\w.-]*[/\\]|\/private\/(?:tmp|var)\//i;
  const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" });
  if (listed.status !== 0) return t.skip("this copy is not a Git checkout, so there is no list of tracked files");
  const found = listed.stdout.split("\0").filter((path) => path && !path.startsWith("vendor/") && lstatSync(join(ROOT, path), { throwIfNoEntry: false })?.isFile())
    .flatMap((path) => readFileSync(join(ROOT, path), "utf8").split("\n").flatMap((line, at) => (own.test(line) ? [`${path}:${at + 1}: ${own.exec(line)?.[0]}`] : [])));
  assert.deepEqual(found, []);
});

test("every tracked file has exactly one owner", (t) => {
  let tracked;
  try {
    tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  } catch {
    return t.skip("not a git checkout");
  }
  const orphans = tracked.filter((path) => existsSync(join(ROOT, path)) && ownerOf(path) === null);
  assert.deepEqual(orphans, [], "add each path to one list in tooling/site-files.json");
  for (const name of /** @type {const} */ (["workshop", "site", "facts", "internal"])) {
    for (const path of OWNERS[name].paths) assert.ok(existsSync(join(ROOT, path)), `${name} lists a path that is gone: ${path}`);
  }
  assert.deepEqual(OWNERS.facts.paths, FACT_FILES);
  for (const rule of Object.values(OWNERS.rendered.paths)) assert.ok(existsSync(join(ROOT, rule.template)), rule.template);
});

/** The text a build gives one path, which fails the test where the build has no such file. */
function rendered(/** @type {Map<string, SiteFile>} */ files, /** @type {string} */ path) {
  const file = files.get(path);
  assert.ok(file, `the build has no ${path}`);
  return file.data.toString("utf8");
}

test("the example at the root is what the templates render", () => {
  const example = build(null);
  for (const path of ["world.md", ...FACT_FILES]) {
    assert.equal(readFileSync(join(ROOT, path), "utf8"), rendered(example, path), `${path} drifted from its template`);
  }
  assert.deepEqual(check(ROOT), []);
  assert.equal(EXAMPLE.product.name, "Example");
  assert.ok(!example.has("product.json") && !example.has("legal/PRIVACY-POLICY.md"));
});

test("generate writes one site, with no workshop internals, and the same bytes twice", () => {
  const first = site();
  const second = site();
  assert.deepEqual(snapshot(first), snapshot(second));
  const paths = Object.keys(snapshot(first));
  for (const internal of ["tooling/", "templates/", "docs/", "vendor/app-workshop/", "TEMPLATE_VERSION"]) {
    assert.deepEqual(paths.filter((path) => path.startsWith(internal)), [], internal);
  }
  for (const path of ["product.json", "plan.json", "world.md", "AGENTS.md", "README.md", "Makefile", "scripts/facts.mjs",
    "src/pages/index.astro", "vendor/stageshow/NOTICE.md", "legal/PRIVACY-POLICY.md", "legal/SUPPORT-PAGE.md", "legal/TERMS-OF-USE.md", ...FACT_FILES]) {
    assert.ok(paths.includes(path), path);
  }
  assert.ok(!paths.some((path) => /\{\{[A-Z_]+\}\}/.test(readFileSync(join(first, path), "utf8")) && !path.startsWith("vendor/")), "an unfilled field remains");
  const manifest = manifestOf(first);
  assert.equal(manifest.template_version, readFileSync(join(ROOT, "TEMPLATE_VERSION"), "utf8").trim());
  assert.equal(manifest.product_digest, plan.product_digest);
  assert.ok(manifest.unmanaged.includes("world.md") && manifest.unmanaged.includes("src/pages/index.astro"));
  assert.ok(manifest.files["src/data/facts.json"] && manifest.files["Makefile"] && manifest.files["legal/PRIVACY-POLICY.md"]);
  assert.ok(!("product.json" in manifest.files) && !("world.md" in manifest.files));
  assert.deepEqual(check(first), []);
  assert.deepEqual(readJson(join(first, "product.json")), product);
  assert.ok(!readFileSync(join(first, "Makefile"), "utf8").includes("generate:"), "the site's Makefile has no factory target");
});

test("generate refuses a target that holds anything", () => {
  const output = join(folder(), "site");
  mkdirSync(output);
  writeFileSync(join(output, "keep.txt"), "untouched");
  refuses(() => generate(inputs(), output), "Choose a new or empty folder.");
  assert.deepEqual(readdirSync(output), ["keep.txt"]);
  const empty = join(folder(), "empty");
  mkdirSync(empty);
  generate(inputs(), empty);
  assert.ok(existsSync(join(empty, MANIFEST)));
});

/** The inputs with one more kind of data, which the app keeps on the device and never sends. */
function withDeviceOnlyData() {
  const next = inputs();
  const [first] = next.plan.privacy.collected;
  next.plan.privacy.collected.push({
    ...first, type: "other-user-content", label: "Reading history", purposes: [{ ...first.purposes[0], label: "App functionality" }],
    linked: false, tracking: false, device_only: true,
  });
  return next;
}

test("update replaces only files the site never edited, and deletes nothing", () => {
  const root = site();
  assert.deepEqual(update(root), { add: [], update: [], conflict: [], retired: [], diffs: [], facts_changed: false, late: [], resumed: false });

  const manifest = manifestOf(root);
  const stale = Buffer.from("what an older workshop wrote\n");
  writeFileSync(join(root, "scripts/budgets.mjs"), stale); // an old workshop file the site never edited
  manifest.files["scripts/budgets.mjs"] = sha(stale);
  writeFileSync(join(root, "old-workshop-file.mjs"), stale); // a file the workshop no longer makes
  manifest.files["old-workshop-file.mjs"] = sha(stale);
  writeFileSync(join(root, MANIFEST), JSON.stringify(manifest));
  writeFileSync(join(root, "src/layouts/Site.astro"), "the site's own layout\n"); // a workshop file the site edited
  writeFileSync(join(root, "legal/PRIVACY-POLICY.md"), "the finished policy\n"); // a draft the site finished
  writeFileSync(join(root, "world.md"), "the site's canon\n"); // site-owned
  writeFileSync(join(root, "src/pages/index.astro"), "the site's page\n"); // site-owned
  unlinkSync(join(root, "tests/canon.test.mjs")); // a workshop file that went missing
  unlinkSync(join(root, "src/pages/404.astro")); // a site-owned starter the site deleted on purpose

  const before = snapshot(root);
  const dry = update(root);
  assert.deepEqual(snapshot(root), before, "a dry run changes nothing");
  assert.deepEqual(dry.add, ["tests/canon.test.mjs"]);
  assert.deepEqual(dry.update, ["scripts/budgets.mjs"]);
  assert.deepEqual(dry.conflict.sort(), ["legal/PRIVACY-POLICY.md", "src/layouts/Site.astro"]);
  assert.deepEqual(dry.retired, ["old-workshop-file.mjs"]);
  assert.equal(dry.diffs.length, 2);
  assert.equal(dry.diffs.find((diff) => diff.path === "src/layouts/Site.astro")?.site, "the site's own layout\n");

  update(root, { apply: true });
  const after = snapshot(root);
  const changed = Object.keys({ ...before, ...after }).filter((path) => before[path] !== after[path]).sort();
  assert.deepEqual(changed, [MANIFEST, "scripts/budgets.mjs", "tests/canon.test.mjs"]);
  assert.equal(readFileSync(join(root, "scripts/budgets.mjs"), "utf8"), readFileSync(join(ROOT, "scripts/budgets.mjs"), "utf8"));
  assert.ok(existsSync(join(root, "old-workshop-file.mjs")), "a retired file is never deleted");
  assert.ok(!existsSync(join(root, "src/pages/404.astro")), "a deleted starter stays deleted");
  const again = update(root);
  assert.deepEqual([again.add, again.update], [[], []]);
  assert.deepEqual(again.conflict.sort(), ["legal/PRIVACY-POLICY.md", "src/layouts/Site.astro"]);
});

test("update stops, and writes nothing, when the site's inputs do not agree", () => {
  const root = site();
  writeFileSync(join(root, "product.json"), JSON.stringify({ ...product, identity: "dark-technical" }));
  const before = snapshot(root);
  refuses(() => update(root, { apply: true }), "plan.json was resolved from a different product.json");
  assert.deepEqual(snapshot(root), before);
  unlinkSync(join(root, "plan.json"));
  refuses(() => update(root, { apply: true }), "plan.json is missing from the site");
  const bare = folder();
  refuses(() => update(bare), `Cannot read ${MANIFEST}`);
});

test("update and adopt never write through a link", () => {
  const root = site();
  const outside = folder();
  writeFileSync(join(outside, "kept.mjs"), "outside the site\n");
  unlinkSync(join(root, "scripts/budgets.mjs"));
  symlinkSync(join(outside, "kept.mjs"), join(root, "scripts/budgets.mjs")); // a file that is a link
  const libraryFiles = Object.keys(snapshot(root, "src/lib"));
  rmSync(join(root, "src/lib"), { recursive: true });
  mkdirSync(join(outside, "lib"));
  symlinkSync(join(outside, "lib"), join(root, "src/lib")); // a folder that is a link
  // A link whose target still holds what the workshop last wrote: the hash matches, the path is still the site's.
  const manifest = manifestOf(root);
  writeFileSync(join(outside, "stale.mjs"), "what an older workshop wrote\n");
  manifest.files["tests/budgets.test.mjs"] = sha("what an older workshop wrote\n");
  writeFileSync(join(root, MANIFEST), JSON.stringify(manifest));
  unlinkSync(join(root, "tests/budgets.test.mjs"));
  symlinkSync(join(outside, "stale.mjs"), join(root, "tests/budgets.test.mjs"));
  // A link to nothing: writing it would create a file outside the site.
  unlinkSync(join(root, "tests/canon.test.mjs"));
  symlinkSync(join(outside, "not-there.mjs"), join(root, "tests/canon.test.mjs"));

  const plan = update(root, { apply: true });
  assert.deepEqual(plan.conflict.sort(), ["scripts/budgets.mjs", ...libraryFiles, "tests/budgets.test.mjs", "tests/canon.test.mjs"].sort());
  assert.deepEqual([plan.add, plan.update], [[], []]);
  assert.equal(readFileSync(join(outside, "kept.mjs"), "utf8"), "outside the site\n");
  assert.equal(readFileSync(join(outside, "stale.mjs"), "utf8"), "what an older workshop wrote\n");
  assert.deepEqual(readdirSync(outside).sort(), ["kept.mjs", "lib", "stale.mjs"]);
  assert.deepEqual(readdirSync(join(outside, "lib")), []);

  unlinkSync(join(root, MANIFEST));
  const before = snapshot(root);
  refuses(() => adopt(inputs(), root), "ADOPT conflict; nothing was written");
  assert.deepEqual(snapshot(root), before);
  assert.deepEqual(readdirSync(outside).sort(), ["kept.mjs", "lib", "stale.mjs"]);
  assert.deepEqual(readdirSync(join(outside, "lib")), []);
});

test("adopt changes no file the site has, and update then reports what differs", () => {
  const root = site();
  unlinkSync(join(root, MANIFEST)); // a site that was copied by hand, before the workshop kept a record
  writeFileSync(join(root, "src/layouts/Site.astro"), "the site's own layout\n");
  writeFileSync(join(root, "world.md"), "the site's canon\n");
  unlinkSync(join(root, "scripts/facts.mjs"));
  const before = snapshot(root);

  const result = adopt(inputs(), root);
  assert.deepEqual(result.written, ["scripts/facts.mjs"]);
  assert.deepEqual(result.differs, ["src/layouts/Site.astro"]);
  assert.ok(result.kept.includes("world.md"));
  const after = snapshot(root);
  const changed = Object.keys(after).filter((path) => before[path] !== after[path]).sort();
  assert.deepEqual(changed, [MANIFEST, "scripts/facts.mjs"]);
  const manifest = manifestOf(root);
  assert.ok(!("src/layouts/Site.astro" in manifest.files) && manifest.files["Makefile"]);
  refuses(() => adopt(inputs(), root), "already exists; use update instead");

  const plan = update(root, { apply: true });
  assert.deepEqual([plan.add, plan.update, plan.conflict], [[], [], ["src/layouts/Site.astro"]]);
  assert.equal(readFileSync(join(root, "src/layouts/Site.astro"), "utf8"), "the site's own layout\n");

  // A site that already holds a different product.json is not adopted over.
  const other = folder();
  writeFileSync(join(other, "product.json"), JSON.stringify({ ...product, identity: "dark-technical" }));
  refuses(() => adopt(inputs(), other), "ADOPT conflict; nothing was written. Different inputs, or under a link or a file: product.json");
  assert.deepEqual(readdirSync(other), ["product.json"]);
  // An empty folder adopts to a whole site.
  const empty = folder();
  adopt(inputs(), empty);
  assert.deepEqual(update(empty), { add: [], update: [], conflict: [], retired: [], diffs: [], facts_changed: false, late: [], resumed: false });
});

test("a generated site with its own colors builds and passes its static checks", slow({ timeout: 240_000 }), () => {
  // Inside the repository, so the site resolves the workshop's installed packages.
  const home = join(ROOT, "dist-site");
  mkdirSync(home, { recursive: true });
  const root = join(mkdtempSync(join(home, "factory-test-")), "site");
  test.after(() => rmSync(join(root, ".."), { recursive: true, force: true }));
  const given = variant((spec) => {
    spec.tokens.light.accent = "#1144AA";
    spec.tokens.dark.accent = "#88AAFF";
    spec.tokens.light.page = "#FAFAF7";
  });
  // One kind of data stays on the device. Neither page may say the app collects it.
  given.plan.privacy.collected.push(...withDeviceOnlyData().plan.privacy.collected.slice(-1));
  generate(given, root);
  const world = readFileSync(join(root, "world.md"), "utf8");
  assert.ok(world.includes("accent `#1144AA`"));
  // The palette is the product's own. No row brings the workshop's colors back in.
  assert.ok(!world.includes("Starter palette") && !world.includes("#C83E2B"), "world.md still names the workshop's accent");
  assert.ok(world.startsWith("# World: the site for Every Field\n"));
  // A nested `node --test` reports to its parent and always exits 0 unless this variable is cleared.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = (/** @type {string} */ command, /** @type {string[]} */ args) => {
    const result = spawnSync(command, args, { cwd: root, encoding: "utf8", env });
    assert.equal(result.status, 0, `${command} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
    return result.stdout;
  };
  run(process.execPath, ["scripts/facts.mjs"]);
  run("npx", ["astro", "check"]);
  run("npx", ["astro", "build"]);
  run(process.execPath, ["scripts/budgets.mjs"]);
  run(process.execPath, ["--test", "tests/canon.test.mjs", "tests/budgets.test.mjs"]);
  const home_page = readFileSync(join(root, "dist/index.html"), "utf8");
  assert.ok(home_page.includes("Every Field"));
  const words = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const privacyPage = words(readFileSync(join(root, "dist/privacy/index.html"), "utf8"));
  assert.match(privacyPage, /This stays on your device\. The app never sends it anywhere, so it does not collect it\. Reading history Used for app functionality\. Stays on your device\./);
  assert.ok(!/Reading history Used for[^.]*\. (?:Not linked|Linked) to you/.test(privacyPage), "the privacy page lists device-only data as collected");
  const [, tabs = ""] = /data-view="privacy"[^>]*>([\s\S]*?)<\/div>/.exec(home_page) ?? [];
  assert.ok(!/Collects[^.]*reading history/i.test(words(tabs)), "the home page says the app collects device-only data");
  assert.match(words(tabs), /Keeps reading history on your device and sends none of it anywhere\./);

  // The workshop's own accent is not this site's color, and the canon check says so.
  writeFileSync(join(root, "src/styles/old-accent.css"), ".old { color: #C83E2B; }\n");
  const canon = spawnSync(process.execPath, ["--test", "tests/canon.test.mjs"], { cwd: root, encoding: "utf8", env });
  assert.notEqual(canon.status, 0);
  assert.ok(canon.stdout.includes("non-canon colors") && canon.stdout.includes("src/styles/old-accent.css: #C83E2B"), canon.stdout);
});

/** Generates a site with `change` applied, builds it, runs its budgets and link check, and runs its browser tests.
    Returns how many tests passed, and the reason for each skip.
    @param {import("node:test").TestContext} t
    @param {(spec: Product & { tokens: Facts["tokens"] }) => unknown} change */
function browserTests(t, change) {
  const home = join(ROOT, "dist-site");
  mkdirSync(home, { recursive: true });
  const root = join(mkdtempSync(join(home, "factory-browser-")), "site");
  t.after(() => rmSync(join(root, ".."), { recursive: true, force: true }));
  generate(variant(change), root);
  // A test run inside a test run prints its results only without NODE_TEST_CONTEXT.
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, MAKEFLAGS: "", MFLAGS: "" };
  delete env.NODE_TEST_CONTEXT;
  const run = (/** @type {string} */ command, /** @type {string[]} */ args) => {
    const ran = spawnSync(command, args, { cwd: root, encoding: "utf8", env, timeout: 360_000 });
    assert.equal(ran.status, 0, ran.stdout + ran.stderr);
    return ran.stdout;
  };
  const started = Date.now();
  run("make", ["build", "budgets", "links"]);
  t.diagnostic(`build, budgets, and links: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const output = run(process.execPath, ["scripts/serve.mjs", process.execPath, "--test", "--test-concurrency=1", "tests/site.test.mjs"]);
  for (const [, name, time] of output.matchAll(/^ok \d+ - (.*)\n {2}---\n {2}duration_ms: ([\d.]+)/gm)) {
    if (Number(time) > 1000) t.diagnostic(`${name}: ${(Number(time) / 1000).toFixed(1)} s`);
  }
  const count = (/** @type {string} */ word) => Number(new RegExp(`^# ${word} (\\d+)`, "m").exec(output)?.[1]);
  assert.equal(count("fail"), 0, output.slice(-600));
  // The Safari paint test skips where WebKit is not installed, which says nothing about this site.
  const skips = output.split("\n").filter((line) => line.includes("# SKIP")).map((line) => line.split("# SKIP")[1].trim())
    .filter((reason) => !reason.startsWith("WebKit did not start"))
    // A runner with no GPU can draw Dew's canvas so slowly that no three frames come on time. The page says so and skips.
    .filter((reason) => !reason.startsWith("jumps not measured"));
  return { passed: count("pass"), skips };
}

// The example has Dew and the world off. These two runs build a site with each on, and the pages still load, read, and pass axe.
test("a generated site with Dew on builds and passes the site's browser tests", slow({ timeout: 420_000 }), (t) => {
  const ran = browserTests(t, (spec) => { spec.modules = [...spec.modules, "mascot"]; });
  // The fixture turns one check off, so that check is skipped with the reason the product gives, and never counted as passed.
  const off = (product.site?.checks_off ?? []).map((entry) => `off: ${entry.why}`);
  assert.equal(off.length, 1, "the fixture turns off one check, and the example names it");
  assert.deepEqual(ran.skips, off);
  assert.ok(ran.passed >= 6, `${ran.passed} tests passed`);
});

test("a generated site whose home is the world builds and passes the site's browser tests", slow({ timeout: 420_000 }), (t) => {
  const ran = browserTests(t, (spec) => { spec.site = { world: true, home: "place" }; });
  assert.deepEqual([...new Set(ran.skips)].sort(), ["the home page is a place"]);
  assert.ok(ran.passed >= 5, `${ran.passed} tests passed`);
});
