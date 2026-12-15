// `make publish-check` names what a site still lacks before it goes live. These cases are the lacks that
// concern a link and a search engine: the site's address, the App Store id and badge, and the share picture.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { shareSettings } from "../scripts/outputs.mjs";
import { problems } from "../scripts/publish.mjs";

/** @type {string[]} */
const made = [];
after(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

const ID_LINK = "https://apps.apple.com/us/app/product/id1234567890";
const READY = { SITE: "https://product.test" };

/**
 * A site folder with these facts and these files.
 * @param {{ status?: string | null, links?: Record<string, string> }} facts
 * @param {Record<string, string | Buffer>} [files]
 */
function site({ status = "in-development", links = {} }, files = {}) {
  const root = mkdtempSync(join(tmpdir(), "publish-"));
  made.push(root);
  const all = { "src/data/facts.json": JSON.stringify({ product: { status }, links }), ...files };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

/** @param {number} width @param {number} height */
const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: "#336699" } }).png().toBuffer();
const badge = '<svg viewBox="0 0 120 40"/>';

test("a site with an address, and nothing else to say, has nothing missing", () => {
  assert.deepEqual(problems(site({}), READY), []);
});

test("a missing or unusable SITE is named, with what the build leaves out", () => {
  for (const [value, words] of /** @type {const} */ ([
    [undefined, /SITE is not set/],
    ["http://product.test", /https/],
    ["https://localhost:4321", /this machine/],
    ["https://product.test/blog", /BASE/],
  ])) {
    const found = problems(site({}), { SITE: value });
    assert.equal(found.length, 1, String(value));
    assert.match(found[0], words);
    assert.match(found[0], /canonical link.*sitemap.*robots\.txt/, "it says what the build leaves out");
    assert.match(found[0], /rss\.xml/, "the notes feed takes its addresses from SITE too");
  }
});

test("an App Store link with no id is named, because Safari cannot be told which app", () => {
  const found = problems(site({ links: { app_store: "https://apps.apple.com/us/app/product" } }), READY);
  assert.equal(found.length, 1);
  assert.match(found[0], /links\.app_store/);
  assert.match(found[0], /id/);
  assert.deepEqual(problems(site({ links: { app_store: ID_LINK } }), READY), []);
});

test("a released app with no App Store link or no badge is named", () => {
  const noLink = problems(site({ status: "released" }), READY);
  assert.equal(noLink.length, 1);
  assert.match(noLink[0], /released/);
  assert.match(noLink[0], /links\.app_store/);
  const noBadge = problems(site({ status: "released", links: { app_store: ID_LINK } }), READY);
  assert.equal(noBadge.length, 1);
  assert.match(noBadge[0], /public\/app-store-badge\.svg/);
  assert.match(noBadge[0], /not transferable|non-transferable/, "it says why the workshop does not ship the badge");
  assert.deepEqual(problems(site({ status: "released", links: { app_store: ID_LINK } }, { "public/app-store-badge.svg": badge }), READY), []);
});

test("a badge file with no id behind it is named, because the page will not show it", () => {
  const found = problems(site({}, { "public/app-store-badge.svg": badge }), READY);
  assert.equal(found.length, 1);
  assert.match(found[0], /public\/app-store-badge\.svg/);
  assert.match(found[0], /links\.app_store/);
});

test("the builder's own share picture has to be a PNG at 2:1, at least 900 wide, under 5 MB", async () => {
  assert.deepEqual(problems(site({}, { "public/share.png": await picture(1200, 600) }), READY), []);
  assert.deepEqual(problems(site({}, { "public/share.png": await picture(900, 450) }), READY), []);
  const wrongShape = problems(site({}, { "public/share.png": await picture(1200, 630) }), READY);
  assert.equal(wrongShape.length, 1);
  assert.match(wrongShape[0], /2:1/);
  assert.match(wrongShape[0], /1200 by 630/);
  const narrow = problems(site({}, { "public/share.png": await picture(800, 400) }), READY);
  assert.match(narrow.join("\n"), /at least 900/);
  const notPng = problems(site({}, { "public/share.png": Buffer.from("GIF89a") }), READY);
  assert.match(notPng.join("\n"), /not a PNG/);
  const huge = problems(site({}, { "public/share.png": Buffer.concat([await picture(1200, 600), Buffer.alloc(5 * 1024 * 1024)]) }), READY);
  assert.match(huge.join("\n"), /5 MB/);
});

