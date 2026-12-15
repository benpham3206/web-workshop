// `make live-check` reads a live site and says whether its host keeps it fast, findable, and safe.
// These cases start sites on this machine. The right one does everything the command asks for. Each
// other one breaks a single rule, and the command must name that rule and no other. No real site is read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { hostname, userInfo } from "node:os";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import net from "node:net";
import tls from "node:tls";
import { HOSTS, LIMITS, RULES, USER_AGENT, assetAddresses, framers, judge, framesOnlyItself, notPublic, readSite, recordSizes } from "../scripts/live-check.mjs";
import { certificate, hasOpenssl, startSite } from "./live-site.mjs";

/** @import { Faults } from "./live-site.mjs" */
/** @import { Result } from "../scripts/live-check.mjs" */

const skip = hasOpenssl() ? false : "openssl is not installed here, so the test sites have no certificate";
const IDS = RULES.map((rule) => rule.id);
const ESCAPE = String.fromCharCode(27);

/**
 * Reads a test site the way the command does, then closes it.
 * @param {Faults} faults
 * @param {{ host?: string, timeoutMs?: number, limit?: number, elsewhere?: boolean }} [options]
 */
async function look(faults, { host, timeoutMs = 5000, limit, elsewhere = false } = {}) {
  const other = elsewhere ? await startSite() : null;
  const site = await startSite(faults, { elsewhere: other ? other.address.replace(/\/$/, "") : undefined });
  try {
    const read = await readSite(site.address, { ca: certificate().cert, http: site.plain, timeoutMs, limit });
    return { results: judge(read, { host }), requests: site.requests, other: other?.requests ?? [] };
  } finally {
    await site.close();
    await other?.close();
  }
}

/** @param {Result[]} results @param {Result["status"]} status */
const idsWith = (results, status) => results.filter((result) => result.status === status).map((result) => result.id);

