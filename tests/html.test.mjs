// What scripts/html.mjs reads has to be what a browser reads. tests/site.test.mjs asks a browser to read the same pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, encode, pageTags, scriptKind, tags, words } from "../scripts/html.mjs";

const named = (/** @type {string} */ html) => tags(html).map((tag) => tag.name);
const attributes = (/** @type {string} */ html) => tags(html)[0].attributes;

test("a tag is read in capitals, with a value in double quotes, single quotes, or none, and with one that holds a >", () => {
  assert.deepEqual(attributes(`<LINK REL='stylesheet' href=/a.css Media="print">`), { rel: "stylesheet", href: "/a.css", media: "print" });
  assert.deepEqual(attributes(`<a title="1 > 0" data-x='"' href="/b">`), { title: "1 > 0", "data-x": '"', href: "/b" });
  assert.deepEqual(attributes("<script async src = /a.js defer/>"), { async: "", src: "/a.js", defer: "" });
  assert.deepEqual(attributes(`<a href="/first" href="/second">`), { href: "/first" });
  assert.deepEqual(attributes("<a\nhref=\n'/x?a=1&amp;b=2&#x2F;&#47;'>"), { href: "/x?a=1&b=2//" });
});

test("text that looks like a tag is not one: in a comment, a script, a style, a title, or a textarea", () => {
  assert.deepEqual(named(`<!-- <a> --><script>"<style>@import 'ghost.css'</style>"</script><p>`), ["script", "p"]);
  assert.deepEqual(named("<style>a::after { content: '<b>' }</style><title><i></title><textarea><u></textarea><p>"), ["style", "title", "textarea", "p"]);
  assert.deepEqual(named("<!--><a><!---><b><!-- x --!><i><!doctype html><p>"), ["a", "b", "i", "p"]);
  assert.deepEqual(named("1 < 2 <3 </p><p>"), ["p"]);
  assert.deepEqual(named("<!-- never closed <a>"), []);
});

test("a script that writes a script in a comment ends where a browser ends it", () => {
  // Inside "<!--", a "<script" opens a second script, and its end tag closes that one only.
  const page = `<script>"<!--<script></script><img src=/ghost>-->"</script><p>`;
  assert.deepEqual(named(page), ["script", "p"]);
  assert.equal(tags(page)[0].text, `"<!--<script></script><img src=/ghost>-->"`);
  assert.deepEqual(named("<script><!-- x </script><p>"), ["script", "p"]);
});

test("a drawing holds markup where a page holds text, and a page's own tag ends the drawing", () => {
  assert.deepEqual(named("<svg><title><a></title><style><a></style></svg><title><a></title>"), ["svg", "title", "a", "style", "a", "title"]);
  assert.deepEqual(named("<svg><path/><p><textarea><b></textarea>"), ["svg", "path", "p", "textarea"]);
  assert.deepEqual(named("<svg><foreignObject><textarea><b></textarea></foreignObject><style><a></style>"), ["svg", "foreignobject", "textarea", "style", "a"]);
});

test("a tag's text is what it holds, with where it starts and ends", () => {
  const page = "<p>one</p><STYLE media=print>a { color: red }</STYLE ><p>";
  const [style] = tags(page, "style");
  assert.equal(style.text, "a { color: red }");
  assert.equal(page.slice(style.open, style.close), style.text);
  assert.equal(tags("<script>if (a </b/.exec(c)) x('</scripty>')</script>")[0].text, "if (a </b/.exec(c)) x('</scripty>')");
});

test("what stands in a template or a noscript says so, and a template with a shadow root is on the page", () => {
  const inside = (/** @type {string} */ html) => tags(html, "a").map((tag) => tag.inside);
  assert.deepEqual(inside("<a><template><a><template><a></template><a></template><a>"), ["", "template", "template", "template", ""]);
  assert.deepEqual(inside("<noscript><a></noscript><a>"), ["noscript", ""]);
  assert.deepEqual(inside("<template shadowrootmode=Open><a></template><a>"), ["", ""]);
  assert.deepEqual(inside("<template shadowrootmode=no><a></template><a>"), ["template", ""], "a shadow root is open or closed");
  assert.deepEqual(inside("<template><template shadowrootmode=open></template><a></template><a></noscript></template><a>"), ["template", "", ""]);
  const shadow = (/** @type {string} */ html) => tags(html).filter((tag) => tag.shadow).map((tag) => tag.attributes.id);
  assert.deepEqual(shadow("<i id=a><template id=b shadowrootmode=closed><noscript><i id=c></noscript></template><template id=d><i id=e></template>"), ["b", undefined, "c"]);
  assert.deepEqual(pageTags("<template shadowrootmode=open><noscript><i></noscript><a></template><noscript><b></noscript>", "a", "b").map((tag) => tag.name), ["a"], "a shadow root is drawn");
});

test("a script is classic, a module, or data, by the type a browser runs", () => {
  const kind = (/** @type {string} */ tag) => scriptKind(tags(tag)[0]);
  for (const type of ["", " type", " type=text&sol;javascript", ' type=""', " type=text/javascript", " type=TEXT/ECMASCRIPT", " type=application/x-javascript", " type=text/jscript", " language=javascript"]) {
    assert.equal(kind(`<script${type}>`), "classic", type);
  }
  assert.equal(kind("<script type=Module>"), "module");
  for (const type of ["application/json", "application/ld+json", "importmap", "speculationrules", "text/html", "'text/javascript; charset=utf-8'"]) {
    assert.equal(kind(`<script type=${type}>`), "data", type);
  }
});

test("a list of words is read in any case, and a character reference by the names a browser knows", () => {
  assert.deepEqual(words(" Alternate\n STYLESHEET "), ["alternate", "stylesheet"]);
  assert.deepEqual(words(undefined), []);
  assert.equal(decode(`&lt;a&gt; "&quot;&apos;&#39;&#X27;&sol;&NewLine;&nothing;`), `<a> ""'''/\n&nothing;`);
  for (const text of ["a & b", '"&amp;"', "default-src 'self'; script-src 'sha256-a+/='"]) assert.equal(decode(encode(text)), text);
});

test("a page full of unclosed marks is read in one pass", { timeout: 60_000 }, () => {
  assert.equal(tags("<script>".repeat(20_000)).length, 1);
  assert.equal(tags(`${"< ".repeat(200_000)}<p>`).length, 1);
  // As long a page as `make live-check` reads. A reader that goes back over what it has read takes minutes here.
  const long = (/** @type {string} */ mark) => mark.repeat(Math.ceil(4 * 1024 * 1024 / mark.length));
  for (const mark of ["=", " ", "<", "/", "&", "&a", '"', "<a ", "<a x='", "<!--", "<script><!--<script>", "<svg>", "<template>", "<svg></title>", "<textarea><"]) {
    const started = performance.now();
    tags(`${long(mark)}<p>`);
    const took = performance.now() - started;
    assert.ok(took < 5_000, `4 MB of ${mark} took ${Math.round(took)} ms`);
  }
  assert.ok(tags(`${"<svg>".repeat(400_000)}${"</title>".repeat(250_000)}`).length > 0);
});
