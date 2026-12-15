// The link check on small built sites made here, so each kind of broken link is seen to fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { problems } from "../scripts/links.mjs";

/** A dist folder that holds these pages and files. */
function built(/** @type {Record<string, string>} */ pages) {
  const dist = mkdtempSync(join(tmpdir(), "links-"));
  for (const [path, html] of Object.entries(pages)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), html);
  }
  return dist;
}

test("a built site whose links all lead somewhere has no problem", (t) => {
  const dist = built({
    "index.html": '<a href="/notes/">Notes</a><a href="#main">Skip</a><main id="main"></main><img src="/_astro/shot.png" srcset="/_astro/shot.png 1x, /_astro/shot@2x.png 2x"><a href="https://example.org/x">Out</a><a href="mailto:a@example.org">Write</a>',
    "notes/index.html": '<a href="../">Home</a><a href="/#main">Main</a><a href="/feed.xml">Feed</a>',
    "_astro/shot.png": "", "_astro/shot@2x.png": "", "feed.xml": "",
  });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), []);
});

test("a link to an id in a shadow root leads nowhere, and an address in one is the page's own", (t) => {
  const dist = built({ "index.html": '<a href="#info">Info</a><div><template shadowrootmode="open"><p id="info">Info</p><img src="/gone.png"></template></div>' });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), ["index.html: #info names no id on the page", "index.html: /gone.png leads to no page or file"]);
  // A browser turns the template into the shadow root, and reads a noscript in one as text.
  for (const root of ['<template shadowrootmode="open" id="info">', '<template shadowrootmode="open"><noscript><b id="info">Info</b></noscript>']) {
    writeFileSync(join(dist, "index.html"), `<a href="#info">Info</a><div>${root}</template></div>`);
    assert.deepEqual(problems(dist), ["index.html: #info names no id on the page"], root);
  }
});

test("a link to a page, a file, or a heading that is not there is named with its page", (t) => {
  const dist = built({
    "index.html": '<a href="/gone/">Gone</a><a href="#nowhere">Down</a><img src="/_astro/missing.png"><script type="module" src="/_astro/app.js"></script><main id="main"></main>',
    "notes/index.html": '<a href="/#absent">Up</a><a href="/index.html#main">Fine</a><img srcset="/_astro/a.png 1x, /_astro/b.png 2x">',
    "_astro/a.png": "",
  });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), [
    "index.html: /gone/ leads to no page or file",
    "index.html: #nowhere names no id on the page",
    "index.html: /_astro/missing.png leads to no page or file",
    "index.html: /_astro/app.js leads to no page or file",
    "notes/index.html: /#absent names no id on index.html",
    "notes/index.html: /_astro/b.png leads to no page or file",
  ]);
});

test("a site served under a base path finds its pages under that path", (t) => {
  const dist = built({ "index.html": '<a href="/shop/notes/">Notes</a><a href="/notes/">Outside the base</a>', "notes/index.html": "" });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist, "/shop/"), ["index.html: /notes/ is outside the site's base path /shop/"]);
});

test("code shown on a page, a comment, and a link to the top are not broken links", (t) => {
  const dist = built({
    // Markdown code keeps its quotes and turns only < and & into entities.
    "index.html": '<pre><code>&lt;a href="/admin/"&gt;</code></pre><p>Write <code>src="/nowhere.png"</code>.</p>'
      + '<!-- <a href="/old/">Old</a> --><template><a href="/later/">Later</a></template>'
      + '<a href="#top">Top</a><a href="#">Top</a><a href="/notes/#top">Notes, top</a>',
    "notes/index.html": "",
  });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), []);
});

test("raw HTML's own ways to write an address are read", (t) => {
  const dist = built({
    "index.html": "<a href='/single/'>One</a><a href=/bare/>Two</a><svg><use xlink:href=\"/sprite.svg#gone\"></use></svg>"
      + '<link rel="preload" as="image" imagesrcset="/a.png 1x, /b.png 2x"><a name="old-anchor"></a><meta name="description" content="x">'
      + '<a href="#old-anchor">Fine</a><a href="#description">A meta tag is no place to land</a>',
    "a.png": "",
  });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), [
    "index.html: /single/ leads to no page or file",
    "index.html: /bare/ leads to no page or file",
    "index.html: /sprite.svg#gone leads to no page or file",
    "index.html: /b.png leads to no page or file",
    "index.html: #description names no id on the page",
  ]);
});

test("an address that leaves dist/ or cannot be read is a problem, not a crash", (t) => {
  const outside = built({ "package.json": "{}", "dist/notes/index.html": '<a href="../../package.json">Out</a><a href="/100%/">Bad</a><a href="#50%">Bad</a>' });
  t.after(() => rmSync(outside, { recursive: true }));
  assert.deepEqual(problems(join(outside, "dist")), [
    "notes/index.html: ../../package.json leads outside the site",
    "notes/index.html: /100%/ is not an address a browser can read",
    "notes/index.html: #50% is not an address a browser can read",
  ]);
});

test("a relative address is read from the page's <base>, as a browser reads it", (t) => {
  const dist = built({
    "index.html": '<base href="/notes/"><a href="support/">Lost</a><a href="first/">Note</a><a href="#main">Lost</a><a href="/support/">Support</a><main id="main"></main>',
    "away/index.html": '<base href="https://example.org/"><a href="support/">Away</a><a href="/support/">Support</a>',
    "notes/index.html": "", "notes/first/index.html": '<base target="_blank"><a href="../">Notes</a>', "support/index.html": "",
  });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), [
    "away/index.html: support/ is read from the page's <base>, https://example.org/, which is another site",
    "index.html: support/ leads to no page or file",
    "index.html: #main names no id on notes/index.html",
  ]);
});

test("the not-found page names no address by its own place, because it is served at any path", (t) => {
  const dist = built({ "404.html": '<a href="notes/">Notes</a><a href="/notes/">Notes</a><img src="./lost.png">', "notes/index.html": "", "lost.png": "" });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), [
    "404.html: notes/ is read from the address that was not found, so start it with /",
    "404.html: ./lost.png is read from the address that was not found, so start it with /",
  ]);
});

test("only a tag holds an address, and a tag inside a code sample keeps its id", (t) => {
  const dist = built({
    "index.html": "<p>Set the src = thing and the href=other in your own page.</p><a href='/it&#39;s/'>Its</a>"
      + '<code-block><a href="/gone/">A custom element is no code sample</a></code-block>'
      + '<script>const open = "<!--";</script><a href="/missing/">After a script</a><!-- <a href="/old/">Old</a> -->'
      + '<pre><span id="L3">line three</span></pre><a href="#L3">Line 3</a>',
    "it's/index.html": "",
  });
  t.after(() => rmSync(dist, { recursive: true }));
  assert.deepEqual(problems(dist), [
    "index.html: /gone/ leads to no page or file",
    "index.html: /missing/ leads to no page or file",
  ]);
});
