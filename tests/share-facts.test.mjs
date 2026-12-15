// What a link and a search engine are told about the site is worked out in scripts/share.mjs, from the
// facts and the site's final address, and from nothing else. These tests hold each rule in that file.
// tests/share.test.mjs reads the same rules back from built pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALT_LIMIT, appStoreId, jsonForScript, operatingSystems, robotsTxt, shareAlt, siteAddress, sitemapXml, structuredData, svgSize,
} from "../scripts/share.mjs";

test("the site's address is a bare https origin, or the reason it is not one", () => {
  assert.deepEqual(siteAddress("https://example.org"), { url: "https://example.org", problem: null });
  assert.deepEqual(siteAddress("https://example.org/"), { url: "https://example.org", problem: null });
  assert.equal(siteAddress(undefined).url, null);
  assert.match(String(siteAddress(undefined).problem), /SITE is not set/);
  assert.match(String(siteAddress("").problem), /SITE is not set/);
  assert.match(String(siteAddress("not a url").problem), /not an address/);
  assert.match(String(siteAddress("http://example.org").problem), /https/);
  assert.match(String(siteAddress("https://example.org/blog").problem), /BASE/, "a path belongs in BASE");
  for (const here of ["https://localhost:4321", "https://127.0.0.1", "https://[::1]", "https://mac.local"]) {
    assert.match(String(siteAddress(here).problem), /this machine/, here);
    assert.equal(siteAddress(here).url, null, here);
  }
});

test("an App Store id comes only from the digits after id in the link's path", () => {
  assert.equal(appStoreId("https://apps.apple.com/us/app/example/id1234567890"), "1234567890");
  assert.equal(appStoreId("https://apps.apple.com/us/app/example/id1234567890?mt=8"), "1234567890");
  assert.equal(appStoreId("https://apps.apple.com/app/id42/"), "42");
  assert.equal(appStoreId("https://apps.apple.com/us/app/example"), null);
  assert.equal(appStoreId("https://apps.apple.com/us/developer/example/id99"), "99", "a developer page also ends in an id, and the link is the owner's to get right");
  assert.equal(appStoreId("https://example.com/?id=123"), null, "a query is not a path");
  assert.equal(appStoreId("https://example.com/hid123"), null);
  assert.equal(appStoreId("https://example.com/idabc"), null);
  assert.equal(appStoreId(undefined), null);
  assert.equal(appStoreId("not a url"), null);
});

test("an App Store id comes only from an https link on apps.apple.com or the older itunes.apple.com", () => {
  assert.equal(appStoreId("https://itunes.apple.com/us/app/example/id1234567890"), "1234567890");
  assert.equal(appStoreId("https://itunes.apple.com/app/id42"), "42");
  assert.equal(appStoreId("https://APPS.APPLE.COM/app/id42"), "42", "a host is not case sensitive");
  for (const link of [
    "https://example.com/us/app/example/id1234567890",
    "https://store.example/id1",
    "http://apps.apple.com/us/app/example/id1234567890",
    "https://apps.apple.com.store.example/us/app/example/id1234567890",
    "https://apps.apple.com@store.example/us/app/example/id1234567890",
    "https://store.example/apps.apple.com/id1",
    "https://apps.apple.com:8443/us/app/example/id1234567890",
    "https://someone:secret@apps.apple.com/us/app/example/id1234567890",
    "https://someone@apps.apple.com/us/app/example/id1234567890",
    "https://music.apple.com/us/app/example/id1234567890",
    "https://geo.itunes.apple.com/us/app/example/id1234567890",
    "https://apple.com/us/app/example/id1234567890",
    "ftp://apps.apple.com/id1",
    "itms-apps://apps.apple.com/app/id1",
  ]) assert.equal(appStoreId(link), null, link);
});

test("the picture's alt text names the product and its line, and never passes the limit X sets", () => {
  assert.equal(shareAlt("Example", "A starting point for small, quiet sites."), "Example. A starting point for small, quiet sites.");
  const long = shareAlt("Name", "word ".repeat(200));
  assert.ok([...long].length <= ALT_LIMIT, `${[...long].length} characters`);
  assert.ok(long.startsWith("Name. word"), "the name survives the cut");
});

