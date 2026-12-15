// What a link and a search engine see in the built pages. Each case builds the site in a temporary copy
// (tests/build-variant.mjs) with its own address and facts, and reads the finished pages back through a
// browser's parser, so a name with quotes or angle brackets is checked the way a visitor's browser reads it.
// scripts/share.mjs holds the rules, and tests/share-facts.test.mjs checks them without a build.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import * as playwright from "playwright";
import sharp from "sharp";
import { pngSize } from "../scripts/share-image.mjs";
import { SHARE_MAX_BYTES, SHARE_SIZE } from "../scripts/share.mjs";
import { buildVariant } from "./build-variant.mjs";

/** @import { Browser } from "playwright" */
/** @import { Facts } from "../src/lib/facts.ts" */

const ADDRESS = "https://example.org";
const HOSTILE = `Tom's "Quick" <Notes> & Co`;
const HOSTILE_LINE = `Say "hi" to <b>notes</b> & </script><script>alert(1)</script>`;
const APP_STORE = "https://apps.apple.com/us/app/example/id1234567890";
const BADGE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>';
/** Stands for the badge Apple gives each developer. This repository holds none, so the test makes its own. */
const withBadge = { "public/app-store-badge.svg": BADGE };

/** What a builder may write by hand in public/. The build must leave both as they are. */
const OWN_ROBOTS = "User-agent: *\nDisallow: /drafts/\n";
const OWN_SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${ADDRESS}/only-this/</loc></url></urlset>\n`;

/** @type {Record<string, string>} */
const built = {};
/** @type {Browser} */
let browser;
/** Every page's folder is removed afterwards. */
before(async () => {
  browser = await playwright.chromium.launch({ channel: "chrome" }).catch(() => playwright.chromium.launch());
  // The picture a builder puts at public/share.png, with the alt text beside it.
  const own = await sharp({ create: { width: 1600, height: 800, channels: 3, background: "#336699" } }).png().toBuffer();
  // The example's facts, so the expectations below hold in a site generated from another product too. Its pages stay its own.
  built.plain = buildVariant({ env: { SITE: ADDRESS, BASE: undefined }, facts: (facts) => facts });
  built.none = buildVariant({
    env: { SITE: undefined, BASE: undefined },
    facts: (facts) => ({ ...facts, links: { app_store: "https://apps.apple.com/us/app/example" } }),
    files: withBadge,
  });
  // An id on a link that is not Apple's names no app in the App Store, so it gets no banner and no badge.
  built.foreign = buildVariant({
    env: { SITE: ADDRESS, BASE: undefined },
    facts: (facts) => ({ ...facts, links: { app_store: "https://store.example/us/app/example/id1234567890" } }),
    files: withBadge,
  });
  built.base = buildVariant({
    env: { SITE: ADDRESS, BASE: "/repo/" },
    facts: (facts) => ({ ...facts, product: { ...facts.product, status: "testflight" }, links: { app_store: APP_STORE } }),
    files: { "public/share.png": own, "public/share-alt.txt": "A blue field, drawn by the builder.\n" },
  });
  built.full = buildVariant({
    env: { SITE: ADDRESS, BASE: undefined },
    facts: (facts) => ({
      ...facts,
      product: { ...facts.product, name: HOSTILE, one_line: HOSTILE_LINE, status: "released" },
      links: { app_store: APP_STORE },
      platforms: [{ id: "ios", device: "iPhone" }, { id: "macos", device: "Mac" }],
    }),
    files: { ...withBadge, "public/robots.txt": OWN_ROBOTS, "public/sitemap.xml": OWN_SITEMAP },
  });
});
after(async () => {
  await browser?.close();
  for (const dir of Object.values(built)) rmSync(dir, { recursive: true, force: true });
});

/** @param {string} variant */
const pages = (variant) => readdirSync(join(built[variant], "dist"), { recursive: true }).map(String).filter((file) => file.endsWith(".html")).sort();
/** The address of a page's file, as a visitor types it: index.html is its folder. @param {string} file */
const addressOf = (file) => file.replace(/(?:^|\/)index\.html$/, (found) => (found.startsWith("/") ? "/" : ""));

/**
 * One page's head as the browser reads it.
 * @param {string} variant
 * @param {string} file
 */
async function head(variant, file) {
  const html = readFileSync(join(built[variant], "dist", file), "utf8");
  const page = await browser.newPage();
  await page.setContent(html);
  const read = await page.evaluate(() => ({
    title: document.title,
    meta: Object.fromEntries([...document.head.querySelectorAll("meta")].map((m) => [m.getAttribute("property") ?? m.getAttribute("name") ?? m.getAttribute("http-equiv") ?? "", m.content])),
    canonical: [...document.head.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute("href")),
    data: [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) => script.textContent ?? ""),
    badge: [...document.querySelectorAll(".colophon .store img")].map((img) => ({ alt: img.getAttribute("alt"), src: img.getAttribute("src"), width: img.getAttribute("width"), height: img.getAttribute("height") })),
    credit: document.querySelectorAll(".colophon .credit").length,
    bold: document.querySelectorAll("b").length,
    scriptTexts: [...document.querySelectorAll("script:not([type='application/ld+json'])")].map((script) => script.textContent ?? ""),
  }));
  await page.close();
  return { ...read, html };
}

const SHARE_TAGS = ["og:image", "og:image:alt", "og:url", "twitter:card"];

test("with SITE set, each page names its own address, the picture, and the picture's alt text", async () => {
  const home = await head("plain", "index.html");
  assert.equal(home.meta["og:type"], "website");
  assert.equal(home.meta["og:site_name"], "Example");
  assert.equal(home.meta["og:title"], "Example");
  assert.equal(home.meta["og:description"], "A starting point for small, quiet sites.");
  assert.deepEqual(home.canonical, [`${ADDRESS}/`]);
  assert.equal(home.meta["og:url"], `${ADDRESS}/`);
  assert.equal(home.meta["og:image"], `${ADDRESS}/share.png`);
  assert.equal(home.meta["og:image:alt"], "Example. A starting point for small, quiet sites.");
  assert.equal(home.meta["twitter:card"], "summary_large_image");
  assert.ok(!("twitter:site" in home.meta), "no X account is in the facts, so none is written");
  assert.ok(!("apple-itunes-app" in home.meta), "no App Store id");
  const inner = pages("plain").filter((file) => file !== "index.html" && file !== "404.html");
  assert.ok(inner.length, "the site has a page besides the home page and the missing-page page");
  for (const file of inner) {
    const page = await head("plain", file);
    assert.deepEqual(page.canonical, [`${ADDRESS}/${addressOf(file)}`], file);
    assert.equal(page.meta["og:url"], `${ADDRESS}/${addressOf(file)}`, file);
    assert.equal(page.meta["og:title"], page.title.split(" · ")[0], `${file}: the page's own title, without the site's name`);
    assert.equal(page.meta["og:image"], `${ADDRESS}/share.png`, file);
    assert.deepEqual(page.data, [], `${file}: the product's structured data is on the home page only`);
  }
  const notFound = await head("plain", "404.html");
  assert.deepEqual(notFound.canonical, [], "a missing page has no address of its own");
  assert.ok(!("og:url" in notFound.meta));
});

