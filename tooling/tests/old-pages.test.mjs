// A site made by v0.2.1 keeps the pages it was given: update never writes them, because they are the
// site's. Those pages read `privacy.collected` and call every item in it collected. The facts file is
// the workshop's, so an update does change it, and `privacy.collected` now holds only what leaves the
// device. This test builds the two pages of v0.2.1 (the fixtures, saved with
// `git show v0.2.1:src/pages/privacy.astro` and `git show v0.2.1:src/components/home/PageHome.astro`)
// on facts with one item of each kind, and checks that they say nothing false.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readJson, ROOT } from "../lib/inputs.mjs";
import { generate } from "../lib/manifest.mjs";

const FIXTURE = join(ROOT, "tooling/tests/fixtures");
const product = readJson(join(FIXTURE, "every-field/product.json"));
const plan = readJson(join(FIXTURE, "every-field/plan.json"));

test("the pages of v0.2.1 on today's facts never call data that stays on the device collected", { timeout: 240_000 }, () => {
  // Inside the repository, so the site resolves the workshop's installed packages.
  const home = join(ROOT, "dist-site");
  mkdirSync(home, { recursive: true });
  const parent = mkdtempSync(join(home, "old-pages-"));
  test.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, "site");

  const given = { product: structuredClone(product), plan: structuredClone(plan) };
  const [first] = given.plan.privacy.collected;
  given.plan.privacy.collected = [
    { ...first, type: "purchase-history", label: "Purchase history", linked: true, tracking: false, purposes: [{ ...first.purposes[0], label: "App functionality" }] },
    { ...first, type: "other-user-content", label: "Reading history", linked: false, tracking: false, device_only: true, purposes: [{ ...first.purposes[0], label: "App functionality" }] },
  ];
  generate(given, root);
  copyFileSync(join(FIXTURE, "v0.2.1-pages/privacy.astro.txt"), join(root, "src/pages/privacy.astro"));
  copyFileSync(join(FIXTURE, "v0.2.1-pages/PageHome.astro.txt"), join(root, "src/components/home/PageHome.astro"));

  // A nested `node --test` reports to its parent and always exits 0 unless this variable is cleared.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const built = spawnSync("npx", ["astro", "build"], { cwd: root, encoding: "utf8", env });
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);

  const words = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const privacy = words(readFileSync(join(root, "dist/privacy/index.html"), "utf8"));
  assert.match(privacy, /Purchase history Used for app functionality\. Linked to you\./, "the item that leaves the device is still listed");
  assert.ok(!privacy.includes("Reading history"), "the v0.2.1 privacy page lists data that stays on the device as collected");
  const [, tabs = ""] = /data-view="privacy"[^>]*>([\s\S]*?)<\/div>/.exec(readFileSync(join(root, "dist/index.html"), "utf8")) ?? [];
  assert.match(words(tabs), /Collects purchase history\./);
  assert.ok(!/reading history/i.test(words(tabs)), "the v0.2.1 home page says the app collects data that stays on the device");
});