test("an operating system is named only for a platform the facts list", () => {
  assert.deepEqual(operatingSystems([]), []);
  assert.deepEqual(operatingSystems([{ id: "ios", device: "iPhone" }, { id: "macos", device: "Mac" }]), ["iOS", "macOS"]);
  assert.deepEqual(operatingSystems([{ id: "unknown", device: "Toaster" }]), ["Toaster"], "an id with no name here keeps the facts' own word");
});

const product = { name: "Example", slug: "example", one_line: "A line.", status: "released", status_line: "", publisher: "" };

test("structured data holds only what the facts hold", () => {
  const bare = structuredData({ product: { ...product, status: null }, platforms: [], links: {}, url: null });
  assert.deepEqual(bare, { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Example", description: "A line." });
  const full = structuredData({
    product, platforms: [{ id: "ios", device: "iPhone" }], links: { app_store: "https://apps.apple.com/us/app/e/id1" }, url: "https://example.org/",
  });
  assert.deepEqual(full, {
    "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Example", description: "A line.",
    url: "https://example.org/", operatingSystem: "iOS", installUrl: "https://apps.apple.com/us/app/e/id1",
  });
  for (const key of ["offers", "aggregateRating", "review", "applicationCategory"]) assert.ok(!(key in full), `${key} is a claim the facts cannot back`);
});

test("an install link is stated only once the app is released", () => {
  const links = { app_store: "https://apps.apple.com/us/app/e/id1" };
  for (const status of ["in-development", "testflight", null]) {
    assert.ok(!("installUrl" in structuredData({ product: { ...product, status }, platforms: [], links, url: null })), String(status));
  }
  assert.ok(!("installUrl" in structuredData({ product, platforms: [], links: {}, url: null })), "released with no link");
});

test("JSON placed in a script cannot close the script or break the line", () => {
  const text = jsonForScript({ name: 'Tom\'s "Quick" <Notes> & Co </script><script>alert(1)</script>\u2028' });
  assert.ok(!/[<>&\u2028\u2029]/.test(text), text);
  assert.equal(JSON.parse(text).name, 'Tom\'s "Quick" <Notes> & Co </script><script>alert(1)</script>\u2028');
});

test("the sitemap is UTF-8 XML with each address escaped", () => {
  const xml = sitemapXml(["https://example.org/", "https://example.org/notes/a&b/", "https://example.org/q?x=1&y='2'"]);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'));
  assert.ok(xml.includes("<loc>https://example.org/notes/a&amp;b/</loc>"));
  assert.ok(xml.includes("<loc>https://example.org/q?x=1&amp;y=&apos;2&apos;</loc>"));
  assert.ok(xml.endsWith("</urlset>\n"));
  assert.throws(() => sitemapXml(["https://example.org/" + "a".repeat(2048)]), /2,048/);
  assert.throws(() => sitemapXml(["/relative/"]), /absolute/);
  assert.throws(() => sitemapXml(Array.from({ length: 50_001 }, (_, i) => `https://example.org/${i}`)), /50,000/);
});

test("robots.txt allows every page and names the sitemap", () => {
  assert.equal(robotsTxt("https://example.org/sitemap.xml"), "User-agent: *\nAllow: /\n\nSitemap: https://example.org/sitemap.xml\n");
});

test("an SVG's size comes from its viewBox, or else its width and height", () => {
  assert.deepEqual(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 119.66 40"><path/></svg>'), { width: 119.66, height: 40 });
  assert.deepEqual(svgSize("<svg viewBox='0,0,120,40'/>"), { width: 120, height: 40 });
  assert.deepEqual(svgSize('<svg width="120px" height="40px"></svg>'), { width: 120, height: 40 });
  assert.deepEqual(svgSize('<svg viewBox="0 0 0 40" width="60" height="20"/>'), { width: 60, height: 20 }, "an empty viewBox falls back to the size");
  assert.equal(svgSize('<svg width="120"/>'), null);
  assert.equal(svgSize("<rect/>"), null);
});

test("a product with no one-line description says its name alone, with no empty description", () => {
  assert.equal(shareAlt("Example", ""), "Example");
  assert.equal(shareAlt("Example", "  "), "Example");
  const data = structuredData({ product: { ...product, name: "Example", one_line: "", status: null }, platforms: [], links: {}, url: null });
  assert.deepEqual(data, { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Example" });
});
