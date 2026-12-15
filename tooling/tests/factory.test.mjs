// The factory's contract: inputs are checked data, every file has one owner, generation is
// repeatable and never overwrites, and update and adopt never change a file the site owns.
// The tests also run make verify outside Git and exercise Dew on a generated site.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync,
  unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonical, check, digest, EXAMPLE, FACT_FILES } from "../../scripts/facts.mjs";
import { PLACEHOLDERS, problems as publishProblems } from "../../scripts/publish.mjs";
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

test("the digest is the one app-workshop computes", () => {
  // app-workshop pins this value for this text in tests/generation/test_contracts.py.
  assert.equal(digest({ schema_version: 2, product: { name: "Café “Ü” 🙂", slug: "cafe" } }),
    "820a3f0e6d021ba7f24fb8072783dd13a1ab7e9816c3b08d637aa9a4a7a87a09");
  assert.equal(digest(product), plan.product_digest);
  assert.equal(digest(Object.fromEntries(Object.entries(product).reverse())), plan.product_digest);
  // Numbers and keys are where two languages part ways. Both workshops write the bytes RFC 8785
  // describes: a number as JavaScript prints it, and keys in UTF-16 order. app-workshop pins the
  // same text and digest in tests/generation/test_contracts.py.
  const numbers = JSON.parse('{"schema_version":2,"product":{"name":"Numbers","slug":"numbers"},"beyond":[{"duration":1.0,"count":1,"small":0.000001,"smaller":1e-7,"big":1e21,"under":1e20,"long":123456789012345680000,"tenth":0.1,"zero":-0.0,"huge":1.5e300,"hundred":100,"half":2.5,"negative":-12.75}],"\\uffff":1,"😀":2}');
  assert.equal(canonical(numbers), '{"beyond":[{"big":1e+21,"count":1,"duration":1,"half":2.5,"huge":1.5e+300,"hundred":100,"long":123456789012345680000,"negative":-12.75,"small":0.000001,"smaller":1e-7,"tenth":0.1,"under":100000000000000000000,"zero":0}],"product":{"name":"Numbers","slug":"numbers"},"schema_version":2,"😀":2,"\uffff":1}');
  assert.equal(digest(numbers), "9d9685d4b7fb3c814f7efbf3f00a2d2d7a440ce5fff5fd09810fbadd22f210a3");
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

test("a refused plan from another app-workshop version says which side to renew", () => {
  const locked = readJson(join(ROOT, "vendor/app-workshop/LOCK.json")).template_version;
  const broken = { ...plan };
  Reflect.deleteProperty(broken, "privacy");
  const advised = (/** @type {string} */ version) => {
    try {
      checkInputs(product, { ...broken, template_version: version });
    } catch (error) {
      return /** @type {Error} */ (error).message;
    }
    assert.fail("a plan with no privacy was accepted");
  };
  assert.ok(advised("0.0.9").includes(`written by app-workshop 0.0.9, and this workshop reads ${locked}. Run app-workshop's update`));
  assert.ok(advised("99.0.0").includes(`written by app-workshop 99.0.0, and this workshop reads ${locked}. Take new copies`));
  assert.ok(advised("0.10.0").includes("Take new copies"), "versions compare as numbers, so 0.10.0 is newer than 0.2.0");
  assert.ok(!advised(locked).includes("written by app-workshop"), "the same version gets no advice");
  checkInputs(product, plan);
  // The version alone refuses nothing: a plan from another version that fits the schemas is read.
  for (const version of ["0.1.0", "0.10.0", "99.0.0"]) checkInputs(product, { ...plan, template_version: version });
});

// The repository is public. A path under somebody's home folder or a temporary folder tells a reader who wrote the file
// and leads nowhere on any other machine. A link is skipped, because it is no file's text: tooling/mutants.json's copies
// hold a node_modules link that Git lists as a file.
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

test("a new site cannot publish until the example's note, mark, and hero demo are replaced", () => {
  const dir = site();
  const example = OWNERS.placeholders.paths;
  const stillExample = (/** @type {string[]} */ found) => example.filter((path) => found.some((line) => line.startsWith(path)));
  assert.deepEqual(Object.keys(readJson(join(dir, PLACEHOLDERS))), example);
  assert.deepEqual(stillExample(publishProblems(dir)), example);
  assert.ok(publishProblems(dir).some((line) => line.includes("https://example.com/")), "a placeholder link is reported");
  // The command reads the pages with a package, so the site needs the ones `npm ci` installs.
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  assert.equal(spawnSync("make", ["publish-check"], { cwd: dir }).status, 2);

  unlinkSync(join(dir, example[0]));
  for (const path of example.slice(1)) writeFileSync(join(dir, path), readFileSync(join(dir, path), "utf8") + "\n");
  assert.deepEqual(stillExample(publishProblems(dir)), []);

  const facts = readJson(join(dir, "src/data/facts.json"));
  for (const name of Object.keys(facts.links)) facts.links[name] = `https://product.test/${name}/`;
  facts.links.app_store = "https://apps.apple.com/us/app/product/id1234567890";
  writeFileSync(join(dir, "src/data/facts.json"), JSON.stringify(facts));
  // Links are set, and the site's address is not: a link to it cannot name a canonical page yet.
  const withoutSite = { ...process.env, SITE: "" };
  assert.ok(publishProblems(dir, withoutSite).some((line) => line.startsWith("SITE is not set")), "a missing SITE is reported");
  assert.equal(spawnSync("make", ["publish-check"], { cwd: dir, env: withoutSite }).status, 2);
  const withSite = { ...process.env, SITE: "https://product.test" };
  assert.deepEqual(publishProblems(dir, withSite), []);
  assert.equal(spawnSync("make", ["publish-check"], { cwd: dir, env: withSite }).status, 0);

  // The record belongs to the site: update never rewrites it, so an edit can never look unedited again.
  assert.ok(manifestOf(dir).unmanaged.includes(PLACEHOLDERS));
});

test("generate refuses a target that holds anything", () => {
  const output = join(folder(), "site");
  mkdirSync(output);
  writeFileSync(join(output, "keep.txt"), "untouched");
  refuses(() => generate(inputs(), output), "Refusing to overwrite nonempty target");
  assert.deepEqual(readdirSync(output), ["keep.txt"]);
  const empty = join(folder(), "empty");
  mkdirSync(empty);
  generate(inputs(), empty);
  assert.ok(existsSync(join(empty, MANIFEST)));
});

test("the site's facts and legal drafts say what the plan says", () => {
  const root = site();
  /** @type {Facts} */
  const facts = readJson(join(root, "src/data/facts.json"));
  assert.deepEqual(facts.privacy.collected.map((item) => item.type), plan.privacy.collected.map((item) => item.type));
  assert.deepEqual(facts.privacy.third_parties.map((party) => party.name), ["RevenueCat"]);
  assert.equal(facts.product.status_line, "In development. Not on the App Store yet.");
  assert.equal(readFileSync(join(root, "src/site.ts"), "utf8").includes('name: "Every Field", world: false'), true);
  const policy = readFileSync(join(root, "legal/PRIVACY-POLICY.md"), "utf8");
  for (const item of plan.privacy.collected) assert.ok(policy.includes(`- **${item.label}.** Linked to you: ${item.linked ? "yes" : "no"}.`), item.label);
  assert.ok(policy.includes("- Purchase history: app functionality, analytics."));
  assert.ok(policy.includes("- RevenueCat (https://www.revenuecat.com/):"));
  assert.ok(policy.includes("**Publisher:** Example Publisher · **Contact:** support@example.com"));

  // A plan with no collected data and no terms page.
  const bare = inputs();
  Object.assign(bare.plan.privacy, { collected: [], third_parties: [] });
  bare.plan.legal_pages = bare.plan.legal_pages.filter((page) => page.page !== "terms");
  const quiet = site(bare);
  assert.ok(readFileSync(join(quiet, "legal/PRIVACY-POLICY.md"), "utf8").includes("Every Field collects no data. ["));
  assert.ok(!existsSync(join(quiet, "legal/TERMS-OF-USE.md")));
  assert.ok(!readFileSync(join(quiet, "README.md"), "utf8").includes("terms of use"));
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

test("data the app keeps on the device is carried as kept there, and the legal draft does not list it as collected", () => {
  const given = withDeviceOnlyData();
  checkInputs(given.product, given.plan);
  const files = build(given);
  /** @type {Facts} */
  const facts = JSON.parse(rendered(files, "src/data/facts.json"));
  assert.deepEqual(facts.privacy.on_device.map((item) => item.label), ["Reading history"]);
  assert.ok(facts.privacy.collected.every((item) => item.label !== "Reading history"), "privacy.collected holds only what leaves the device");
  assert.deepEqual(facts.privacy.collected.map((item) => item.type), plan.privacy.collected.map((item) => item.type), "every item that leaves the device is still collected");
  assert.ok(!JSON.stringify(facts).includes("device_only"), "no fact carries the flag, so an old page has nothing to forget to filter");
  const policy = rendered(files, "legal/PRIVACY-POLICY.md");
  const [collected, rest] = policy.split("## Why we use it");
  assert.ok(!collected.includes("- **Reading history.**"), "the draft lists device-only data as collected");
  assert.match(collected, /stays on the device[^\n]*Reading history/i);
  assert.ok(!rest.split("## Who receives it")[0].includes("Reading history"), "the draft gives a purpose for data it does not collect");
});

test("the facts carry the devices, the sensors with their reasons, and the kind of home page", () => {
  /** @type {Facts} */
  const facts = readJson(join(site(), "src/data/facts.json"));
  assert.deepEqual(facts.platforms.map((platform) => platform.device), ["iPhone", "iPad", "Mac"]);
  assert.deepEqual(facts.sensors.map((sensor) => sensor.name), ["Camera", "Location"]);
  assert.ok(facts.sensors.every((sensor) => sensor.purpose.length >= 12));
  assert.deepEqual(facts.site, { world: false, home: "page", mascot: product.modules.includes("mascot") });
  const place = variant((product) => (product.site = { world: true, home: "place" }));
  assert.ok(readFileSync(join(site(place), "src/site.ts"), "utf8").includes('world: true, home: "place"'));
});

test("the factory writes the mascot switch when the product selects the module", (t) => {
  const withMascot = variant((spec) => { if (!spec.modules.includes("mascot")) spec.modules.push("mascot"); });
  const files = build(withMascot);
  assert.match(rendered(files, "src/site.ts"), /mascot: true/);
  assert.match(rendered(files, "world.md"), /Dew is on here\./);
  assert.equal(JSON.parse(rendered(files, "src/data/facts.json")).site.mascot, true);
  const schema = readJson(join(ROOT, SCHEMAS["product.json"]));
  if (schema.properties.modules.items.enum.includes("mascot")) {
    assert.match(readFileSync(join(site(withMascot), "src/site.ts"), "utf8"), /mascot: true/);
  } else {
    refuses(() => checkInputs(withMascot.product, withMascot.plan), "modules[");
    t.diagnostic("The locked product schema still rejects the mascot module.");
  }
});

test("the design coverage names only files and checks this workshop has", () => {
  const design = readJson(join(ROOT, "vendor/app-workshop/apple-design.json"));
  assert.equal(design.principles.length, 8);
  for (const entry of [...design.principles, ...design.foundations]) {
    const side = entry.site;
    if (!side.applies) continue;
    assert.ok(existsSync(join(ROOT, side.held_by)), `${entry.name} is held by a file that does not exist: ${side.held_by}`);
    for (const check of side.checks) {
      assert.ok(check === "make verify" || existsSync(join(ROOT, check)), `${entry.name} names a check that does not exist: ${check}`);
    }
  }
});

test("a fact file edited by hand fails the site's own check", () => {
  const root = site();
  assert.deepEqual(check(root), []);
  const path = join(root, "src/data/facts.json");
  const facts = readJson(path);
  facts.privacy.collected.pop(); // the privacy page would now hide something the app collects
  writeFileSync(path, JSON.stringify(facts, null, 2) + "\n");
  assert.deepEqual(check(root), ["src/data/facts.json does not match product.json and plan.json. Do not edit it: change product.json and run web-workshop's update."]);
  const run = spawnSync(process.execPath, ["scripts/facts.mjs"], { cwd: root, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes("src/data/facts.json does not match"));

  // The same holds when the copied plan is edited: the facts no longer follow from it.
  const other = site();
  const copied = readJson(join(other, "plan.json"));
  copied.privacy.collected.pop();
  writeFileSync(join(other, "plan.json"), JSON.stringify(copied, null, 2) + "\n");
  assert.equal(check(other).length, 1);
  // And when product.json is edited without resolving a new plan.
  const stale = site();
  writeFileSync(join(stale, "product.json"), JSON.stringify({ ...product, identity: "dark-technical" }));
  assert.ok(check(stale)[0].startsWith("plan.json was resolved from a different product.json"));
  unlinkSync(join(stale, "plan.json"));
  assert.deepEqual(check(stale), ["A site needs both product.json and plan.json, or neither."]);
});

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

test("a site cannot turn a check off by editing the workshop's files, because each edit is a conflict on update", () => {
  // The only switch is site.checks_off in product.json, which the app owns and which says why. The list of checks,
  // the helper, the tests, and the Makefile belong to the workshop, so an edit that weakens one shows up.
  const owned = ["scripts/checks.json", "scripts/checks.mjs", "tests/check.mjs", "tests/checks.test.mjs", "tests/site.test.mjs", "tests/canon.test.mjs", "Makefile"];
  for (const path of owned) assert.equal(ownerOf(path), "workshop", path);
  const root = site();
  assert.deepEqual(update(root).conflict, []);
  for (const path of owned) writeFileSync(join(root, path), readFileSync(join(root, path), "utf8") + "\n");
  assert.deepEqual(update(root).conflict.sort(), [...owned].sort());
});

test("update with a new spec and plan carries the facts, and leaves the site's canon alone", () => {
  const root = site();
  writeFileSync(join(root, "world.md"), "the site's canon\n");
  const next = variant((spec) => {
    spec.product.one_line = "A new line.";
    spec.tokens.light.accent = "#1144AA";
    spec.tokens.dark.accent = "#88AAFF";
  });
  next.plan.privacy.collected = next.plan.privacy.collected.slice(0, 1);

  const dry = update(root, { given: next });
  assert.equal(dry.facts_changed, true);
  assert.deepEqual(dry.update.sort(), ["legal/PRIVACY-POLICY.md", "plan.json", "product.json", "src/data/facts.json", "src/styles/tokens.css"]);
  assert.deepEqual(dry.conflict, []);
  assert.deepEqual(readJson(join(root, "product.json")), product, "a dry run changes nothing");

  update(root, { apply: true, given: next });
  assert.deepEqual(readJson(join(root, "product.json")), next.product);
  assert.equal(readJson(join(root, "src/data/facts.json")).product.one_line, "A new line.");
  assert.equal(readJson(join(root, "src/data/facts.json")).privacy.collected.length, 1);
  assert.ok(readFileSync(join(root, "src/styles/tokens.css"), "utf8").includes("--accent: light-dark(#1144AA, #88AAFF);"));
  assert.equal(readFileSync(join(root, "world.md"), "utf8"), "the site's canon\n");
  assert.equal(manifestOf(root).product_digest, next.plan.product_digest);
  assert.deepEqual(check(root), []);
  assert.deepEqual(update(root), { add: [], update: [], conflict: [], retired: [], diffs: [], facts_changed: false, late: [], resumed: false });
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
  assert.deepEqual(plan.conflict.sort(), ["scripts/budgets.mjs", "src/lib/after-paint.ts", "src/lib/facts.ts", "src/lib/href.ts", "src/lib/pages-ahead.ts", "tests/budgets.test.mjs", "tests/canon.test.mjs"]);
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

test("a generated site with its own colors builds and passes its static checks", { timeout: 240_000 }, () => {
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

test("a generated site outside Git passes make verify", { timeout: 240_000 }, () => {
  const root = site();
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.MAKEFLAGS;
  delete env.MFLAGS;
  delete env.MAKELEVEL;
  const git = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root, encoding: "utf8", env });
  assert.equal(git.status, 128, git.stdout + git.stderr);
  cpSync(join(ROOT, "node_modules"), join(root, "node_modules"), { recursive: true, verbatimSymlinks: true });
  const verified = spawnSync("make", ["verify"], { cwd: root, encoding: "utf8", env, timeout: 220_000 });
  assert.equal(verified.status, 0, [verified.error, verified.stdout, verified.stderr].filter(Boolean).join("\n"));
  // An exit of 0 from a verify that ran nothing would also pass, so each part has to show in the output.
  for (const command of ["node scripts/facts.mjs", "npx tsc -p tsconfig.tools.json", "npx eslint --max-warnings 0", "npx astro check", "npx astro build", "node scripts/budgets.mjs", "node scripts/links.mjs"]) {
    assert.ok(verified.stdout.includes(command), `make verify did not run ${command}`);
  }
  const passed = Number(verified.stdout.match(/^# pass (\d+)$/m)?.[1] ?? 0);
  assert.ok(passed > 0, "make verify ran no browser test");
  assert.match(verified.stdout, /^# fail 0$/m);
});

// How this machine's Chrome draws WebGL: "gpu", "software" as on GitHub's runner, or "none". SOFTWARE_WEBGL=1 makes it software.
async function webGL() {
  const { chromium } = await import("playwright");
  const args = process.env.SOFTWARE_WEBGL ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [];
  const browser = await chromium.launch({ channel: "chrome", args }).catch(() => chromium.launch({ args }));
  try {
    const page = await browser.newPage();
    return await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      if (!gl) return "none";
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      return /swiftshader|llvmpipe|software/i.test(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "") ? "software" : "gpu";
    });
  } finally { await browser.close(); }
}

/** Generates a site, builds it, and runs its budgets, its link check, and its browser tests.
    Returns how many tests passed, and the reason for each skip, or null where the run would prove nothing.
    @param {import("node:test").TestContext} t
    @param {(spec: Product & { tokens: Facts["tokens"] }) => unknown} change */
async function browserTests(t, change) {
  // These tests time real frames. On GitHub's runner, which draws WebGL in software, two of them failed
  // on 2026-12-14 in a run of the same code that had passed there minutes before.
  const drawn = await webGL();
  assert.notEqual(drawn, "none", "Chrome has no WebGL here, so neither Dew nor the world can draw");
  if (drawn === "software") {
    t.skip("this machine draws WebGL in software, and these tests time real frames");
    return null;
  }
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
  run("make", ["build", "budgets", "links"]);
  const output = run(process.execPath, ["scripts/serve.mjs", process.execPath, "--test", "--test-concurrency=1", "tests/site.test.mjs"]);
  const count = (/** @type {string} */ word) => Number(new RegExp(`^# ${word} (\\d+)`, "m").exec(output)?.[1]);
  assert.equal(count("fail"), 0, output.slice(-600));
  // The Safari paint test skips where WebKit is not installed, which says nothing about this site.
  const reasons = output.split("\n").filter((line) => line.includes("# SKIP")).map((line) => line.split("# SKIP")[1].trim())
    .filter((reason) => !reason.startsWith("WebKit did not start"));
  // The example's own look is the example's alone, so each of those tests is left out here, and no other is.
  const look = "a site made from the workshop chooses its own look";
  assert.equal(reasons.filter((reason) => reason === look).length, named(/^test\(.*, onExample\(/gm));
  const skips = reasons.filter((reason) => reason !== look);
  return { passed: count("pass"), skips };
}

const named = (/** @type {RegExp} */ test) => [...readFileSync(join(ROOT, "tests/site.test.mjs"), "utf8").matchAll(test)].length;

// The example has Dew and the world off, so its own run skips their tests. The next two runs cover them.
test("a generated site with Dew on passes the site's browser tests, Dew's among them", { timeout: 420_000 }, async (t) => {
  const ran = await browserTests(t, (spec) => { spec.modules = [...spec.modules, "mascot"]; });
  if (!ran) return;
  const worlds = named(/^worldTest\("/gm);
  const dews = named(/^dewTest\("/gm);
  // The fixture turns one check off, so that check is skipped with the reason the product gives, and never counted as passed.
  const off = (product.site?.checks_off ?? []).map((entry) => `off: ${entry.why}`);
  assert.equal(off.length, 1, "the fixture turns off one check, and the example names it");
  assert.deepEqual(ran.skips.sort(), [...off, "the home page is a page", ...Array(worlds).fill("world is off")].sort());
  assert.ok(dews >= 20 && ran.passed > dews, `${ran.passed} tests passed, and the file names ${dews} for Dew`);
});

test("a generated site whose home is the world passes the site's browser tests, the world's among them", { timeout: 420_000 }, async (t) => {
  const ran = await browserTests(t, (spec) => { spec.site = { world: true, home: "place" }; });
  if (!ran) return;
  const worlds = named(/^worldTest\("/gm);
  assert.ok(worlds >= 7 && ran.passed > worlds, `${ran.passed} tests passed, and the file names ${worlds} for the world`);
  assert.deepEqual([...new Set(ran.skips)].sort(), ["mascot is off", "the home page is a place"]);
  assert.equal(ran.skips.filter((reason) => reason === "mascot is off").length, named(/^dewTest\("/gm));
});

test("CI workflow enforces budget guardrails for this repo and generated sites", () => {
  const workflow = readFileSync(join(ROOT, ".github/workflows/verify.yml"), "utf8");
  assert.ok(workflow.includes("concurrency:"), "missing concurrency block");
  assert.ok(workflow.includes("cancel-in-progress: true"), "missing cancel-in-progress");
  assert.match(workflow, /^ {4}timeout-minutes: \d+$/m, "the job has no time limit");
  assert.match(workflow, /^ {6}- name: Install WebKit\n {8}timeout-minutes: \d+$/m, "a slow package mirror can use up the whole job");
  assert.ok(workflow.includes("runs-on: ubuntu-latest"), "expected Linux runner");
  assert.ok(!/runs-on:\s*(macos|windows)/.test(workflow), "no macOS/Windows runners in site verify workflow");
  assert.ok(workflow.includes("!github.event.pull_request.draft"), "skip draft PR runs");
  // A tag can be moved to new code after it was reviewed. A full commit cannot.
  const uses = [...workflow.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]);
  assert.ok(uses.length > 0, "the workflow uses no action");
  for (const action of uses) assert.match(action, /@[0-9a-f]{40}$/, `${action} is not pinned to a full commit`);
  assert.match(workflow, /^permissions:\n {2}contents: read$/m, "the job's token must be read-only");
  assert.ok(workflow.includes("persist-credentials: false"), "checkout must not leave its token in the folder");
  assert.ok(!/pull_request_target|secrets\./.test(workflow), "a verify job reads no secret and never runs with the base repository's token");
});

test("the example mark and icon are drawn without the accent", () => {
  // world.md rule 3: the accent marks the one thing that changes state. A mark never changes state.
  const accents = Object.values(readJson(join(ROOT, "src/data/facts.json")).tokens).map((mode) => mode.accent.toUpperCase());
  for (const file of ["src/components/Mark.astro", "public/favicon.svg"]) {
    const colors = [...readFileSync(join(ROOT, file), "utf8").matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toUpperCase());
    assert.deepEqual(colors.filter((color) => accents.includes(color)), [], `${file} uses the accent`);
  }
});

test("the example's notes never send a reader to edit a file the workshop writes", () => {
  const notes = join(ROOT, "src/content/notes");
  for (const name of readdirSync(notes)) {
    const text = readFileSync(join(notes, name), "utf8");
    for (const written of FACT_FILES) assert.ok(!text.includes(written), `${name} names ${written}, which fails the site's check when edited by hand`);
  }
});

test("a test count in RELEASE.md names the commit it was counted on", () => {
  // A count with no commit reads as today's count and goes stale with the next test.
  const lines = readFileSync(join(ROOT, "RELEASE.md"), "utf8").split("\n");
  const number = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty)";
  const kind = "(?:(?:new|more|site|factory|browser|unit|static|link|canon) ){0,3}";
  const count = new RegExp(`\\b${number} ${kind}tests?\\b|\\b${number} (?:pass(?:ed)?|are skipped|skipped)\\b`, "i");
  for (const line of ["26 site tests pass", "Eight new browser tests fail", "25 are skipped", "23 passed"]) assert.match(line, count);
  for (const line of ["The new browser tests fail", "Node 22 runs the tests"]) assert.doesNotMatch(line, count);
  const bare = lines.filter((line) => count.test(line) && !/`[0-9a-f]{7,40}`/.test(line));
  assert.deepEqual(bare, []);
});
