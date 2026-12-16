// A site made with no app: which plan fields a site reads, the plan the site writes, what the pages
// say from it, and the move to a product with an app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { buildFacts, check, digest } from "../../scripts/facts.mjs";
import { problems as publishProblems } from "../../scripts/publish.mjs";
import { checkInputs, loadInputs, readJson, resolveInputs, ROOT, SCHEMAS, SiteError } from "../lib/inputs.mjs";
import { generate, MANIFEST, update } from "../lib/manifest.mjs";
import { problems } from "../lib/schema.mjs";
import { needsApp, PLATFORM_NAMES, REFUSED_WITH, SITE_FIELDS, SITE_SPEC_FIELDS, SITE_WRITER, sitePlanSchema } from "../lib/site-plan.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */
/** @import { SiteProduct } from "../lib/site-plan.mjs" */
/** @import { Schema } from "../lib/schema.mjs" */

const EVERY_FIELD = join(ROOT, "tooling/tests/fixtures/every-field");
const SITE_ONLY = join(ROOT, "tooling/tests/fixtures/site-only");
/** @type {SiteProduct} */
const alone = readJson(join(SITE_ONLY, "product.json"));
/** The smallest product a site can be made from with no app: nothing optional. @type {SiteProduct} */
const smallest = {
  schema_version: 2,
  product: { name: "Small", slug: "small", status: "in-development" },
  identity: "calm-precise",
  platforms: ["ios", "macos"],
  modules: [],
  sensors: {},
  data: [],
};
/** @type {Schema} */
const planSchema = readJson(join(ROOT, SCHEMAS["plan.json"]));

/** @type {string[]} */
const scratch = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "web-workshop-"));
  scratch.push(path);
  return path;
};
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })));

/** A folder holding a product.json.
    @param {object} product @param {number} [indent] */
function spec(product, indent = 2) {
  const path = folder();
  writeFileSync(join(path, "product.json"), JSON.stringify(product, null, indent) + "\n");
  return path;
}

/** The environment of a `make` run that a test starts from inside `make verify`. */
function clean() {
  const env = { ...process.env };
  for (const name of ["NODE_TEST_CONTEXT", "MAKEFLAGS", "MFLAGS", "MAKELEVEL", "PRODUCT", "PLAN", "OUTPUT", "PROJECT", "APPLY"]) delete env[name];
  return env;
}
const make = (/** @type {string[]} */ args, cwd = ROOT) => spawnSync("make", args, { cwd, encoding: "utf8", env: clean() });
const cli = (/** @type {string[]} */ args) => spawnSync(process.execPath, ["tooling/site.mjs", ...args], { cwd: ROOT, encoding: "utf8" });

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
const changed = (/** @type {Record<string, string>} */ before, /** @type {Record<string, string>} */ after) =>
  Object.keys({ ...before, ...after }).filter((path) => before[path] !== after[path]).sort();

const refuses = (/** @type {() => unknown} */ action, /** @type {string} */ expected) =>
  assert.throws(action, (error) => error instanceof SiteError && error.message.includes(expected));

const listed = (/** @type {string} */ path) => SITE_FIELDS.some((field) => field === path || field.startsWith(`${path}.`) || field.startsWith(`${path}[]`));

/** The paths of a value that are on no listed field, each at the first part that is not.
    @param {unknown} value @param {string} [path] @param {Set<string>} [found] */
function unlisted(value, path = "", found = new Set()) {
  if (SITE_FIELDS.includes(path) || value === null || typeof value !== "object") return [...found];
  if (Array.isArray(value)) value.forEach((item) => unlisted(item, `${path}[]`, found));
  else {
    for (const [key, item] of Object.entries(value)) {
      const next = path ? `${path}.${key}` : key;
      if (listed(next)) unlisted(item, next, found);
      else found.add(next);
    }
  }
  return [...found].sort();
}

/** A value with only its listed fields.
    @param {unknown} value @param {string} [path] @returns {unknown} */
function only(value, path = "") {
  if (SITE_FIELDS.includes(path) || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => only(item, `${path}[]`));
  return Object.fromEntries(Object.entries(value)
    .map(([key, item]) => [key, path ? `${path}.${key}` : key, item])
    .filter(([, next]) => listed(/** @type {string} */ (next)))
    .map(([key, next, item]) => [key, only(item, /** @type {string} */ (next))]));
}

