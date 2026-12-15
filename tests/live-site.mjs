// A site on this machine that a host would serve, for tests/live-check.test.mjs. It does every
// thing `make live-check` asks for, and each fault switches one of them off. It speaks HTTP/2 over TLS
// with a certificate made on the spot, so no key is stored in this repository.
//
// To read it by hand, run `node tests/live-site.mjs [fault ...]`, for example `node tests/live-site.mjs compress=false`.
// It prints the command to run against it.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import sharp from "sharp";

/**
 * @typedef {object} Faults
 * @property {"h2" | "http/1.1"} [alpn]
 * @property {boolean} [untrusted] present a certificate the client does not trust
 * @property {boolean} [compress] false sends text as it is
 * @property {"/home/"} [redirectHome] the posted address answers 301 to this path, which serves the page
 * @property {string} [redirectAway] the posted address answers 301 to this address, which is another host or port
 * @property {string} [plainAway] the plain-HTTP side answers 301 to this address, which is another host or port
 * @property {number} [homeStatus] the posted address answers this status with no page
 * @property {"two-hops" | "page" | "closed" | "hang"} [plain] what `http://` does; the right answer is one redirect
 * @property {string} [assetCache] Cache-Control of the files under _astro/
 * @property {string} [pageCache] Cache-Control of the pages
 * @property {number} [fragment] the TLS record size
 * @property {"other" | "second" | "based" | "none"} [canonical] "based" adds a relative one under a `<base>` that leads elsewhere
 * @property {"missing" | "svg" | "tall" | "huge" | "small" | "jpeg-as-png" | "cut" | "elsewhere"} [share]
 * @property {"missing" | "html"} [robots]
 * @property {"missing" | "gone" | "elsewhere" | "html" | "index"} [sitemap]
 * @property {number} [extraPages] more pages the sitemap lists, each answering 200
 * @property {"ok-page" | "home" | "redirect"} [notFound] what an address that does not exist gets
 * @property {boolean} [hsts] false leaves the header out
 * @property {boolean} [nosniff]
 * @property {"none" | "self" | "own" | "other" | "mixed" | "scheme" | "any" | "two-policies" | "two-others" | "x-frame-options" | "sameorigin" | "meta" | "absent"} [frameAncestors] what frame-ancestors gets; "none", "self", "own" (the site's own origin), and "two-policies" (one open, one 'none') are met; the rest are not, except "x-frame-options" and "sameorigin", which stand in for the directive
 * @property {boolean} [form] a page with a form
 * @property {string} [hang] a path that never answers
 * @property {"home-location" | "plain-location" | "share" | "canonical"} [junk] an address in this place that is not an address
 */

/** @typedef {{ method: string | undefined, path: string, agent: string, port: number }} Seen */

/** The same bytes for every run, so a page is as hard to compress each time. */
const FILLER = randomBytes(18_000).toString("base64");
const SCRIPT = "export const start = () => { console.log('start'); };\n".repeat(60);
const STYLE = "main { margin: 0 auto; max-width: 40rem; padding: 1rem; }\n".repeat(40);
const GONE = new Set(["/gone/"]);
/** Text that is not an address: a bracket opens an IPv6 host and never closes. */
const JUNK = "http://[not-an-address";

/** @type {{ key: Buffer, cert: Buffer, file: string }[]} */
const made = [];
const folder = mkdtempSync(join(tmpdir(), "live-site-"));
process.once("exit", () => rmSync(folder, { recursive: true, force: true }));

/**
 * A self-signed certificate for localhost, made now. The private key lives in a temporary folder for the
 * life of this process and nowhere else.
 */
export function certificate(/** @type {number} */ which = 0) {
  if (!made[which]) {
    const [keyFile, certFile] = [join(folder, `key-${which}.pem`), join(folder, `cert-${which}.pem`)];
    execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", keyFile, "-out", certFile,
      "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "pipe" });
    made[which] = { key: readFileSync(keyFile), cert: readFileSync(certFile), file: certFile };
  }
  return made[which];
}

