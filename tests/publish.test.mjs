// `make publish-check` names what a site still lacks before it goes live. These cases are the lacks that
// concern a link and a search engine: the site's address, the App Store id and badge, and the share picture.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { shareSettings } from "../scripts/outputs.mjs";
import { decodeProblems, problems } from "../scripts/publish.mjs";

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

test("a link with an id that is not Apple's store is named, with the two hosts that are", () => {
  for (const link of ["https://store.example/us/app/product/id1234567890", "http://apps.apple.com/us/app/product/id1234567890", "https://apps.apple.com.store.example/app/id1"]) {
    const found = problems(site({ links: { app_store: link } }), READY);
    assert.equal(found.length, 1, link);
    assert.ok(found[0].includes(link), `it names the link: ${found[0]}`);
    assert.match(found[0], /links\.app_store/);
    assert.match(found[0], /https/);
    assert.match(found[0], /apps\.apple\.com/);
    assert.match(found[0], /itunes\.apple\.com/);
  }
  assert.deepEqual(problems(site({ links: { app_store: "https://itunes.apple.com/us/app/product/id1234567890" } }), READY), []);
  const noId = problems(site({ links: { app_store: "https://apps.apple.com/us/app/product" } }), READY);
  assert.match(noId[0], /ends in id and digits/, "an Apple link with no id is still told it needs one");
  const badge = problems(site({}, { "public/app-store-badge.svg": '<svg viewBox="0 0 120 40"/>', "src/data/facts.json": JSON.stringify({ product: { status: "in-development" }, links: { app_store: "https://store.example/app/id1" } }) }), READY);
  assert.ok(badge.some((line) => /public\/app-store-badge\.svg is there/.test(line)), "a badge beside a link that is not Apple's is hidden, and the line says so");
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

/** A 2:1 picture of noise, so that a cut through it leaves a whole header and too few pixels. */
const noisy = () => sharp(randomBytes(1200 * 600 * 3), { raw: { width: 1200, height: 600, channels: 3 } }).png().toBuffer();

test("the builder's own share picture is decoded whole, and one cut short is named with the reason", async () => {
  const whole = await noisy();
  const cut = whole.subarray(0, Math.floor(whole.length * 0.6));
  assert.deepEqual(problems(site({}, { "public/share.png": cut }), READY), [], "its header says 1200 by 600, so the header checks alone pass it");
  assert.deepEqual(await decodeProblems(site({}, { "public/share.png": whole })), []);
  assert.deepEqual(await decodeProblems(site({})), [], "no picture, nothing to decode");
  assert.deepEqual(await decodeProblems(site({}, { "public/share.png": Buffer.from("GIF89a") })), [], "a file that is not a PNG is named by the header check");
  const found = await decodeProblems(site({}, { "public/share.png": cut }));
  assert.equal(found.length, 1, found.join("\n"));
  assert.match(found[0], /^public\/share\.png is cut short or damaged: [^.\s][^.]*\. X and Messages/, "it gives sharp's reason");
  const flipped = Buffer.from(whole);
  for (let at = 5000; at < 5200; at += 1) flipped[at] ^= 0xff;
  assert.equal((await decodeProblems(site({}, { "public/share.png": flipped }))).length, 1, "bytes changed in the middle");
});

test("make publish-check fails on a picture cut short, and passes the same picture whole", async () => {
  const whole = await noisy();
  const publish = (/** @type {Buffer} */ bytes) => spawnSync(process.execPath, [join(process.cwd(), "scripts/publish.mjs")], { cwd: site({}, { "public/share.png": bytes }), encoding: "utf8", env: { ...process.env, SITE: "https://product.test" } });
  const ok = publish(whole);
  assert.equal(ok.status, 0, ok.stderr + ok.stdout);
  const bad = publish(whole.subarray(0, Math.floor(whole.length * 0.6)));
  assert.equal(bad.status, 1, bad.stdout);
  assert.match(bad.stderr, /public\/share\.png is cut short or damaged/);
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

/** A built page that names an address twice, as the build does. */
const built = (/** @type {string} */ canonical, /** @type {string} */ ogUrl = canonical) => `<html><head><link rel="canonical" href="${canonical}"><meta property="og:url" content="${ogUrl}"></head></html>`;
const sitemap = (/** @type {string[]} */ ...locs) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs.map((loc) => `<url><loc>${loc}</loc></url>\n`).join("")}</urlset>\n`;

test("a build that matches SITE and the base has nothing to say, at the top and under a base path", () => {
  const top = site({}, { "dist/index.html": built("https://product.test/"), "dist/notes/index.html": built("https://product.test/notes/"), "dist/404.html": "<html></html>", "dist/sitemap.xml": sitemap("https://product.test/", "https://product.test/notes/"), "dist/robots.txt": "User-agent: *\nAllow: /\n\nSitemap: https://product.test/sitemap.xml\n" });
  assert.deepEqual(problems(top, READY), []);
  const under = site({}, { "dist/index.html": built("https://product.test/docs/"), "dist/notes/index.html": built("https://product.test/docs/notes/"), "dist/sitemap.xml": sitemap("https://product.test/docs/", "https://product.test/docs/notes/") });
  assert.deepEqual(problems(under, { ...READY, BASE: "/docs" }), []);
  assert.deepEqual(problems(under, { ...READY, BASE: "/docs/" }), []);
});

test("a build made for another address is named with both addresses, in the canonical link, og:url, and any page", () => {
  const other = problems(site({}, { "dist/index.html": built("https://old.test/") }), READY);
  assert.equal(other.length, 1, other.join("\n"));
  assert.match(other[0], /dist\/index\.html/);
  assert.ok(other[0].includes("https://old.test/") && other[0].includes("https://product.test/"), `it names both addresses: ${other[0]}`);
  assert.match(other[0], /Build again/);
  const commented = problems(site({}, { "dist/index.html": `<!-- ${built("https://product.test/")} -->${built("https://old.test/")}` }), READY);
  assert.equal(commented.length, 1, "a tag in a comment is not the page's own");
  const og = problems(site({}, { "dist/index.html": built("https://product.test/", "https://old.test/") }), READY);
  assert.equal(og.length, 1, og.join("\n"));
  assert.match(og[0], /og:url/);
  assert.ok(og[0].includes("https://old.test/") && og[0].includes("https://product.test/"));
  const several = problems(site({}, { "dist/index.html": built("https://old.test/"), "dist/notes/index.html": built("https://old.test/notes/"), "dist/privacy/index.html": built("https://old.test/privacy/") }), READY);
  assert.equal(several.length, 1, "one line for the pages, since a build made for another address is wrong in all of them");
  assert.match(several[0], /2 more pages say the same/);
  const inner = problems(site({}, { "dist/index.html": built("https://product.test/"), "dist/notes/index.html": built("https://old.test/notes/") }), READY);
  assert.equal(inner.length, 1, inner.join("\n"));
  assert.match(inner[0], /dist\/notes\/index\.html/);
  assert.ok(inner[0].includes("https://old.test/notes/") && inner[0].includes("https://product.test/notes/"));
});

test("the page's own tags are read however they are written", () => {
  const page = (/** @type {string} */ address) => `<html><head><LINK REL='canonical' HREF='${address}'><meta content=${address} property='og:url'></head></html>`;
  assert.deepEqual(problems(site({}, { "dist/index.html": page("https://product.test/") }), READY), []);
  const other = problems(site({}, { "dist/index.html": page("https://old.test/") }), READY);
  assert.equal(other.length, 1, other.join("\n"));
  assert.match(other[0], /its canonical link at https:\/\/old\.test\/ and its og:url at https:\/\/old\.test\//);
  const twice = problems(site({}, { "dist/index.html": `${page("https://product.test/")}<link rel=canonical href=https://old.test/>` }), READY);
  assert.equal(twice.length, 1, "a second canonical link that is wrong is found behind one that is right");
  const template = `<template>${page("https://old.test/")}</template>`;
  assert.deepEqual(problems(site({}, { "dist/index.html": `${template}${page("https://product.test/")}` }), READY), [], "a template is not on the page");
  assert.match(problems(site({}, { "dist/index.html": `<template>${page("https://product.test/")}</template>` }), READY)[0], /no canonical link/);
});

test("a robots.txt that names a sitemap the build does not hold is named, and one that names a real file is not", () => {
  const robots = (/** @type {string} */ address) => `User-agent: *\nAllow: /\n\nSitemap: ${address}\n`;
  const at = (/** @type {string} */ home, /** @type {string} */ address, /** @type {string} */ base) =>
    problems(site({}, { "dist/index.html": built(home), "dist/sitemap.xml": sitemap(home), "dist/robots.txt": robots(address) }), { ...READY, BASE: base });
  assert.deepEqual(at("https://product.test/", "https://product.test/sitemap.xml", "/"), []);
  assert.deepEqual(at("https://product.test/docs/", "https://product.test/docs/sitemap.xml", "/docs/"), []);
  const stale = at("https://product.test/", "https://product.test/old/sitemap.xml", "/");
  assert.equal(stale.length, 1, stale.join("\n"));
  assert.match(stale[0], /robots\.txt names the sitemap at https:\/\/product\.test\/old\/sitemap\.xml, and dist\/ has no file there/);
  for (const line of ["  Sitemap: https://product.test/gone.xml", "\tSITEMAP : https://product.test/gone.xml", "\uFEFFsitemap:https://product.test/gone.xml"]) {
    const found = problems(site({}, { "dist/index.html": built("https://product.test/"), "dist/robots.txt": `${line}\n` }), READY);
    assert.equal(found.length, 1, JSON.stringify(line));
  }
  const folder = problems(site({}, { "dist/index.html": built("https://product.test/"), "dist/map/a.txt": "", "dist/robots.txt": robots("https://product.test/map") }), READY);
  assert.match(folder[0], /dist\/ has no file there/, "a folder is not a sitemap");
  const moved = at("https://product.test/docs/", "https://product.test/old/sitemap.xml", "/docs/");
  assert.equal(moved.length, 1, moved.join("\n"));
  assert.match(moved[0], /this site's address is https:\/\/product\.test\/docs\//);
});

test("a build made for another base path is named whichever way it differs", () => {
  const grew = problems(site({}, { "dist/index.html": built("https://product.test/") }), { ...READY, BASE: "/docs/" });
  assert.equal(grew.length, 1, grew.join("\n"));
  assert.ok(grew[0].includes("https://product.test/docs/") && grew[0].includes("https://product.test/"), grew[0]);
  const shrank = problems(site({}, { "dist/index.html": built("https://product.test/docs/") }), READY);
  assert.equal(shrank.length, 1, "a page built under /docs/ is not the page at the top, though its address starts the same way");
  assert.ok(shrank[0].includes("https://product.test/docs/"), shrank[0]);
});

test("a sitemap or robots.txt written for another address is named with both addresses", () => {
  const home = { "dist/index.html": built("https://product.test/") };
  const map = problems(site({}, { ...home, "dist/sitemap.xml": sitemap("https://old.test/", "https://product.test/notes/") }), READY);
  assert.equal(map.length, 1, map.join("\n"));
  assert.match(map[0], /dist\/sitemap\.xml/);
  assert.ok(map[0].includes("https://old.test/") && map[0].includes("https://product.test/"), map[0]);
  const base = problems(site({}, { ...home, "dist/sitemap.xml": sitemap("https://product.test/docs/") }), READY);
  assert.equal(base.length, 1, "a sitemap built under /docs/ does not list this site's home page");
  const robots = problems(site({}, { ...home, "dist/robots.txt": "User-agent: *\nAllow: /\n\nSitemap: https://old.test/sitemap.xml\n" }), READY);
  assert.equal(robots.length, 1, robots.join("\n"));
  assert.match(robots[0], /dist\/robots\.txt/);
  assert.ok(robots[0].includes("https://old.test/sitemap.xml") && robots[0].includes("https://product.test/"), robots[0]);
  assert.deepEqual(problems(site({}, { ...home, "dist/robots.txt": "User-agent: *\nAllow: /\n" }), READY), [], "a robots.txt with no sitemap line names no address");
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