test("the drawn picture is in dist, at the size X and Messages ask for", () => {
  const file = join(built.plain, "dist/share.png");
  const bytes = readFileSync(file);
  assert.deepEqual(pngSize(bytes), SHARE_SIZE);
  assert.ok(bytes.length < SHARE_MAX_BYTES);
  assert.match(readFileSync(join(built.plain, "dist/notices.txt"), "utf8"), /share\.png\n {4}Drawn by the build from this site's name/);
});

test("the structured data states the name, the line, and the address, and nothing the facts lack", async () => {
  const { data } = await head("plain", "index.html");
  assert.equal(data.length, 1);
  assert.deepEqual(JSON.parse(data[0]), {
    "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Example", description: "A starting point for small, quiet sites.", url: `${ADDRESS}/`,
  });
});

test("the sitemap lists every page but the not-found page, and robots.txt points to it", () => {
  const sitemap = readFileSync(join(built.plain, "dist/sitemap.xml"), "utf8");
  const listed = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(listed, pages("plain").filter((file) => file !== "404.html").map((file) => `${ADDRESS}/${addressOf(file)}`));
  assert.ok(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.equal(readFileSync(join(built.plain, "dist/robots.txt"), "utf8"), `User-agent: *\nAllow: /\n\nSitemap: ${ADDRESS}/sitemap.xml\n`);
  for (const file of pages("plain")) assert.ok(!readFileSync(join(built.plain, "dist", file), "utf8").includes("localhost"), `${file} names this machine`);
  assert.ok(!sitemap.includes("localhost"));
});

test("without SITE, no page points at an address, and no sitemap, robots.txt, or picture is written", async () => {
  for (const file of pages("none")) {
    const page = await head("none", file);
    for (const tag of SHARE_TAGS) assert.ok(!(tag in page.meta), `${file} has ${tag}`);
    assert.deepEqual(page.canonical, [], file);
    assert.ok(!page.html.includes("localhost"), `${file} names this machine`);
    assert.equal(page.meta["og:type"], "website", "the tags that need no address stay");
  }
  for (const file of ["sitemap.xml", "robots.txt", "share.png"]) assert.ok(!existsSync(join(built.none, "dist", file)), `${file} was written with no SITE`);
  const home = await head("none", "index.html");
  assert.deepEqual(JSON.parse(home.data[0]), { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Example", description: "A starting point for small, quiet sites." });
});

test("under a base path the sitemap and the picture carry it, and no robots.txt is written", async () => {
  const sitemap = readFileSync(join(built.base, "dist/sitemap.xml"), "utf8");
  const listed = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(listed, pages("base").filter((file) => file !== "404.html").map((file) => `${ADDRESS}/repo/${addressOf(file)}`));
  assert.ok(!existsSync(join(built.base, "dist/robots.txt")), "robots.txt is read at the top of a host, so a site under /repo/ has none");
  const home = await head("base", "index.html");
  assert.deepEqual(home.canonical, [`${ADDRESS}/repo/`]);
  assert.equal(home.meta["og:image"], `${ADDRESS}/repo/share.png`);
});

test("a picture and alt text the builder supplies replace the drawn ones", async () => {
  const bytes = readFileSync(join(built.base, "dist/share.png"));
  assert.deepEqual(pngSize(bytes), { width: 1600, height: 800 });
  assert.equal((await sharp(bytes).stats()).channels[0].mean, 0x33, "the builder's own blue field, not a drawn picture");
  assert.equal((await head("base", "index.html")).meta["og:image:alt"], "A blue field, drawn by the builder.");
  const notices = readFileSync(join(built.base, "dist/notices.txt"), "utf8");
  assert.match(notices, /share\.png\n {4}From public\/share\.png\. License: none stated/);
});

test("a robots.txt and a sitemap the builder wrote stay as they wrote them", () => {
  assert.equal(readFileSync(join(built.full, "dist/robots.txt"), "utf8"), OWN_ROBOTS);
  assert.equal(readFileSync(join(built.full, "dist/sitemap.xml"), "utf8"), OWN_SITEMAP);
  assert.match(readFileSync(join(built.full, "dist/notices.txt"), "utf8"), /robots\.txt\n {4}From public\/robots\.txt\./, "the notices name the builder's file, not the build");
});

test("the iPhone banner names the app's id on every page, only when the link holds an id", async () => {
  for (const variant of ["base", "full"]) {
    for (const file of pages(variant)) assert.equal((await head(variant, file)).meta["apple-itunes-app"], "app-id=1234567890", `${variant} ${file}`);
  }
  for (const file of pages("plain")) assert.ok(!("apple-itunes-app" in (await head("plain", file)).meta), file);
  for (const file of pages("none")) assert.ok(!("apple-itunes-app" in (await head("none", file)).meta), `a link with no id gives no banner: ${file}`);
  for (const file of pages("foreign")) assert.ok(!("apple-itunes-app" in (await head("foreign", file)).meta), `an id on another host gives no banner: ${file}`);
});

test("the App Store badge shows only with an id and the builder's own artwork, once per page, with Apple's credit", async () => {
  for (const file of pages("full")) {
    const page = await head("full", file);
    assert.deepEqual(page.badge, [{ alt: "Download on the App Store", src: "/app-store-badge.svg", width: "120", height: "40" }], file);
    assert.equal(page.credit, 1, file);
  }
  for (const [variant, why] of [["base", "an id and no artwork"], ["none", "artwork and no id"], ["foreign", "artwork and an id on another host"], ["plain", "neither"]]) {
    for (const file of pages(variant)) {
      const page = await head(variant, file);
      assert.deepEqual([page.badge, page.credit], [[], 0], `${variant} (${why}) ${file}`);
    }
  }
});

test("an install link and the operating systems are stated once the app is released and the plan lists them", async () => {
  const full = JSON.parse((await head("full", "index.html")).data[0]);
  assert.equal(full.operatingSystem, "iOS, macOS");
  assert.equal(full.installUrl, APP_STORE);
  for (const key of ["offers", "aggregateRating", "review", "applicationCategory"]) assert.ok(!(key in full), key);
  const base = JSON.parse((await head("base", "index.html")).data[0]);
  assert.ok(!("installUrl" in base), "a build on TestFlight is not yet installable from the App Store");
});

test("a name with quotes, an ampersand, and angle brackets reaches every tag whole, and breaks nothing", async () => {
  const home = await head("full", "index.html");
  assert.equal(home.meta["og:title"], HOSTILE);
  assert.equal(home.meta["og:site_name"], HOSTILE);
  assert.equal(home.meta["og:description"], HOSTILE_LINE);
  assert.equal(home.meta["og:image:alt"], `${HOSTILE}. ${HOSTILE_LINE}`);
  assert.equal(home.meta["og:image"], `${ADDRESS}/share.png`);
  assert.equal(home.data.length, 1, "the line's </script> did not open a second script");
  const data = JSON.parse(home.data[0]);
  assert.equal(data.name, HOSTILE);
  assert.equal(data.description, HOSTILE_LINE);
  assert.ok(!/[<>]/.test(home.data[0]), "the JSON holds no raw angle bracket");
  // Astro writes a quote and an ampersand as entities in an attribute and leaves < and > as they are, which a quoted
  // attribute allows. What matters is that the browser's own parse made no element out of the line.
  const plain = await head("plain", "index.html");
  assert.equal(home.bold, plain.bold, "the line's <b> became text, so the page holds the <b> elements it always held");
  assert.ok(!home.scriptTexts.some((text) => text.includes("alert(1)")), "the line's script did not become a script");
  assert.equal(home.scriptTexts.length, plain.scriptTexts.length, "the head holds the same scripts as another product's");
  const png = readFileSync(join(built.full, "dist/share.png"));
  assert.deepEqual(pngSize(png), SHARE_SIZE);
  assert.ok(statSync(join(built.full, "dist/share.png")).size < SHARE_MAX_BYTES);
});

test("every page of every build still carries the security policy it carried before", () => {
  for (const variant of Object.keys(built)) {
    for (const file of pages(variant)) {
      const html = readFileSync(join(built[variant], "dist", file), "utf8");
      const policy = /<meta http-equiv="content-security-policy" content="([^"]*)"/i.exec(html)?.[1] ?? "";
      for (const rule of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) assert.ok(policy.includes(rule), `${variant} ${file}: lost ${rule}`);
      assert.ok(!/script-src[^;]*'unsafe-(inline|eval)'/.test(policy), `${variant} ${file}`);
      assert.ok(!/img-src[^;]*(https?:|\*)/.test(policy), `${variant} ${file}: the badge and the picture are this site's own files`);
    }
  }
});