/** Whether openssl is here to make the certificate. */
export function hasOpenssl() {
  try {
    execFileSync("openssl", ["version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

/** @param {number} width @param {number} height */
const png = (width, height) => sharp({ create: { width, height, channels: 3, background: "#336699" } }).png().toBuffer();
const noise = () => sharp(randomBytes(2000 * 1000 * 3), { raw: { width: 2000, height: 1000, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();

/**
 * Starts the site. `address` is the posted address, `plain` the address `http://` answers at.
 * @param {Faults} [faults]
 * @param {{ elsewhere?: string }} [options] `elsewhere` is another site's address, for a fault that points at one
 */
export async function startSite(faults = {}, options = {}) {
  const { compress = true, fragment = 4096, hsts = true, nosniff = true, frameAncestors = "none" } = faults;
  const keys = certificate(faults.untrusted ? 1 : 0);
  /** @type {Seen[]} */
  const requests = [];
  /** @type {() => string} */
  let origin = () => "";
  /** @type {Map<string, Buffer>} */
  const pictures = new Map([["ok", await png(1200, 600)], ["tall", await png(1200, 630)], ["small", await png(600, 300)]]);
  if (faults.share === "huge") pictures.set("huge", await noise());
  // A 2:1 picture whose header is whole and whose pixels run out: what a transfer that stopped early leaves.
  if (faults.share === "cut") pictures.set("noisy", await sharp(randomBytes(1200 * 600 * 3), { raw: { width: 1200, height: 600, channels: 3 } }).png().toBuffer());

  /** @param {string} path */
  const pageAt = (path) => {
    const canonical = faults.junk === "canonical" ? JUNK : faults.canonical === "other" ? "https://elsewhere.invalid/" : `${origin()}${path}`;
    const picture = faults.junk === "share" ? JUNK : faults.share === "elsewhere" ? `${options.elsewhere ?? "https://elsewhere.invalid"}/share.png` : `${origin()}/share.png`;
    const form = faults.form && path === "/about/" ? '<form action="/send" method="post"><input name="email"><button>Send</button></form>' : "";
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Product</title>
<template><link rel="canonical" href="https://elsewhere.invalid/"><meta name="twitter:image" content="https://elsewhere.invalid/share.png"></template>
${faults.canonical === "none" ? "" : `<link rel="canonical" href="${canonical}">`}${faults.canonical === "second" ? '<link rel="canonical" href="https://elsewhere.invalid/">' : ""}${faults.canonical === "based" ? '<base href="/deep/"><base href="/"><link rel="canonical" href="./">' : ""}
<meta property="og:image" content="${picture}"><meta name="twitter:card" content="summary_large_image">
${faults.frameAncestors === "meta" ? `<meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'">` : ""}
<link rel="stylesheet" href="/_astro/site.1a2b3c4d.css"><script type="module" src="/_astro/app.5e6f7a8b.js"></script></head>
<body><main><h1>Product</h1><p>${FILLER}</p>${form}</main></body></html>`;
  };

  /**
   * @param {http.ServerResponse | http2.Http2ServerResponse} response
   * @param {number} status
   * @param {Record<string, string>} headers
   * @param {string | Buffer} body
   * @param {string | undefined} accept what the client said it accepts
   */
  const send = (response, status, headers, body, accept) => {
    const text = /^(text\/|application\/(xml|javascript))|\+xml|javascript/.test(headers["content-type"] ?? "");
    let bytes = Buffer.from(body);
    const all = { ...headers };
    if (compress && text && /gzip/.test(accept ?? "")) {
      bytes = gzipSync(bytes);
      all["content-encoding"] = "gzip";
    }
    all["content-length"] = String(bytes.length);
    response.statusCode = status;
    for (const [name, value] of Object.entries(all)) response.setHeader(name, value);
    response.end(bytes);
  };

  /** @type {(request: http.IncomingMessage | http2.Http2ServerRequest, response: http.ServerResponse | http2.Http2ServerResponse) => void} */
  const handle = (request, response) => {
    const path = new URL(request.url ?? "/", "https://localhost").pathname;
    requests.push({ method: request.method, path, agent: String(request.headers["user-agent"] ?? ""), port: request.socket.localPort ?? 0 });
    if (path === faults.hang) return;
    const accept = String(request.headers["accept-encoding"] ?? "");
    /** @type {Record<string, string>} */
    const safe = {};
    if (hsts) safe["strict-transport-security"] = "max-age=31536000; includeSubDomains";
    if (nosniff) safe["x-content-type-options"] = "nosniff";
    if (frameAncestors === "none") safe["content-security-policy"] = "frame-ancestors 'none'";
    if (frameAncestors === "any") safe["content-security-policy"] = "frame-ancestors *";
    if (frameAncestors === "self") safe["content-security-policy"] = "frame-ancestors 'self'";
    if (frameAncestors === "own") safe["content-security-policy"] = `frame-ancestors ${origin()}`;
    if (frameAncestors === "other") safe["content-security-policy"] = "frame-ancestors https://framer.invalid";
    if (frameAncestors === "mixed") safe["content-security-policy"] = "frame-ancestors 'self' https://framer.invalid";
    if (frameAncestors === "scheme") safe["content-security-policy"] = "frame-ancestors https:";
    if (frameAncestors === "two-others") safe["content-security-policy"] = "frame-ancestors 'self' https://framer.invalid, frame-ancestors 'self' https://other.invalid";
    if (frameAncestors === "two-policies") safe["content-security-policy"] = "frame-ancestors https://framer.invalid, frame-ancestors 'none'";
    if (frameAncestors === "sameorigin") safe["x-frame-options"] = "SAMEORIGIN";
    if (frameAncestors === "x-frame-options") safe["x-frame-options"] = "DENY";
    const html = { "content-type": "text/html; charset=utf-8", "cache-control": faults.pageCache ?? "public, max-age=300", ...safe };
    const asset = { "cache-control": faults.assetCache ?? "public, max-age=31536000, immutable", ...safe };
    const other = { "cache-control": "no-cache", ...safe };
    const status = (/** @type {number} */ code, /** @type {string} */ location) => send(response, code, { ...html, location, "content-type": "text/plain" }, "", accept);
    if (path === "/") {
      if (faults.junk === "home-location") return status(301, JUNK);
      if (faults.redirectHome) return status(301, faults.redirectHome);
      if (faults.redirectAway) return status(301, faults.redirectAway);
      if (faults.homeStatus) return send(response, faults.homeStatus, html, "Not here", accept);
      return send(response, 200, html, pageAt("/"), accept);
    }
    if (path === faults.redirectHome || path === "/about/" || path === "/privacy/" || /^\/p\/\d+\/$/.test(path)) return send(response, 200, html, pageAt(path), accept);
    if (path === "/hop/") return status(301, `${origin()}/`);
    if (path === "/_astro/app.5e6f7a8b.js") return send(response, 200, { ...asset, "content-type": "text/javascript" }, SCRIPT, accept);
    if (path === "/_astro/site.1a2b3c4d.css") return send(response, 200, { ...asset, "content-type": "text/css" }, STYLE, accept);
    if (path === "/share.png" && faults.share !== "missing") {
      if (faults.share === "svg") return send(response, 200, { ...other, "content-type": "image/png" }, '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"/>', accept);
      if (faults.share === "cut") return send(response, 200, { ...other, "content-type": "image/png" }, (pictures.get("noisy") ?? Buffer.alloc(0)).subarray(0, 3000), accept);
      const key = faults.share === "huge" ? "huge" : faults.share === "tall" ? "tall" : faults.share === "small" ? "small" : "ok";
      const type = faults.share === "jpeg-as-png" ? "image/jpeg" : "image/png";
      return send(response, 200, { ...other, "content-type": type }, pictures.get(key) ?? Buffer.alloc(0), accept);
    }
    if (path === "/robots.txt" && faults.robots !== "missing") {
      if (faults.robots === "html") return send(response, 200, html, "<!doctype html><title>x</title>", accept);
      return send(response, 200, { ...other, "content-type": "text/plain; charset=utf-8" }, `User-agent: *\nAllow: /\n\n  Sitemap : ${origin()}/sitemap.xml\n`, accept);
    }
    if (path === "/sitemap.xml" && faults.sitemap !== "missing") {
      if (faults.sitemap === "html") return send(response, 200, html, "<!doctype html><title>x</title>", accept);
      const more = [...(faults.sitemap === "gone" ? [...GONE].map((gone) => `${origin()}${gone}`) : []),
        ...(faults.sitemap === "elsewhere" ? [`${options.elsewhere ?? "https://elsewhere.invalid"}/x/`] : []),
        ...Array.from({ length: faults.extraPages ?? 0 }, (_, index) => `${origin()}/p/${index + 1}/`)];
      if (faults.sitemap === "index") return send(response, 200, { ...other, "content-type": "application/xml" }, `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${origin()}/s1.xml</loc></sitemap></sitemapindex>`, accept);
      const urls = [`${origin()}/`, `${origin()}/about/`, `${origin()}/privacy/`, ...more];
      return send(response, 200, { ...other, "content-type": "application/xml" }, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `<url><loc>${url}</loc></url>`).join("\n")}\n</urlset>\n`, accept);
    }
    if (faults.notFound === "home") return send(response, 200, html, pageAt("/"), accept);
    if (faults.notFound === "redirect") return status(302, `${origin()}/`);
    return send(response, 404, html, "<!doctype html><title>Not found</title>", accept);
  };

  const secure = { ...keys };
  const server = faults.alpn === "http/1.1"
    ? https.createServer({ ...secure, ALPNProtocols: ["http/1.1"] }, handle)
    : http2.createSecureServer({ ...secure, allowHTTP1: true }, handle);
  /** @type {Set<import("node:net").Socket>} */
  const open = new Set();
  server.on("secureConnection", (socket) => {
    socket.setMaxSendFragment(fragment);
    open.add(socket);
    socket.once("close", () => open.delete(socket));
  });
  server.on("tlsClientError", () => {});
  await new Promise((done) => server.listen(0, "localhost", () => done(undefined)));
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  origin = () => `https://localhost:${port}`;

  // The plain-HTTP side. It is its own server, so the address a visitor types has a port to answer on.
  /** @type {http.Server | null} */
  let plain = null;
  let plainPort = 0;
  if (faults.plain !== "closed") {
    plain = http.createServer((request, response) => {
      requests.push({ method: request.method, path: request.url ?? "/", agent: String(request.headers["user-agent"] ?? ""), port: plainPort });
      if (faults.plain === "hang") return;
      if (faults.plain === "page") {
        response.setHeader("content-type", "text/html");
        return void response.end(pageAt("/"));
      }
      response.statusCode = 301;
      response.setHeader("location", faults.plainAway ?? (faults.junk === "plain-location" ? JUNK : faults.plain === "two-hops" ? `${origin()}/hop/` : `${origin()}/`));
      response.end();
    });
    await new Promise((done) => plain?.listen(0, "localhost", () => done(undefined)));
    plainPort = /** @type {import("node:net").AddressInfo} */ (plain.address()).port;
  } else {
    // A port that was free a moment ago, and answers with a refusal now.
    const probe = http.createServer();
    await new Promise((done) => probe.listen(0, "localhost", () => done(undefined)));
    plainPort = /** @type {import("node:net").AddressInfo} */ (probe.address()).port;
    await new Promise((done) => probe.close(() => done(undefined)));
  }
  return {
    address: `${origin()}/`,
    plain: `http://localhost:${plainPort}/`,
    requests,
    certificateFile: certificate(0).file,
    close: () => Promise.all([
      new Promise((done) => { for (const socket of open) socket.destroy(); server.close(() => done(undefined)); }),
      new Promise((done) => { if (!plain) return done(undefined); plain.closeAllConnections(); plain.close(() => done(undefined)); }),
    ]),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const faults = /** @type {Record<string, unknown>} */ ({});
  for (const argument of process.argv.slice(2)) {
    const [name, value = "true"] = argument.split("=");
    faults[name] = value === "true" ? true : value === "false" ? false : /^\d+$/.test(value) ? Number(value) : value;
  }
  const site = await startSite(faults);
  console.log(`Serving ${site.address} and ${site.plain}. Read it with:\n  NODE_EXTRA_CA_CERTS=${site.certificateFile} make live-check SITE=${site.address} HTTP=${site.plain}\nPress Control-C to stop.`);
  setInterval(() => {}, 1 << 30);
}
