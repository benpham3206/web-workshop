// The link check on small built sites made here, so each kind of broken link is seen to fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { problems } from "../scripts/links.mjs";

function built(pages) {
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
