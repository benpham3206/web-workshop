// What scripts/prune-page.mjs cuts from a built page, and what it must keep.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { tags } from "../scripts/html.mjs";
import { prunePage, pruneStyleBlocks } from "../scripts/prune-page.mjs";

/** The CSS left of one stylesheet, given the page's markup and the site's scripts. */
const prune = (/** @type {string} */ css, markup = "", scripts = "") => pruneStyleBlocks([css], markup, scripts).styles[0];

test("a rule for a class nothing writes is cut, and one a script writes is kept", () => {
  const css = ".page{a:1}.menu-settings{a:2}.sent-later{a:3}";
  assert.equal(prune(css, '<div class="page"></div>', 'element.classList.add("sent-later")'), ".page{a:1}.sent-later{a:3}");
});

test("a selector list keeps only the selectors that can match", () => {
  assert.equal(prune(".here,.gone,h1{a:1}", '<p class="here"></p>'), ".here,h1{a:1}");
});

test("a value of an attribute is kept when a script writes it, and a switched value needs only the name", () => {
  const css = '[data-frame="soft"]{a:1}[data-frame="pro"]{a:2}[data-pressed="true"]{a:3}[data-at="bottom-left"]{a:4}';
  const script = 'frame="pro";jsx("i",{"data-frame":frame,"data-pressed":down,"data-at":`${"bottom"}-${"left"}`})';
  assert.equal(prune(css, "", script), '[data-frame="pro"]{a:2}[data-pressed="true"]{a:3}[data-at="bottom-left"]{a:4}');
});

test("an attribute a script sets through dataset is kept", () => {
  assert.equal(prune('[data-shown-now="false"]{a:1}', "", "element.dataset.shownNow = false"), '[data-shown-now="false"]{a:1}');
});

test(":is needs one branch, :has needs its argument, and :not asks for nothing", () => {
  const css = ":is(.here,.gone) p{a:1}:is(.gone,.lost) p{a:2}.here:has(.gone){a:3}.here:not(.gone){a:4}";
  assert.equal(prune(css, '<div class="here"></div>'), ":is(.here,.gone) p{a:1}.here:not(.gone){a:4}");
});

test("rules inside at-rules are cut, and an at-rule left empty goes with them", () => {
  const css = "@media (min-width:1px){.gone{a:1}}@supports (a:b){.gone{a:2}.here{a:3}}";
  assert.equal(prune(css, '<div class="here"></div>'), "@supports (a:b){.here{a:3}}");
});

test("keyframes and custom properties stay only while something reads them", () => {
  const css = ":root{--read:1px;--by-script:2px;--through:var(--read);--dead:3px;--chain:var(--dead)}"
    + ".here{width:var(--through);animation:spin 1s}@keyframes spin{to{a:1}}@keyframes unused{to{a:2}}";
  const out = prune(css, '<div class="here"></div>', 'style.getPropertyValue("--by-script")');
  assert.equal(out, ":root{--read:1px;--by-script:2px;--through:var(--read)}.here{width:var(--through);animation:spin 1s}@keyframes spin{to{a:1}}");
});

test("a custom property a condition names is kept: a container style query, a supports query, and if(style())", () => {
  const css = ":root{--theme:dark;--dead:1;--wide:1;--grid:1;--lone:1}"
    + "@container style(--theme: dark){.here{a:1}}"
    + ".here{width:if(style(--wide: 1): 10px; else: 5px)}"
    + "@supports (--grid: 1){.here{b:2}}"
    + "@media (min-width:1px){@container card style(--lone: 1) and (width > 1px){.here{c:3}}}";
  assert.equal(prune(css, '<div class="here"></div>'), css.replace("--dead:1;", ""));
});

test("a custom property only a condition of cut rules names goes with them", () => {
  const css = ":root{--gone-theme:1;--gone-grid:1}@container style(--gone-theme: 1){.gone{a:1}}@supports (--gone-grid: 1){.gone{b:2}}";
  assert.equal(prune(css, "<div></div>"), "");
});

test("a custom property a rule registers with @property is not read by that", () => {
  assert.equal(prune("@property --unit{syntax:'<length>';inherits:false;initial-value:0px}:root{--unit:1px}", "<div></div>"), "@property --unit{syntax:'<length>';inherits:false;initial-value:0px}");
});

test("a custom property one stylesheet declares and another reads is kept", () => {
  const { styles } = pruneStyleBlocks([":root{--shared:1px}", ".here{width:var(--shared)}"], '<div class="here"></div>', "");
  assert.deepEqual(styles, [":root{--shared:1px}", ".here{width:var(--shared)}"]);
});