test("alt text for the builder's picture is held to X's limit, and named when no picture is there to describe", async () => {
  const long = problems(site({}, { "public/share.png": await picture(1200, 600), "public/share-alt.txt": "word ".repeat(100) }), READY);
  assert.equal(long.length, 1);
  assert.match(long[0], /420/);
  const orphan = problems(site({}, { "public/share-alt.txt": "A blue field." }), READY);
  assert.equal(orphan.length, 1);
  assert.match(orphan[0], /public\/share-alt\.txt/);
  assert.match(orphan[0], /public\/share\.png/);
  assert.deepEqual(problems(site({}, { "public/share.png": await picture(1200, 600), "public/share-alt.txt": "A blue field." }), READY), []);
});

test("a build made before SITE was set is named, so the pages are not published without the tags", () => {
  const stale = site({}, { "dist/index.html": "<html><head><title>x</title></head></html>" });
  const found = problems(stale, READY);
  assert.equal(found.length, 1);
  assert.match(found[0], /dist\//);
  assert.match(found[0], /Build again/);
  assert.deepEqual(problems(site({}, { "dist/index.html": '<html><head><link rel="canonical" href="https://product.test/"></head></html>' }), READY), []);
  assert.deepEqual(problems(stale, {}).filter((line) => line.includes("dist/")), [], "with no SITE there is nothing to compare, and SITE is already named");
});

test("the build uses public/share-alt.txt only beside a picture the builder supplied, and never the drawn one", async () => {
  const text = "A blue field.\n";
  assert.equal(shareSettings(site({}, { "public/share-alt.txt": text }), READY).alt, null, "the drawn picture says what the page already says");
  assert.equal(shareSettings(site({}, { "public/share.png": await picture(1200, 600), "public/share-alt.txt": text }), READY).alt, "A blue field.");
  assert.equal(shareSettings(site({}, { "public/share.png": await picture(1200, 600) }), READY).alt, null);
});

test("make publish-check ends with each check product.json turns off, whether the site is ready or not", () => {
  const off = JSON.stringify({ site: { checks_off: [{ id: "menu", why: "This site is one screen, so it has no menu." }] } });
  const publish = (/** @type {string} */ root) => {
    // One stream, so the order a person reads is the order the lines were written in.
    const ran = spawnSync("sh", ["-c", `node ${JSON.stringify(join(process.cwd(), "scripts/publish.mjs"))} 2>&1`], { cwd: root, encoding: "utf8", env: { ...process.env, SITE: "https://product.test" } });
    return { status: ran.status, lines: ran.stdout.trim().split("\n") };
  };
  const ready = publish(site({}, { "product.json": off }));
  assert.equal(ready.status, 0, ready.lines.join("\n"));
  assert.deepEqual(ready.lines.slice(-2), [
    "1 check is off in product.json, under site.checks_off. A check that is off is skipped and never counts as passed.",
    "  [off] menu: This site is one screen, so it has no menu.",
  ]);
  const unready = publish(site({ status: "released" }, { "product.json": off }));
  assert.equal(unready.status, 1);
  assert.match(unready.lines[0], /The app is released/);
  assert.equal(unready.lines.at(-1), "  [off] menu: This site is one screen, so it has no menu.");
  assert.ok(!ready.lines.join("\n").includes("Its test ran"), "publish-check ran no test, so it says nothing of one");
  assert.ok(!publish(site({})).lines.join("\n").includes("[off]"), "a site that turns nothing off lists nothing");
});