test("the rules are data: an id, a sentence, and the page each one rests on with the day it was read", () => {
  assert.equal(new Set(IDS).size, IDS.length, "an id is used twice");
  assert.equal(IDS.length, 18);
  for (const rule of RULES) {
    assert.match(rule.id, /^[a-z0-9-]+$/);
    assert.ok(rule.says.length > 20, `${rule.id} has no sentence`);
    assert.ok(rule.source.length > 0, `${rule.id} names no source`);
    for (const line of rule.source) {
      if (/^none read|this repository's choice/.test(line)) continue;
      assert.match(line, /read 2026-\d\d-\d\d/, `${rule.id}: "${line}" names a page with no day it was read`);
    }
    for (const text of [rule.says, ...rule.source]) assert.ok(!/[—–]/.test(text), `${rule.id} has a dash in its copy`);
  }
  for (const host of Object.values(HOSTS)) {
    assert.ok(host.read.every((line) => /read 2026-\d\d-\d\d/.test(line)), "a host's reason must say the day each page was read");
    assert.ok(host.cannot.every((id) => IDS.includes(id)), "a host names a rule that does not exist");
  }
});

test("a TLS record's size is its five-byte header plus the length that header states", () => {
  const record = (/** @type {number} */ length, type = 23) => Buffer.concat([Buffer.from([type, 3, 3, length >> 8, length & 255]), Buffer.alloc(length)]);
  assert.deepEqual(recordSizes(Buffer.concat([record(100, 22), record(4113), record(5)])), [105, 4118, 10]);
  assert.deepEqual(recordSizes(Buffer.concat([record(16401), record(40)])), [16406, 45]);
  assert.deepEqual(recordSizes(Buffer.concat([record(100), record(4000).subarray(0, 50)])), [105], "a record cut short is not counted");
  assert.deepEqual(recordSizes(Buffer.alloc(3)), []);
});

test("the files under _astro/ are found wherever a page names them, and a page made to be slow is read once", { timeout: 60_000 }, () => {
  assert.deepEqual(assetAddresses(`<link href=/_astro/a.1.css><script src='/docs/_astro/b.2.mjs?v=1'></script><script>import("/_astro/c.3.js")</script>
    <style>@import url(/_astro/d.4.css)</style><link imagesrcset="/_astro/e.5.webp 1x,/_astro/f.6.webp 2x"><astro-island props="{&quot;src&quot;:&quot;/_astro/g.7.js&quot;}">
    <img src=https://other.test/_astro/h.8.js#x><a href="/_astro/">`), ["/_astro/a.1.css", "/docs/_astro/b.2.mjs", "/_astro/c.3.js", "/_astro/d.4.css", "/_astro/g.7.js", "https://other.test/_astro/h.8.js"]);
  for (const mark of ["=", " ", "/", "a", "=a", "/_astro/", "/_astro/.js", "/_astro/.js ", "/_astro", '"/_astro/a', "&quot;"]) {
    const page = mark.repeat(Math.ceil(4 * 1024 * 1024 / mark.length));
    const started = performance.now();
    assetAddresses(page);
    const took = performance.now() - started;
    assert.ok(took < 5_000, `4 MB of ${mark} took ${Math.round(took)} ms`);
  }
});

test("a site that does everything right passes every rule", { skip }, async () => {
  const { results } = await look({});
  assert.deepEqual(results.map((result) => result.id), IDS);
  assert.deepEqual(results.filter((result) => result.status !== "pass"), [], "every rule passes, and none says not applicable");
});

/**
 * One fault, one rule. `unread` lists the rules a fault leaves unread because they need what it broke.
 * @type {[string, Faults, string, string[]][]}
 */
const ONE_FAULT = [
  ["a server that speaks only HTTP/1.1", { alpn: "http/1.1" }, "http2", []],
  ["text sent uncompressed", { compress: false }, "compression", []],
  ["the posted address redirecting", { redirectHome: "/home/" }, "address-answers", []],
  ["http:// going through two redirects", { plain: "two-hops" }, "http-one-hop", []],
  ["http:// serving the page itself", { plain: "page" }, "http-one-hop", []],
  ["http:// refusing the connection", { plain: "closed" }, "http-one-hop", []],
  ["http:// redirecting to text that is not an address", { junk: "plain-location" }, "http-one-hop", []],
  ["a share picture whose address is not an address", { junk: "share" }, "share-picture", []],
  ["a canonical link that is not an address", { junk: "canonical" }, "canonical", []],
  ["a short cache on files under _astro/", { assetCache: "public, max-age=600" }, "cache-assets", []],
  ["a cache with no immutable on files under _astro/", { assetCache: "public, max-age=31536000" }, "cache-assets", []],
  ["a long cache on pages", { pageCache: "public, max-age=31536000, immutable" }, "cache-pages", []],
  ["16 KB TLS records for a page that needs more than one window", { fragment: 16384 }, "tls-records", []],
  ["a canonical link that names another address", { canonical: "other" }, "canonical", []],
  ["a second canonical link that names another address", { canonical: "second" }, "canonical", []],
  ["a relative canonical link under a base that leads elsewhere", { canonical: "based" }, "canonical", []],
  ["a page with no canonical link", { canonical: "none" }, "canonical", []],
  ["a share picture that is missing", { share: "missing" }, "share-picture", []],
  ["an SVG sent as the share picture", { share: "svg" }, "share-picture", []],
  ["a share picture that is not 2:1", { share: "tall" }, "share-picture", []],
  ["a share picture narrower than 900 pixels", { share: "small" }, "share-picture", []],
  ["a share picture of 5 MB or more", { share: "huge" }, "share-picture", []],
  ["a share picture whose bytes are not the type it claims", { share: "jpeg-as-png" }, "share-picture", []],
  ["a share picture cut short, with a whole header and too few pixels", { share: "cut" }, "share-picture", []],
  ["a robots.txt that is missing", { robots: "missing" }, "robots", []],
  ["a robots.txt that is a web page", { robots: "html" }, "robots", []],
  ["a sitemap that is missing", { sitemap: "missing" }, "sitemap", ["sitemap-urls"]],
  ["a sitemap that is a web page", { sitemap: "html" }, "sitemap", ["sitemap-urls"]],
  ["a sitemap address that answers 404", { sitemap: "gone" }, "sitemap-urls", []],
  ["a sitemap address on another site", { sitemap: "elsewhere" }, "sitemap-urls", []],
  ["a 200 for an address that does not exist", { notFound: "home" }, "not-found", []],
  ["a redirect home for an address that does not exist", { notFound: "redirect" }, "not-found", []],
];

for (const [name, faults, id, unread] of ONE_FAULT) {
  test(`${name} gives one red line, ${id}, and no other`, { skip }, async () => {
    const { results } = await look(faults);
    assert.deepEqual(idsWith(results, "fail"), [id]);
    assert.deepEqual(idsWith(results, "unread"), unread, "only the rules that need what broke may be unread");
    assert.deepEqual(idsWith(results, "warn"), []);
    const line = /** @type {Result} */ (results.find((result) => result.id === id));
    assert.ok(line.seen.length > 10 && line.change.length > 10, "a red line says what was seen and what to change");
  });
}

test("a share picture cut short is a red line that says why its bytes cannot be read, though its header says 1200 by 600", { skip }, async () => {
  const { results } = await look({ share: "cut" });
  const line = /** @type {Result} */ (results.find((result) => result.id === "share-picture"));
  assert.equal(line.status, "fail");
  assert.match(line.seen, /its bytes are not an image that can be read \(.+\)/);
  assert.doesNotMatch(line.seen, /1200 by 600/, "it does not report a size it did not read in full");
});

test("a posted address that redirects to text that is not an address is one red line, and the command does not crash", { skip }, async () => {
  const { results } = await look({ junk: "home-location" });
  assert.deepEqual(idsWith(results, "fail"), ["address-answers"]);
  assert.ok(idsWith(results, "unread").length > 0);
});

test("a server that sends nonsense after the handshake is read as a failure, and the command does not crash", { skip }, async () => {
  const { key, cert } = certificate();
  const server = tls.createServer({ key, cert, ALPNProtocols: ["h2"] }, (socket) => {
    socket.on("error", () => undefined); // the client hangs up on us; that is the point
    socket.write(Buffer.from("this is not an HTTP/2 frame, and it goes on for a while".repeat(4)));
    setTimeout(() => socket.destroy(), 30);
  });
  await new Promise((done) => server.listen(0, "localhost", () => done(undefined)));
  try {
    const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
    const read = await readSite(`https://localhost:${port}/`, { ca: cert, http: "http://localhost:9/", timeoutMs: 3000 });
    const results = judge(read);
    assert.ok(results.some((result) => result.status === "fail" || result.status === "unread"), "the nonsense must not pass");
    assert.ok(!idsWith(results, "pass").includes("https"), "a server that answers with nonsense does not pass https");
  } finally {
    server.close();
  }
});

test("a posted address that answers 404 is one red line, and what depended on its page is not read", { skip }, async () => {
  const { results } = await look({ homeStatus: 404 });
  assert.deepEqual(idsWith(results, "fail"), ["address-answers"]);
  assert.ok(idsWith(results, "unread").length > 0);
});

test("a certificate the machine does not trust is one red line, and nothing else is read over it", { skip }, async () => {
  const { results, requests } = await look({ untrusted: true });
  assert.deepEqual(idsWith(results, "fail"), ["https"]);
  assert.deepEqual(idsWith(results, "unread").sort(), IDS.filter((id) => id !== "https").sort());
  assert.deepEqual(requests, [], "no request was sent over a connection that could not be trusted");
});

for (const [name, faults, id] of /** @type {[string, Faults, string][]} */ ([
  ["Strict-Transport-Security", { hsts: false }, "hsts"],
  ["X-Content-Type-Options", { nosniff: false }, "nosniff"],
  ["frame-ancestors", { frameAncestors: "absent" }, "frame-ancestors"],
  ["frame-ancestors that allows any page", { frameAncestors: "any" }, "frame-ancestors"],
  ["frame-ancestors that allows another site", { frameAncestors: "other" }, "frame-ancestors"],
  ["frame-ancestors that allows this site and another", { frameAncestors: "mixed" }, "frame-ancestors"],
  ["frame-ancestors that allows every https page", { frameAncestors: "scheme" }, "frame-ancestors"],
  ["frame-ancestors that is only a meta tag", { frameAncestors: "meta" }, "frame-ancestors"],
])) {
  test(`${name} missing is a warning on a site with nothing to submit, and a failure on a site with a form`, { skip }, async () => {
    const plain = await look(faults);
    assert.deepEqual(idsWith(plain.results, "warn"), [id]);
    assert.deepEqual(idsWith(plain.results, "fail"), []);
    assert.match(/** @type {Result} */ (plain.results.find((result) => result.id === id)).seen, /no form, input, select, or textarea/, "it says how it told");
    const withForm = await look({ ...faults, form: true });
    assert.deepEqual(idsWith(withForm.results, "fail"), [id]);
    assert.deepEqual(idsWith(withForm.results, "warn"), []);
    assert.match(/** @type {Result} */ (withForm.results.find((result) => result.id === id)).seen, /\/about\/.*form|form.*\/about\//, "it names the page with the form");
  });
}

test("a frame-ancestors source shuts other sites out only when it is 'none', 'self', or this site's own origin", () => {
  const own = "https://example.org";
  for (const source of ["'none'", "'NONE'", "'self'", "'Self'", "https://example.org", "https://example.org/", "https://example.org:443", "example.org", "EXAMPLE.org", "https://example.org/app"]) {
    assert.equal(framesOnlyItself(source, own), true, source);
  }
  for (const source of ["*", "*.example.org", "https://*.example.org", "https://www.example.org", "https://example.org:8443", "http://example.org", "https:", "http:", "example.org:", "data:", "https://example.com", "other.example", "'unsafe-inline'", ""]) {
    assert.equal(framesOnlyItself(source, own), false, JSON.stringify(source));
  }
  assert.equal(framesOnlyItself("example.org:8443", "https://example.org:8443"), true, "a port is part of the origin");
  assert.equal(framesOnlyItself("example.org:8443", own), false);
});

test("a site may frame the page only when every policy has a source that can name it", () => {
  const own = "https://example.org";
  const cases = /** @type {const} */ ([
    [["'self' a.test", "'self' b.test"], []],
    [["a.test", "b.test"], []],
    [["a.test", "'none'"], []],
    [["a.test", ""], []],
    [["* a.test", "a.test", "b.test"], []],
    [["'self' a.test", "'self' a.test"], ["a.test"]],
    [["'self' a.test", "'self' https://a.test b.test"], ["a.test"]],
    [["http://a.test", "https://a.test:8443"], ["http://a.test"]],
    [["*", "'self' a.test b.test"], ["a.test", "b.test"]],
    [["a.test", "https:"], ["a.test"]],
    [["*.a.test", "www.a.test"], ["www.a.test"]],
    [["*.a.test", "https:"], ["https:"]],
    [["a.test b.test c.test", "b.test c.test", "c.test"], ["c.test"]],
    [["http://[", "a.test"], ["a.test"]],
    [["a.test"], ["a.test"]],
    [[], []],
  ]);
  for (const [policies, open] of cases) {
    const read = policies.map((sources) => sources.split(" ").filter(Boolean));
    if (read.length) assert.deepEqual(framers(read, own), open, JSON.stringify(policies));
  }
});

for (const [name, frameAncestors, named] of /** @type {const} */ ([
  ["a site that is not this one", "other", "https://framer.invalid"],
  ["this site and another", "mixed", "https://framer.invalid"],
  ["a whole scheme", "scheme", "https:"],
  ["any page", "any", "*"],
])) {
  test(`frame-ancestors that allows ${name} fails the line and names it`, { skip }, async () => {
    const { results } = await look({ frameAncestors, form: true });
    const found = /** @type {Result} */ (results.find((result) => result.id === "frame-ancestors"));
    assert.equal(found.status, "fail");
    assert.ok(found.seen.includes(`frame-ancestors lets ${named} frame the page on /`), found.seen);
    assert.ok(!found.seen.includes("'self'"), `it names only what is wrong, not 'self': ${found.seen}`);
  });
}

for (const [name, frameAncestors] of /** @type {const} */ ([
  ["'self'", "self"],
  ["this site's own origin", "own"],
  ["one policy that is open and another that is 'none', because a page is framed only where every policy allows it", "two-policies"],
  ["two policies that each allow this site and another, and not the same other", "two-others"],
  ["X-Frame-Options: SAMEORIGIN, which is 'self'", "sameorigin"],
])) {
  test(`frame-ancestors is met by ${name}`, { skip }, async () => {
    const { results } = await look({ frameAncestors, form: true });
    assert.deepEqual(idsWith(results, "pass").length, IDS.length, JSON.stringify(results.filter((result) => result.status !== "pass").map((result) => [result.id, result.seen])));
  });
}

test("frame-ancestors is met by X-Frame-Options: DENY, because MDN calls them alike", { skip }, async () => {
  const { results } = await look({ frameAncestors: "x-frame-options" });
  assert.deepEqual(idsWith(results, "pass").length, IDS.length);
});

test("on GitHub Pages, a rule that needs a header or a TLS setting is advice and never a failure", { skip }, async () => {
  const faults = { assetCache: "public, max-age=600", pageCache: "public, max-age=600", fragment: 16384, hsts: false, nosniff: false, frameAncestors: /** @type {const} */ ("absent") };
  const { results } = await look(faults, { host: "github-pages" });
  assert.deepEqual(idsWith(results, "fail"), []);
  assert.deepEqual(idsWith(results, "advice").sort(), ["cache-assets", "frame-ancestors", "hsts", "nosniff", "tls-records"]);
  const advice = results.filter((result) => result.status === "advice");
  assert.ok(advice.every((result) => /GitHub Pages/.test(result.because ?? "") && /read 2026-12-14/.test(result.because ?? "")), "the reason names the host and the day the page was read");
  const plain = await look(faults);
  assert.deepEqual(idsWith(plain.results, "fail").sort(), ["cache-assets", "tls-records"], "without HOST the same site fails the speed rules");
});

for (const [pageCache, status] of /** @type {const} */ ([
  ["public, max-age=600", "pass"], ["public, max-age=601", "fail"], ["public", "fail"], ["max-age=soon", "fail"],
  ["max-age=300, stale-while-revalidate=300", "pass"], ["max-age=300, stale-while-revalidate=86400", "fail"],
  ["max-age=3600, stale-while-revalidate=-3500", "fail"], ["max-age=-5", "fail"], ['max-age="300"', "pass"],
  ["max-age=3600, max-age=60", "fail"], ["max-age=60, max-age=3600", "fail"], ["max-age=60, max-age=60", "pass"],
  ['no-cache="set-cookie", max-age=31536000', "fail"], ["public, max-age= 300", "pass"],
  ['max-age=3600, private="set-cookie, no-store, x"', "fail"],
  ["no-cache", "warn"], ["max-age=0, must-revalidate", "warn"], ["no-store", "warn"], ["no-cache, max-age=31536000", "warn"],
])) {
  test(`a page sent with "${pageCache}" is a ${status}`, { skip }, async () => {
    const { results } = await look({ pageCache });
    assert.equal(results.find((result) => result.id === "cache-pages")?.status, status);
    assert.deepEqual(results.filter((result) => result.status !== "pass").map((result) => result.id), status === "pass" ? [] : ["cache-pages"]);
  });
}

test("on GitHub Pages, a site with a form still fails the safety rules, because the site can move", { skip }, async () => {
  const { results } = await look({ hsts: false, nosniff: false, frameAncestors: "absent", form: true }, { host: "github-pages" });
  assert.deepEqual(idsWith(results, "fail").sort(), ["frame-ancestors", "hsts", "nosniff"]);
});

test("on GitHub Pages, a rule the host can meet is still a failure", { skip }, async () => {
  const { results } = await look({ alpn: "http/1.1", compress: false }, { host: "github-pages" });
  assert.deepEqual(idsWith(results, "fail").sort(), ["compression", "http2"]);
});

test("a connection that is refused is could not read, and no rule passes by default", { skip }, async () => {
  const site = await startSite();
  const closed = new URL(site.address);
  await site.close();
  const read = await readSite(closed.href, { ca: certificate().cert, timeoutMs: 2000 });
  const results = judge(read, {});
  assert.deepEqual(idsWith(results, "pass"), []);
  assert.deepEqual(idsWith(results, "fail"), []);
  assert.equal(idsWith(results, "unread").length, IDS.length);
  assert.match(results[0].seen, /could not read/);
});

test("a file that never answers is given up on at the time limit, and is could not read", { skip }, async () => {
  const started = Date.now();
  const { results } = await look({ hang: "/robots.txt" }, { timeoutMs: 700 });
  assert.ok(Date.now() - started < 700 + 1500, "the run ended within the limit plus a second and a half");
  assert.deepEqual(idsWith(results, "unread"), ["robots"]);
  assert.match(/** @type {Result} */ (results.find((result) => result.id === "robots")).seen, /could not read.*700 ms|could not read.*0\.7 seconds/);
  assert.deepEqual(idsWith(results, "fail"), []);
});

test("http:// that never answers is could not read, not a pass", { skip }, async () => {
  const { results } = await look({ plain: "hang" }, { timeoutMs: 700 });
  assert.deepEqual(idsWith(results, "unread"), ["http-one-hop"]);
});

test("a sitemap longer than the limit is could not read for the addresses it did not read", { skip }, async () => {
  const { results, requests } = await look({ extraPages: 30 }, { limit: 10 });
  assert.deepEqual(idsWith(results, "fail"), []);
  assert.deepEqual(idsWith(results, "unread"), ["sitemap-urls"]);
  assert.match(/** @type {Result} */ (results.find((result) => result.id === "sitemap-urls")).seen, /33 addresses.*10|10.*33/);
  assert.ok(requests.length <= 10 + LIMITS.otherFiles, `${requests.length} requests for a limit of 10`);
});

test("a sitemap that is an index of sitemaps is could not read, because the command reads addresses of pages", { skip }, async () => {
  const { results } = await look({ sitemap: "index" });
  assert.deepEqual(idsWith(results, "unread").sort(), ["sitemap", "sitemap-urls"]);
  assert.deepEqual(idsWith(results, "fail"), []);
});

test("a share picture on another origin is never fetched, and is could not read", { skip }, async () => {
  const { results, other } = await look({ share: "elsewhere" }, { elsewhere: true });
  assert.deepEqual(idsWith(results, "unread"), ["share-picture"]);
  assert.deepEqual(other, [], "the other site saw no request");
});

test("an address in the sitemap on another origin is reported and never fetched", { skip }, async () => {
  const { results, other } = await look({ sitemap: "elsewhere" }, { elsewhere: true });
  assert.deepEqual(idsWith(results, "fail"), ["sitemap-urls"]);
  assert.deepEqual(other, [], "the other site saw no request");
});

test("the command asks politely: GET only, a plain user agent, and a bounded number of files", { skip }, async () => {
  const { requests } = await look({ extraPages: 80 }, { limit: 20 });
  assert.ok(requests.length > 5);
  assert.deepEqual([...new Set(requests.map((request) => request.method))], ["GET"]);
  assert.deepEqual([...new Set(requests.map((request) => request.agent))], [USER_AGENT]);
  for (const word of [userInfo().username, hostname().split(".")[0], process.cwd(), "@"]) assert.ok(!USER_AGENT.includes(word), `the user agent holds "${word}"`);
  assert.match(USER_AGENT, /^web-workshop-live-check\/\d/);
  assert.ok(requests.length <= 20 + LIMITS.otherFiles, `${requests.length} requests for a limit of 20`);
});

test("a rule reads the file once: the posted address is not asked for again in the sitemap", { skip }, async () => {
  const { requests } = await look({});
  assert.equal(requests.filter((request) => request.path === "/").length, 2, "once over https and once for http://");
});

/**
 * Runs the command on the site's address.
 * @param {string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Promise<{ status: number | null, out: string, err: string }>}
 */
function command(args, env = {}) {
  return new Promise((done) => {
    const run = spawn(process.execPath, [resolve("scripts/live-check.mjs"), ...args], { env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "", ...env } });
    let [out, err] = ["", ""];
    run.stdout.on("data", (text) => { out += text; });
    run.stderr.on("data", (text) => { err += text; });
    run.once("close", (status) => done({ status, out, err }));
  });
}

test("the command, run on the site that does everything right, prints a passing line for each rule and exits 0", { skip }, async () => {
  const site = await startSite();
  try {
    const run = await command([site.address, "--http", site.plain], { NODE_EXTRA_CA_CERTS: site.certificateFile });
    assert.equal(run.status, 0, run.out + run.err);
    assert.equal(run.out.split("\n").filter((line) => /^\s*PASS\s+\S/.test(line)).length, IDS.length);
    assert.ok(!/FAIL|UNREAD/.test(run.out));
    assert.ok(!/[—–]/.test(run.out), "the output has a dash");
    assert.match(run.out, /18 rules.*18 passed/);
  } finally {
    await site.close();
  }
});

test("the command, run on a site that breaks one rule, exits 1 and prints what was seen and what to change", { skip }, async () => {
  const site = await startSite({ compress: false });
  try {
    const run = await command([site.address, "--http", site.plain], { NODE_EXTRA_CA_CERTS: site.certificateFile });
    assert.equal(run.status, 1);
    const red = run.out.split("\n").filter((line) => /^\s*FAIL\s+\S/.test(line));
    assert.equal(red.length, 1);
    assert.match(red[0], /FAIL\s+compression/);
    assert.match(run.out, /Seen:.*no content-encoding/);
    assert.match(run.out, /Change:/);
    assert.ok(!run.out.includes(`${ESCAPE}[`), "no color when NO_COLOR is set");
  } finally {
    await site.close();
  }
});

test("the command colors a failure red when color is asked for", { skip }, async () => {
  const site = await startSite({ compress: false });
  try {
    const run = await command([site.address, "--http", site.plain], { NODE_EXTRA_CA_CERTS: site.certificateFile, NO_COLOR: "", FORCE_COLOR: "1" });
    assert.ok(run.out.includes(`${ESCAPE}[31mFAIL`), "the failure is red");
  } finally {
    await site.close();
  }
});

test("the command with --host names the advice, and exits 0 when only advice is left", { skip }, async () => {
  const site = await startSite({ hsts: false, assetCache: "max-age=600" });
  try {
    const run = await command([site.address, "--http", site.plain, "--host", "github-pages"], { NODE_EXTRA_CA_CERTS: site.certificateFile });
    assert.equal(run.status, 0, run.out);
    assert.match(run.out, /ADVICE\s+hsts/);
    assert.match(run.out, /GitHub Pages/);
  } finally {
    await site.close();
  }
});

test("the command exits 2 and says what to give when it is not given a usable address", () => {
  for (const args of [[], ["http://example.test/"], ["not an address"], ["https://example.test/", "--host", "nowhere"], ["https://example.test/", "--limit", "0"]]) {
    const run = spawnSync(process.execPath, [resolve("scripts/live-check.mjs"), ...args], { encoding: "utf8" });
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, /make live-check SITE=https:\/\//);
  }
});

test("make live-check passes SITE, HOST, and HTTP to the command, and stops when SITE is empty", () => {
  const dry = spawnSync("make", ["-n", "live-check", "SITE=https://product.test", "HOST=github-pages", "HTTP=http://localhost:8080/"], { encoding: "utf8" });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /node scripts\/live-check\.mjs "https:\/\/product\.test" --host "github-pages" --http "http:\/\/localhost:8080\/"/);
  const empty = spawnSync("make", ["live-check", "SITE="], { encoding: "utf8" });
  assert.notEqual(empty.status, 0, "an empty SITE is not a pass");
  assert.match(empty.stderr, /make live-check SITE=https:\/\//);
  assert.match(readFileSync("Makefile", "utf8"), /^\.PHONY:.*\blive-check\b/m);
});

test("no private key is written into this repository", () => {
  const tracked = spawnSync("git", ["ls-files"], { encoding: "utf8" }).stdout.split("\n");
  assert.deepEqual(tracked.filter((file) => /\.(pem|key|crt)$/.test(file)), []);
  const header = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");
  for (const file of ["tests/live-site.mjs", "tests/live-check.test.mjs", "scripts/live-check.mjs"]) assert.ok(!readFileSync(file, "utf8").includes(header), `${file} holds a key`);
});

// --- Where the command may connect --------------------------------------------------------------------
// A site on a host reads its visitors' own network if the command follows a redirect there. These cases
// give a name a public address with a stand-in for DNS, and steer the connection to a server on this machine,
// so the command's own checks run on a "public" posted address and nothing leaves this machine.

test("an address is public unless it is the machine, its network, or nothing, in IPv4, IPv6, and IPv4 inside IPv6", () => {
  /** @type {[string, string | null][]} */
  const cases = [
    ["127.0.0.1", "loopback"], ["127.255.255.255", "loopback"], ["::1", "loopback"], ["[::1]", "loopback"],
    ["::ffff:127.0.0.1", "loopback"], ["::ffff:7f00:1", "loopback"], ["0:0:0:0:0:ffff:7f00:1", "loopback"],
    ["10.0.0.1", "private"], ["10.255.255.255", "private"], ["172.16.0.1", "private"], ["172.31.255.255", "private"],
    ["192.168.1.1", "private"], ["::ffff:10.0.0.1", "private"], ["::ffff:a9fe:a9fe", "link-local"], ["fec0::1", "private"],
    ["169.254.169.254", "link-local"], ["fe80::1", "link-local"], ["fe80::1%en0", "link-local"], ["febf::1", "link-local"],
    ["fc00::1", "unique-local"], ["fd12:3456::1", "unique-local"], ["::ffff:c0a8:101", "private"],
    ["0.0.0.0", "unspecified"], ["0.1.2.3", "unspecified"], ["::", "unspecified"], ["::ffff:0.0.0.0", "unspecified"],
    ["100.64.0.1", "shared address space"], ["100.127.255.255", "shared address space"],
    ["93.184.216.34", null], ["172.15.255.255", null], ["172.32.0.1", null], ["100.63.255.255", null], ["100.128.0.1", null],
    ["169.253.255.255", null], ["169.255.0.1", null], ["192.167.255.255", null], ["192.169.0.1", null], ["11.0.0.1", null], ["9.255.255.255", null],
    ["2606:2800:220:1:248:1893:25c8:1946", null], ["2001:db8::1", null], ["::ffff:93.184.216.34", null], ["::2", null], ["fbff::1", null], ["fe00::1", null],
    ["example.org", null],
  ];
  for (const [address, kind] of cases) assert.equal(notPublic(address), kind, address);
});

/**
 * A stand-in for DNS and the socket. `answers` gives each name the addresses it resolves to, one list for each
 * time the name is asked for, and the last list repeats. A connection to a name goes to `port` on this machine,
 * and only after the command's own lookup has accepted the name's answer. `reached` lists the names it connected to.
 * @param {Record<string, string[][]>} answers
 * @param {number} port
 */
function pretend(answers, port) {
  /** @type {Record<string, number>} */
  const times = {};
  /** @type {string[]} */
  const reached = [];
  /** @param {string} name */
  const addresses = (name) => {
    const lists = answers[name];
    if (!lists) return null;
    times[name] = (times[name] ?? -1) + 1;
    return lists[Math.min(times[name], lists.length - 1)];
  };
  /** @type {import("node:dns").lookup} */
  const lookup = /** @type {never} */ ((/** @type {string} */ name, /** @type {{ all?: boolean }} */ options, /** @type {Function} */ callback) => {
    const found = addresses(name);
    if (!found) return void callback(Object.assign(new Error(`${name} is not known here`), { code: "ENOTFOUND" }));
    const list = found.map((address) => ({ address, family: net.isIPv6(address) ? 6 : 4 }));
    return void (options.all ? callback(null, list) : callback(null, list[0].address, list[0].family));
  });
  /** @param {{ host: string, port: number, lookup: net.LookupFunction }} options */
  const connect = ({ host, lookup: vet }) => {
    const socket = new net.Socket();
    const go = () => {
      reached.push(host);
      socket.connect({ host: "localhost", port });
    };
    if (net.isIP(host)) go();
    // Node asks for every address a name has, and tries them in turn.
    else vet(host, { all: true }, (error) => (error ? socket.destroy(error) : go()));
    return socket;
  };
  return { lookup, connect, reached };
}

/** The port of a test site. @param {{ address: string }} site */
const portOf = (site) => Number(new URL(site.address).port);

/**
 * Reads a test site as if its host were public, with the names in `answers`, and closes it.
 * @param {Faults} faults
 * @param {Record<string, string[][]>} answers
 * @param {{ elsewhere?: string }} [options]
 */
async function lookPublic(faults, answers, options = {}) {
  const site = await startSite(faults, options);
  try {
    const stand = pretend({ localhost: [["93.184.216.34"]], ...answers }, portOf(site));
    const read = await readSite(site.address, { ca: certificate().cert, timeoutMs: 5000, lookup: stand.lookup, connect: stand.connect });
    return { read, results: judge(read), requests: site.requests, reached: stand.reached };
  } finally {
    await site.close();
  }
}

/** @param {Result[]} results @param {string} id */
const line = (results, id) => /** @type {Result} */ (results.find((result) => result.id === id));

for (const [name, to] of /** @type {[string, string][]} */ ([
  ["a name that resolves to a private address", "https://internal.test:8443/"],
  ["a name that resolves to a loopback address", "https://loopback.test/"],
  ["a name that resolves to an IPv4 address inside an IPv6 one", "https://mapped.test/"],
  ["the loopback address written in the address", "https://127.0.0.1:8443/"],
  ["the IPv6 loopback address written in the address", "https://[::1]:8443/"],
  ["an IPv4 loopback address written inside an IPv6 one", "https://[::ffff:7f00:1]/"],
  ["the cloud metadata address", "https://169.254.169.254/latest/meta-data/"],
  ["an address that no one has", "https://0.0.0.0:8443/"],
  ["a number written as an address in decimal", "https://2130706433/"],
])) {
  test(`a public site that redirects to ${name} is refused by name, and no connection is made there`, { skip }, async () => {
    const answers = { "internal.test": [["10.0.0.5"]], "loopback.test": [["127.0.0.1"]], "mapped.test": [["::ffff:192.168.0.9"]] };
    const { results, reached, requests } = await lookPublic({ redirectAway: to }, answers);
    const found = line(results, "public-hops");
    assert.equal(found.status, "fail", found.seen);
    assert.ok(found.seen.includes(new URL(to).host.replace(/^\[|\]$/g, "").replace(/:443$/, "")) || found.seen.includes(new URL(to).hostname.replace(/^\[|\]$/g, "")), found.seen);
    assert.ok(found.change.length > 10);
    assert.deepEqual(reached.filter((host) => host !== "localhost"), [], "no connection was opened to the address");
    assert.deepEqual(requests.map((request) => request.path), ["/"], "the server saw only the posted address");
    assert.equal(passesAll(results), false);
  });
}

/** Whether a run passes, as the command decides. @param {Result[]} results */
const passesAll = (results) => results.every((result) => result.status !== "fail" && result.status !== "unread");

test("a name that answers with a public address once and a private one after is refused the second time", { skip }, async () => {
  // The first answer is the command's own check of the posted address, the second is the home page, and the rest are the other files.
  const { results, requests, read } = await lookPublic({}, { localhost: [["93.184.216.34"], ["93.184.216.34"], ["10.0.0.5"]] });
  assert.equal(read.page?.status, 200, "the home page was read, because its name answered with a public address");
  const found = line(results, "public-hops");
  assert.equal(found.status, "fail");
  assert.match(found.seen, /localhost answered 10\.0\.0\.5, a private address/);
  assert.deepEqual(requests.map((request) => request.path), ["/"], "no file was asked for after the name changed its answer");
});

test("a name that answers with a public and a private address at once is refused, because either may be used", { skip }, async () => {
  const { results, requests } = await lookPublic({}, { localhost: [["93.184.216.34"], ["93.184.216.34"], ["93.184.216.34", "10.0.0.5"]] });
  assert.match(line(results, "public-hops").seen, /localhost answered 10\.0\.0\.5, a private address/);
  assert.deepEqual(requests.map((request) => request.path), ["/"]);
});

test("a public site's sitemap, picture, and robots.txt that name a private address are never fetched", { skip }, async () => {
  const { results, reached } = await lookPublic({ sitemap: "elsewhere", share: "elsewhere" }, {}, { elsewhere: "https://10.0.0.5" });
  assert.deepEqual(reached.filter((host) => host !== "localhost"), []);
  assert.equal(line(results, "public-hops").status, "pass");
});

test("http:// that redirects to a private address is refused by name, with no connection made there", { skip }, async () => {
  const site = await startSite({ plainAway: "http://169.254.169.254/" });
  try {
    const read = await readSite(site.address, { ca: certificate().cert, http: site.plain, timeoutMs: 5000 });
    const found = line(judge(read), "public-hops");
    assert.equal(found.status, "fail");
    assert.match(found.seen, /169\.254\.169\.254/);
    assert.equal(read.plain.hops.length, 2);
  } finally {
    await site.close();
  }
});

test("when the posted address is on this machine, only that host and port and the HTTP= address are read", { skip }, async () => {
  const other = await startSite();
  const site = await startSite({ redirectAway: `${other.address}`, plainAway: `${other.plain}` });
  try {
    const read = await readSite(site.address, { ca: certificate().cert, http: site.plain, timeoutMs: 5000 });
    const found = line(judge(read), "public-hops");
    assert.equal(found.status, "fail", found.seen);
    assert.ok(found.seen.includes(new URL(other.address).host), found.seen);
    assert.ok(found.seen.includes(new URL(other.plain).host), found.seen);
    assert.deepEqual(other.requests, [], "the other site on this machine was never asked");
    assert.equal(read.local, true);
  } finally {
    await site.close();
    await other.close();
  }
});

test("when the posted address is on this machine, the same host and port and the HTTP= address still work", { skip }, async () => {
  const { results } = await look({});
  assert.match(line(results, "public-hops").seen, /on this machine or its network/);
  assert.equal(line(results, "public-hops").status, "pass");
});