/**
 * The property paths that `work` reads from a value. An array index is written `[]`. A path that
 * another path continues is left out, so what remains is what the code took from the value.
 * @template {object} T
 * @param {T} value
 * @param {(spied: T) => unknown} work
 */
function reads(value, work) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {(target: unknown, path: string) => unknown} */
  const spy = (target, path) => {
    if (target === null || typeof target !== "object") return target;
    return new Proxy(target, {
      get(object, key, receiver) {
        const inner = Reflect.get(object, key, receiver);
        if (typeof key === "symbol" || key in Object.prototype) return inner;
        if (Array.isArray(object)) return /^\d+$/.test(key) ? spy(inner, `${path}[]`) : inner;
        const next = path ? `${path}.${key}` : key;
        seen.add(next);
        return spy(inner, next);
      },
    });
  };
  work(/** @type {T} */ (spy(value, "")));
  return [...seen].filter((path) => ![...seen].some((other) => other.startsWith(`${path}.`) || other.startsWith(`${path}[]`))).sort();
}

/** The fields of the `Plan` type in scripts/facts.mjs, which `make types` holds every read to. */
function declaredFields() {
  const file = join(ROOT, "scripts/facts.mjs");
  const program = ts.createProgram([file], {
    allowJs: true, checkJs: true, noEmit: true, strict: true,
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  const plan = module && checker.getExportsOfModule(module).find((symbol) => symbol.name === "Plan");
  assert.ok(plan, "scripts/facts.mjs declares no Plan type");
  /** @type {string[]} */
  const found = [];
  /** @type {(type: ts.Type, path: string) => void} */
  const walk = (type, path) => {
    if (SITE_FIELDS.includes(path)) return void found.push(path);
    const real = checker.getNonNullableType(type);
    if (checker.isArrayType(real)) return walk(checker.getTypeArguments(/** @type {ts.TypeReference} */ (real))[0], `${path}[]`);
    if (!(real.flags & ts.TypeFlags.Object)) return void found.push(path);
    for (const property of checker.getPropertiesOfType(real)) walk(checker.getTypeOfSymbol(property), path ? `${path}.${property.name}` : property.name);
  };
  walk(checker.getDeclaredTypeOfSymbol(plan), "");
  return found.sort();
}

test("the plan fields a site reads are the listed ones", () => {
  /** @type {Product} */
  const product = readJson(join(EVERY_FIELD, "product.json"));
  /** @type {Plan} */
  const plan = readJson(join(EVERY_FIELD, "plan.json"));
  // A plan with no palette, and a platform the workshop has no device name for, take the other branches.
  const other = { ...plan, tokens: null, platforms: [...plan.platforms, { id: "other-os", name: "Other OS" }] };
  const read = new Set([plan, other].flatMap((given) => reads(given, (spied) => buildFacts(product, spied))));
  const list = [...SITE_FIELDS].sort();
  assert.deepEqual([...read].sort(), list, "the code that builds the facts reads another set of fields");
  assert.deepEqual(declaredFields(), list, "the Plan type in scripts/facts.mjs names another set of fields");
});

test("the plan a site writes holds only listed fields and its mark, each under the app plan's own rule", () => {
  const { plan } = resolveInputs(alone);
  assert.deepEqual(unlisted(plan), ["written_by"]);
  assert.deepEqual(problems(plan, sitePlanSchema(planSchema)), []);
  // It is not an app's plan, and the app plan's schema says so.
  assert.ok(problems(plan, planSchema).some((line) => line.includes("unknown key: written_by")));
  const refused = (/** @type {object} */ change, /** @type {string} */ expected) =>
    refuses(() => checkInputs(alone, { ...plan, ...change }), expected);
  refused({ product: { ...plan.product, status: "soon" } }, "product.status must be one of");
  refused({ platforms: [{ id: "IOS", name: "iOS" }] }, "platforms[0].id does not match");
  refused({ template_version: "next" }, "template_version does not match");
  refused({ identity: { id: "calm-precise" } }, "unknown key: identity");
  refused({ product_digest: "0".repeat(64) }, "plan.json was written from another product.json");
  // The same rules accept the listed fields of a plan app-workshop wrote.
  const app = readJson(join(EVERY_FIELD, "plan.json"));
  assert.deepEqual(problems({ .../** @type {object} */ (only(app)), written_by: SITE_WRITER }, sitePlanSchema(planSchema)), []);
  // Each platform the product schema allows has its name.
  const allowed = readJson(join(ROOT, SCHEMAS["product.json"])).properties.platforms.items.enum;
  assert.deepEqual(Object.keys(PLATFORM_NAMES).sort(), [...allowed].sort());
});

/** The parts of an app-workshop plan that a site never reads. */
const APP_ONLY = [
  "capabilities", "decisions", "entitlements", "frameworks", "gates", "identity", "info_plist", "legal_pages[].required",
  "legal_pages[].when", "modules", "plan_version", "privacy.collected[].category", "privacy.collected[].declared_by",
  "privacy.collected[].in_app_manifest", "privacy.collected[].manifest_key", "privacy.collected[].notes",
  "privacy.collected[].purposes[].id", "privacy.collected[].purposes[].manifest_key", "privacy.third_parties[].modules",
  "product.bundle_id", "sensors[].framework", "sensors[].reads", "sensors[].symbol", "sensors[].usage_key", "targets", "tests", "type",
];

/** The facts of one product from two plans. `plan_template_version` names who wrote the plan's shape, not the product. */
function sameFacts(/** @type {SiteProduct} */ product, /** @type {Plan} */ app) {
  checkInputs(product, app);
  const facts = (/** @type {Plan} */ plan) => ({ ...buildFacts(product, plan), plan_template_version: null });
  assert.deepEqual(facts(resolveInputs(product).plan), facts(app));
}

test("app-workshop's plan and the site's give one product the same facts, and the site leaves out the rest by name", (t) => {
  /** @type {Plan} app-workshop's resolver wrote this from the fixture's product.json */
  const app = readJson(join(SITE_ONLY, "app-plan.json"));
  sameFacts(alone, app);
  assert.deepEqual(unlisted(readJson(join(EVERY_FIELD, "plan.json"))), APP_ONLY);
  const source = process.env.APP_WORKSHOP;
  if (!source) return t.diagnostic("APP_WORKSHOP is not set: the plan was not resolved again by app-workshop itself.");
  const variants = [alone, smallest,
    { ...alone, site: { world: true, home: /** @type {const} */ ("place") } },
    { ...smallest, product: { ...smallest.product, status: /** @type {const} */ ("released") }, links: { app_store: "https://apps.apple.test/app/1" } },
    { ...smallest, platforms: ["ios", "ipados", "macos", "watchos", "visionos"], modules: ["mascot"] },
  ];
  for (const product of variants) {
    const dir = spec(product);
    /** @type {import("node:child_process").SpawnSyncReturns<string>} */
    const ran = spawnSync("python3", ["-B", join(source, "tooling/scaffold.py"), "plan", "--config", join(dir, "product.json"), "--output", join(dir, "app-plan.json")], { encoding: "utf8" });
    assert.equal(ran.status, 0, ran.stdout + ran.stderr);
    sameFacts(product, readJson(join(dir, "app-plan.json")));
  }
});

test("a fact the pages always state is never guessed: the product is refused with what to do", () => {
  const without = (/** @type {keyof SiteProduct} */ key) => Object.fromEntries(Object.entries(smallest).filter(([name]) => name !== key));
  /** @type {[object, string][]} */
  const cases = [
    [{ ...smallest, product: { name: "Small", slug: "small" } }, "Add product.status"],
    [without("data"), 'Add "data": []'],
    [{ ...smallest, data: [{ type: "email-address", purposes: ["app-functionality"], linked: true, tracking: false }] }, "data lists what the app collects"],
    [without("sensors"), 'Add "sensors": {}'],
    [{ ...smallest, sensors: { camera: "Takes the photo you attach." } }, "sensors turns sensors on"],
    [{ ...smallest, modules: ["commerce"] }, "modules names parts of an app (commerce)"],
    [{ ...smallest, options: { commerce: "revenuecat" } }, "options picks a provider"],
    [{ ...smallest, first_run: [{ id: "name", kind: "text", title: "What should we call you?" }] }, "first_run asks questions"],
    [{ ...smallest, philosophy: { experience: "A quiet room.", feel: ["calm"] } }, "philosophy is read by app-workshop"],
    [{ ...smallest, checks_off: [{ id: "touch-target", why: "A control that is small on purpose." }] }, "checks_off is read by app-workshop"],
    [{ ...smallest, sketch: { document: "Small.sketch" } }, "sketch is read by app-workshop"],
    [{ ...smallest, design: readJson(join(EVERY_FIELD, "product.json")).design }, "design picks a color and tokens is absent"],
    [{ ...smallest, site: { home: "place" } }, "Set site.world to true"],
  ];
  assert.deepEqual(needsApp(smallest), []);
  for (const [product, reason] of cases) {
    refuses(() => resolveInputs(product), reason);
    const out = join(folder(), "site");
    const ran = cli(["generate", "--product", join(spec(product), "product.json"), "--output", out]);
    assert.equal(ran.status, 1, ran.stdout);
    assert.ok(ran.stderr.includes(reason), ran.stderr);
    assert.ok(!existsSync(out), "a refused product still wrote a site");
  }
  // A field present and empty says nothing, so it is not refused.
  const widen = (/** @type {object} */ product) => /** @type {SiteProduct} */ (product);
  assert.deepEqual(needsApp(widen({ ...smallest, options: {}, first_run: [], checks_off: [] })), []);
  // A field the product schema gains later is refused until someone decides, here, what a site alone does with it.
  const later = needsApp(widen({ ...smallest, next_field: { anything: 1 } }));
  assert.equal(later.length, 1);
  assert.match(String(later[0]), /^next_field is read by app-workshop/);
  // The product schema's own fields are each decided: understood, or refused with a reason.
  const schema = readJson(join(ROOT, SCHEMAS["product.json"]));
  for (const key of Object.keys(schema.properties)) {
    assert.ok(SITE_SPEC_FIELDS.includes(key) || key in REFUSED_WITH, `decide what a site alone does with product.json's ${key}: add it to SITE_SPEC_FIELDS, or say why it is refused`);
  }
  // The product schema still comes first, so a wrong product is named as one.
  refuses(() => resolveInputs({ ...smallest, platforms: [] }), "platforms needs at least 1 item");
  // The mascot is part of the site.
  assert.deepEqual(needsApp({ ...smallest, modules: ["mascot"] }), []);
});

test("app-workshop's plan wins wherever there is one", () => {
  const app = () => ({ product: readJson(join(EVERY_FIELD, "product.json")), plan: readJson(join(EVERY_FIELD, "plan.json")) });
  const lone = spec(app().product);
  const site = join(folder(), "site");
  generate(app(), site);

  // Update with product.json alone keeps the app's plan the site holds.
  let before = snapshot(site);
  const kept = cli(["update", "--project", site, "--product", join(lone, "product.json"), "--apply"]);
  assert.equal(kept.status, 0, kept.stderr);
  assert.ok(kept.stdout.includes("Plan: app-workshop's, from "), kept.stdout);
  assert.equal(readJson(join(site, "plan.json")).written_by, undefined);
  assert.deepEqual(changed(before, snapshot(site)).filter((path) => path !== "product.json"), []);

  // A changed product needs the app's plan again, and nothing is written without it.
  before = snapshot(site);
  const changedSpec = app().product;
  changedSpec.product.one_line = "Another line.";
  const stale = cli(["update", "--project", site, "--product", join(spec(changedSpec), "product.json"), "--apply"]);
  assert.equal(stale.status, 1);
  assert.ok(stale.stderr.includes("plan.json was resolved from a different product.json"), stale.stderr);
  assert.deepEqual(snapshot(site), before);

  // A plan the site wrote never takes the place of app-workshop's, even when passed by hand.
  const held = join(folder(), "site");
  generate({ product: structuredClone(alone), plan: readJson(join(SITE_ONLY, "app-plan.json")) }, held);
  before = snapshot(held);
  refuses(() => update(held, { apply: true, given: resolveInputs(alone) }), "This site holds app-workshop's plan");
  assert.deepEqual(snapshot(held), before);

  // An app plan beside product.json is used, and a stale one refuses instead of being replaced.
  const beside = spec(changedSpec);
  mkdirSync(join(beside, "resources"));
  cpSync(join(EVERY_FIELD, "plan.json"), join(beside, "resources/plan.json"));
  const out = join(folder(), "site");
  const refused = cli(["generate", "--product", join(beside, "product.json"), "--output", out]);
  assert.equal(refused.status, 1);
  assert.ok(refused.stderr.includes("plan.json was resolved from a different product.json"), refused.stderr);
  assert.ok(!existsSync(out));
  assert.equal(loadInputs(join(EVERY_FIELD, "product.json")).plan.product_digest, app().plan.product_digest);

  // A plan the site wrote beside product.json is derived from it again.
  const derived = spec(smallest);
  writeFileSync(join(derived, "plan.json"), JSON.stringify(resolveInputs(alone).plan));
  assert.equal(loadInputs(join(derived, "product.json")).plan.product_digest, digest(smallest));

  // Adopt keeps the app's plan of the folder it adopts, wherever product.json comes from.
  const copied = spec(app().product);
  writeFileSync(join(copied, "plan.json"), JSON.stringify(app().plan, null, 2) + "\n");
  const adopted = cli(["adopt", "--product", join(spec(app().product), "product.json"), "--project", copied]);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.ok(adopted.stdout.includes("Plan: app-workshop's, from "), adopted.stdout);
  assert.equal(readJson(join(copied, "plan.json")).written_by, undefined);
});

test("a change to product.json in a site with no app reaches its facts with one update", () => {
  const site = join(folder(), "site");
  generate(resolveInputs(smallest), site);
  assert.deepEqual(update(site), { add: [], update: [], conflict: [], retired: [], diffs: [], facts_changed: false, late: [], resumed: false });

  // The builder edits their product.json in the site, formatted their own way.
  const edited = { ...smallest, product: { ...smallest.product, one_line: "A line of my own." } };
  writeFileSync(join(site, "product.json"), JSON.stringify(edited, null, 4) + "\n");
  const bytes = readFileSync(join(site, "product.json"), "utf8");
  const dry = update(site);
  assert.deepEqual(dry.update.sort(), ["plan.json", "src/data/facts.json"]);
  update(site, { apply: true });
  assert.equal(readJson(join(site, "src/data/facts.json")).product.one_line, "A line of my own.");
  assert.equal(readFileSync(join(site, "product.json"), "utf8"), bytes, "update rewrote the builder's product.json");
  assert.deepEqual(check(site), []);

  // An edit that only app-workshop can answer is refused, and nothing is written.
  writeFileSync(join(site, "product.json"), JSON.stringify({ ...smallest, modules: ["commerce"] }));
  const before = snapshot(site);
  refuses(() => update(site, { apply: true }), "modules names parts of an app");
  assert.deepEqual(snapshot(site), before);
});

test("moving a site with no app to a product with an app is one command and keeps the builder's pages", () => {
  const site = join(folder(), "site");
  const made = make(["generate", `PRODUCT=${join(spec(smallest), "product.json")}`, `OUTPUT=${site}`]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.ok(made.stdout.includes("Plan: written by this site"), made.stdout);
  const edited = ["world.md", "src/pages/index.astro", "src/pages/privacy.astro", "src/components/hero/AppDemo.tsx"];
  for (const path of edited) writeFileSync(join(site, path), readFileSync(join(site, path), "utf8") + "\n<!-- mine -->\n");

  // The app as app-workshop lays it out: product.json, and its plan under resources/.
  const app = folder();
  mkdirSync(join(app, "resources"));
  cpSync(join(EVERY_FIELD, "product.json"), join(app, "product.json"));
  cpSync(join(EVERY_FIELD, "plan.json"), join(app, "resources/plan.json"));
  const before = snapshot(site);
  const moved = make(["update", `PROJECT=${site}`, `PRODUCT=${join(app, "product.json")}`, "APPLY=1"]);
  assert.equal(moved.status, 0, moved.stdout + moved.stderr);
  assert.ok(moved.stdout.includes("Plan: app-workshop's, from "), moved.stdout);
  assert.ok(moved.stdout.includes("0 conflict(s)"), moved.stdout);
  const after = snapshot(site);
  const owned = new Set(readJson(join(site, MANIFEST)).unmanaged);
  assert.deepEqual(changed(before, after).filter((path) => owned.has(path)), [], "the move changed a file the builder owns");
  for (const path of edited) assert.equal(after[path], before[path], path);
  assert.equal(readJson(join(site, "plan.json")).written_by, undefined);
  assert.deepEqual(readJson(join(site, "src/data/facts.json")).privacy.third_parties.map((/** @type {{ name: string }} */ party) => party.name), ["RevenueCat"]);
  assert.ok(existsSync(join(site, "legal/TERMS-OF-USE.md")));
  assert.deepEqual(check(site), []);
});

test("make hands the fixture's plan to no product but its own", () => {
  const printed = make(["-n", "generate", "PRODUCT=mine.json", "OUTPUT=mine"]);
  assert.equal(printed.status, 0, printed.stderr);
  assert.ok(!printed.stdout.includes("--plan"), printed.stdout);
  assert.ok(make(["-n", "generate", "PRODUCT=a.json", "PLAN=b.json", "OUTPUT=c"]).stdout.includes('--plan "b.json"'));
  const updated = make(["-n", "update", "PROJECT=p", "PRODUCT=mine.json"]);
  assert.ok(updated.stdout.includes('--product "mine.json"') && !updated.stdout.includes("--plan"), updated.stdout);
  const site = make(["-n", "site", "PRODUCT=mine.json", "OUTPUT=mine"]);
  assert.equal(site.status, 0, site.stderr);
  assert.match(site.stdout, /generate --product "mine\.json" +--output "mine"\ncd "mine" && npm ci && make verify/);
});

test("the README's quick start makes a site with no app, from the product it shows", () => {
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  const start = readme.match(/^## Quick start\n([\s\S]*?)(?=^## )/m)?.[1];
  assert.ok(start, "the README has no '## Quick start' section");
  const shown = start.match(/```json\n([\s\S]*?)```/)?.[1];
  assert.ok(shown, "the quick start shows no product.json");
  assert.deepEqual(needsApp(JSON.parse(shown)), []);
  resolveInputs(JSON.parse(shown));
  const command = start.indexOf("make site PRODUCT=");
  // A fresh clone has no packages, and the first command a newcomer typed failed without them.
  const install = start.indexOf("npm ci");
  assert.ok(install >= 0 && install < command, "the quick start makes a site before it installs the workshop's packages");
  assert.ok(command >= 0 && (start.indexOf("app-workshop") < 0 || command < start.indexOf("app-workshop")),
    "the quick start does not lead with the site alone");
});

test("a site made from the smallest product passes make verify, and states only what product.json says", { timeout: 300_000 }, () => {
  // Inside the repository, so the site resolves the workshop's installed packages.
  const home = join(ROOT, "dist-site");
  mkdirSync(home, { recursive: true });
  const root = join(mkdtempSync(join(home, "site-only-")), "site");
  test.after(() => rmSync(join(root, ".."), { recursive: true, force: true }));
  const made = make(["generate", `PRODUCT=${join(spec(smallest), "product.json")}`, `OUTPUT=${root}`]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  cpSync(join(ROOT, "node_modules"), join(root, "node_modules"), { recursive: true, verbatimSymlinks: true });
  const verified = spawnSync("make", ["verify"], { cwd: root, encoding: "utf8", env: clean(), timeout: 280_000 });
  assert.equal(verified.status, 0, [verified.error, verified.stdout, verified.stderr].filter(Boolean).join("\n"));
  assert.match(verified.stdout, /^# pass [1-9]/m);
  assert.match(verified.stdout, /^# fail 0$/m);

  const text = (/** @type {string} */ page) => readFileSync(join(root, "dist", page), "utf8")
    .replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const [front, support, privacy] = ["index.html", "support/index.html", "privacy/index.html"].map(text);
  // What product.json states.
  assert.ok(front.includes("Runs on iPhone and Mac."), front);
  assert.ok(front.includes("In development. Not on the App Store yet."));
  assert.ok(front.includes("Reads no sensor.") && front.includes("Collects nothing."));
  assert.ok(privacy.includes("The app collects nothing."));
  // What it does not state stays off: no link to a store, no address, no other device, and no price.
  assert.ok(!front.includes("Get it on the App Store"), "a store link with no address");
  assert.ok(support.includes("No support address is set yet."));
  for (const page of [front, support, privacy]) {
    assert.doesNotMatch(page, /iPad|Apple Watch|Vision Pro|Apple TV/);
    assert.doesNotMatch(page, /[$€£¥] ?\d/);
  }
  // The example's demo draws an app on an iPhone. It is the workshop's example, so the site cannot publish with it.
  assert.ok(publishProblems(root).some((line) => line.startsWith("src/components/hero/AppDemo.tsx")));
});
