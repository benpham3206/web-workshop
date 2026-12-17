// A site made with no app: which plan fields a site reads, the plan the site writes, what the pages
// say from it, and the move to a product with an app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, } from "../../scripts/facts.mjs";
import { problems as publishProblems } from "../../scripts/publish.mjs";
import { readJson, ROOT, } from "../lib/inputs.mjs";
import { MANIFEST, } from "../lib/manifest.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */
/** @import { SiteProduct } from "../lib/site-plan.mjs" */
/** @import { Schema } from "../lib/schema.mjs" */

const EVERY_FIELD = join(ROOT, "tooling/tests/fixtures/every-field");
// A test that builds a whole site takes minutes. `make verify` leaves it out, and `make verify ALL=1` runs it.
const slow = (/** @type {import("node:test").TestOptions} */ options) => (process.env.ALL === "1" ? options : { ...options, skip: "ALL=1 runs it: it builds a whole site" });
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


/** The paths of a value that are on no listed field, each at the first part that is not.
    @param {unknown} value @param {string} [path] @param {Set<string>} [found] */

/** A value with only its listed fields.
    @param {unknown} value @param {string} [path] @returns {unknown} */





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

test("a site made from the smallest product passes make verify, and states only what product.json says", slow({ timeout: 300_000 }), () => {
  // Inside the repository, so the site resolves the workshop's installed packages.
  const home = join(ROOT, "dist-site");
  mkdirSync(home, { recursive: true });
  const root = join(mkdtempSync(join(home, "site-only-")), "site");
  test.after(() => rmSync(join(root, ".."), { recursive: true, force: true }));
  const made = make(["generate", `PRODUCT=${join(spec(smallest), "product.json")}`, `OUTPUT=${root}`]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  cpSync(join(ROOT, "node_modules"), join(root, "node_modules"), { recursive: true, verbatimSymlinks: true });
  const verified = spawnSync("make", ["verify", "ALL=1"], { cwd: root, encoding: "utf8", env: clean(), timeout: 280_000 });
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