test("what was cut is reported, selector by selector", () => {
  assert.deepEqual(pruneStyleBlocks([".gone,.here{a:1}.lost{a:2}"], '<div class="here"></div>', "").removed, [".gone", ".lost"]);
});

// No test reaches every state a builder's script can set, so a name a script joins from parts is kept.
test("a class or a value a script joins from a written start is kept", () => {
  const css = ".is-open{a:1}.tone-warm{a:2}[data-step=page-two]{a:3}.other-open{a:4}";
  const script = 'el.classList.add("is-"+state);el.className=`tone-${tone}`;el.dataset.step="page-"+n;const data={"data-step":0}';
  assert.equal(prune(css, "", script), ".is-open{a:1}.tone-warm{a:2}[data-step=page-two]{a:3}");
});

const hash = (/** @type {string} */ text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
const policy = (/** @type {string} */ scripts, styles = "'unsafe-inline'") => `<meta http-equiv="content-security-policy" content="default-src 'self'; script-src 'self' ${scripts}; style-src 'self' ${styles};">`;

test("the policy loses the hashes of scripts the page does not carry", () => {
  const page = `${policy(`${hash("here()")} ${hash("gone()")}`)}<script>here()</script><script src="/a.js"></script>`;
  assert.equal(prunePage(page, "").html, `${policy(hash("here()"))}<script>here()</script><script src="/a.js"></script>`);
});

// The page router swaps another page's scripts into this document, under this document's policy.
test("a page with the page router keeps the hash of each script any page carries, and no other", () => {
  const router = '<meta name="astro-view-transitions-enabled" content="true">';
  const page = `${router}${policy(`${hash("later()")} ${hash("gone()")}`)}`;
  const next = `${router}${policy("")}<script>later()</script>`;
  assert.equal(prunePage(page, "", [page, next]).html, `${router}${policy(hash("later()"))}`);
});

test("a policy that hashes its styles gets the hash of the style it ends up with", () => {
  const page = `${policy("", hash(".gone{a:1}.here{a:2}"))}<style>.gone{a:1}.here{a:2}</style><p class="here"></p>`;
  assert.equal(prunePage(page, "").html, `${policy("", hash(".here{a:2}"))}<style>.here{a:2}</style><p class="here"></p>`);
});

test("a policy is found however its tag is written, and keeps its other words", () => {
  const was = hash(".gone{a:1}.here{a:2}");
  const is = hash(".here{a:2}");
  const body = (/** @type {string} */ css) => `<style>${css}</style><p class="here"></p>`;
  for (const tag of [
    (/** @type {string} */ value) => `<meta content="${value}" http-equiv="Content-Security-Policy">`,
    (/** @type {string} */ value) => `<META HTTP-EQUIV=content-security-policy CONTENT="${value.replaceAll("'", "&#39;")}">`,
    (/** @type {string} */ value) => `<meta data-note="a > b" http-equiv='content-security-policy' content='${value.replaceAll("'", "&apos;")}'>`,
  ]) {
    const { html } = prunePage(tag(`style-src 'self' ${was}; report-uri /r?a=1&amp;b=2`) + body(".gone{a:1}.here{a:2}"), "");
    const [meta] = tags(html, "meta");
    assert.equal(meta.attributes.content, `style-src 'self' ${is}; report-uri /r?a=1&b=2`, html);
    assert.ok(html.endsWith(`>${body(".here{a:2}")}`), html);
  }
  assert.equal(prunePage(policy("", was).repeat(2) + body(".gone{a:1}.here{a:2}"), "").html, policy("", is).repeat(2) + body(".here{a:2}"), "each policy is changed");
  const kinds = /** @type {const} */ ([["SHA256", "sha256"], ["sha384", "sha384"], ["Sha512", "sha512"]]);
  for (const [written, kind] of kinds) {
    const named = (/** @type {string} */ text) => `'${written}-${createHash(kind).update(text).digest("base64")}'`;
    const before = policy(`${named("here()")} ${named("gone()")}`, named(".gone{a:1}.here{a:2}").replaceAll("+", "-").replaceAll("/", "_"));
    const { html } = prunePage(`${before}<script>here()</script>${body(".gone{a:1}.here{a:2}")}`, "");
    assert.equal(html, `${policy(named("here()"), named(".here{a:2}"))}<script>here()</script>${body(".here{a:2}")}`, written);
  }
  // A browser runs a file when the policy holds the hash in its integrity, in either alphabet.
  for (const kind of ["sha256", "sha384", "sha512"]) {
    const [file, mapped, gone] = ["file()", "mapped()", "gone()"].map((text) => `${kind}-${createHash(kind).update(text).digest("base64")}`);
    const scripts = `<script src="/a.js" integrity="${file.replaceAll("+", "&#43;")}"></script><script type="importmap">{"integrity":{"/b.js":"${mapped}"}}</script>`;
    const written = file.replaceAll("+", "-").replaceAll("/", "_");
    assert.equal(prunePage(policy(`'${written}' '${mapped}' '${gone}'`, "'self'") + scripts, "").html, policy(`'${written}' '${mapped}'`, "'self'") + scripts, kind);
    for (const inPolicy of [file, written]) {
      const other = `<script src="/a.js" integrity="${written}"></script>`;
      assert.equal(prunePage(policy(`'${inPolicy}' '${gone}'`, "'self'") + other, "").html, policy(`'${inPolicy}'`, "'self'") + other, `${kind}, with the tag in the second alphabet`);
    }
  }
  // Text that only looks like a hash, with another sign where the dash goes, vouches for nothing.
  const looks = `<script type="application/json">"${hash("gone()").replace("sha256-", "sha256+")}"</script>`;
  assert.equal(prunePage(policy(`'self' ${hash("gone()")}`, "'self'") + looks, "").html, policy("'self'", "'self'") + looks);
  const other = '<meta name="description" content="script-src \'sha256-a\'">';
  assert.equal(prunePage(other, "").html, other, "only a policy is changed");
});

// A page's own script is a script. The site's files are not the only place a class or a value gets written.
test("a name or a value an inline script joins or writes is kept, as one a script file writes would be", () => {
  const css = ".is-open{a:1}.tone-warm{a:2}[data-step=page-two]{a:3}[data-frame=\"pro\"]{a:4}.other-open{a:5}";
  const script = 'el.classList.add("is-"+state);el.className=`tone-${tone}`;el.dataset.step="page-"+n;el.setAttribute("data-frame", "pro")';
  const inline = `<style>${css}</style><script>${script}</script><div></div>`;
  assert.equal(prunePage(inline, "").html, `<style>.is-open{a:1}.tone-warm{a:2}[data-step=page-two]{a:3}[data-frame="pro"]{a:4}</style><script>${script}</script><div></div>`);
  // The same script in a file gives the same answer.
  assert.equal(pruneStyleBlocks([css], "<div></div>", script).styles[0], ".is-open{a:1}.tone-warm{a:2}[data-step=page-two]{a:3}[data-frame=\"pro\"]{a:4}");
});

test("an inline script of any type a browser may run is read, in any case and with any quotes", () => {
  for (const open of ['<script type="text/ecmascript">', "<SCRIPT TYPE='application/x-javascript'>", "<script data-src='x' type=module>", '<script type="text/partytown">', '<script data-note="a > b">']) {
    const close = open.startsWith("<SCRIPT") ? "</SCRIPT >" : "</script>";
    const { html } = prunePage(`<style>.is-open{a:1}.gone{a:2}</style>${open}document.body.className="is-"+state${close}<div></div>`, "");
    assert.ok(html.startsWith("<style>.is-open{a:1}</style>"), `${open}\n${html}`);
  }
  const loud = prunePage("<STYLE>.is-gone{a:2}</STYLE><script type='application/ld+json'>\"is-\"</script><div></div>", "").html;
  assert.ok(loud.startsWith("<STYLE></STYLE>"), loud);
});

test("a script that only another page carries can run here under the page router, so its names are kept; without the router they go", () => {
  const router = '<meta name="astro-view-transitions-enabled" content="true">';
  const page = `${router}<style>.is-open{a:1}.gone{a:2}</style><div></div>`;
  const next = `${router}<script>el.classList.add("is-"+state)</script>`;
  assert.equal(prunePage(page, "", [page, next]).html, `${router}<style>.is-open{a:1}</style><div></div>`);
  const plain = "<style>.is-open{a:1}.gone{a:2}</style><div></div>";
  assert.equal(prunePage(plain, "", [plain, '<script>el.classList.add("is-"+state)</script>']).html, "<style></style><div></div>");
});

test("a script that is a file, which a browser runs instead of its body, or a JSON block, is not read as inline code", () => {
  const page = '<style>.is-open{a:1}</style><script src="/a.js">el.classList.add("is-"+state)</script><script type="application/json">{"c":"is-"}</script>';
  assert.match(prunePage(page, "").html, /<style><\/style>/);
});
