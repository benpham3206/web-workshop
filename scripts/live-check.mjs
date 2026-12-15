// `make live-check SITE=https://...`: read the live site as a stranger does, and say whether its host keeps
// it fast, findable, and safe. `make verify` holds what the build controls. This holds what only the host
// controls: HTTP/2, compression, redirects, caching, TLS records, the files a link and a search engine read,
// and three safety headers. docs/reference/live-check-reference.md names the page behind each rule and the
// day it was read, and docs/reference/live-check-failures.md holds the gates.
//
// It needs no login, no key, and no tool from a host. It sends GET and nothing else, with a user agent that
// says what it is, asks for at most `--limit` of the sitemap's pages and a few dozen other files, and gives
// up on a file after `--timeout` seconds. It runs no script, so a form that a script adds is not seen.
// A file it could not read is "could not read", and the command does not pass.
import { randomBytes } from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import net from "node:net";
import { Duplex } from "node:stream";
import tls from "node:tls";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, gunzipSync, gzipSync, inflateSync } from "node:zlib";
import { decode, tags, words, writtenTags } from "./html.mjs";
import { SHARE_MAX_BYTES, SHARE_MIN_WIDTH, sitemapsNamed } from "./share.mjs";
import { unreadableAs } from "./unreadable.mjs";

/** @typedef {{ ok: true, url: string, status: number, headers: Record<string, string>, body: Buffer, wire: number, truncated: boolean, alpn: string, tls: string, records: number[] }} Reply */
/** @typedef {{ ok: false, url: string, kind: "certificate" | "tls" | "unreached" | "timeout" | "refused", code: string, reason: string }} Miss */
/** @typedef {Reply | Miss} Attempt */
/** @typedef {{ status: "pass" | "fail" | "warn" | "unread" | "na", seen: string, change?: string, form?: boolean }} Verdict */
/** @typedef {{ id: string, group: "Speed" | "Finding" | "Safety", says: string, source: string[], judge: (site: Site) => Verdict }} Rule */
/** @typedef {{ id: string, group: Rule["group"], says: string, status: Verdict["status"] | "advice", seen: string, change: string, because?: string }} Result */
/** @typedef {{ name: string, cannot: string[], limit: string, read: string[] }} Host */
/**
 * What `readSite` found, before any rule judges it.
 * @typedef {object} Site
 * @property {URL} posted the address the builder posts
 * @property {boolean} local whether the posted address is on this machine or its network, so only it and its plain-HTTP address are read
 * @property {Attempt[]} chain the posted address, then each redirect the host made, in order
 * @property {Miss | null} blocked set when no HTTPS connection could be read, which stops everything else
 * @property {Reply | null} page the home page, a 200 answer after the host's own redirects
 * @property {{ url: string | null, hops: Attempt[], note: string | null }} plain what `http://` did
 * @property {{ url: string, attempt: Attempt }[]} assets files under _astro/ the home page names
 * @property {number} assetsNamed how many such files it names
 * @property {Attempt | "base" | null} robots robots.txt, or why it was not read
 * @property {{ url: string | null, attempt: Attempt | null, note: string | null }} sitemap
 * @property {string[]} locs every address the sitemap lists
 * @property {{ url: string, attempt: Attempt }[]} pages the sitemap's pages that were read
 * @property {string[]} offsite addresses the sitemap lists on another origin, never fetched
 * @property {number} skipped addresses past the limit, not read
 * @property {{ url: string | null, attempt: Attempt | null, facts: { format: string, width: number, height: number } | { error: string } | null, note: string | null, unaddressed: boolean }} share
 * @property {Attempt | null} missing the answer for an address that does not exist
 * @property {number} limit
 * @property {number} files how many files were asked for
 */

/** The same on every run, and it holds nothing about whoever runs it. */
export const USER_AGENT = "web-workshop-live-check/1 (reads one site's pages and headers with GET; no login, no cookies)";
export const LIMITS = {
  /** The sitemap's pages read, unless `--limit` says another number. */
  pages: 100,
  /** Seconds each file may take, in milliseconds. */
  timeoutMs: 10_000,
  /** Files asked for beyond the sitemap's pages: redirects, scripts and styles, robots.txt, the sitemap, the picture, and the not-found probe. */
  otherFiles: 30,
  /** Files under _astro/ read. */
  assets: 6,
  /** Bytes of a text file read. A larger one is cut and reported. */
  textBytes: 4 * 1024 * 1024,
};
/** The bytes a new connection sends before it waits to hear back: min(10 segments, max(2 segments, 14,600)) (RFC 6928, read 2026-12-14). */
const WINDOW = 14_600;
/** Ten minutes, the longest a browser may keep a page without asking again. GitHub Pages sends the same. */
const PAGE_LIFE = 600;
/** One year, the longest cache the workshop asks for a file whose name holds its hash. */
const YEAR = 31_536_000;
/** The smallest text file the compression rule asks about. Smaller ones fit in one packet. */
const SMALL = 1024;

// --- Where the command may connect ------------------------------------------------------------------

/** @typedef {[string, number, "ipv4" | "ipv6"]} Subnet */

/**
 * Address ranges that name this machine or a network around it, each with the word a finding uses. A name
 * that resolves into one is not a place a public site's redirect, page, or picture may send the command.
 * @type {[string, Subnet[]][]}
 */
const RANGES = [
  ["unspecified", [["0.0.0.0", 8, "ipv4"], ["::", 128, "ipv6"]]],
  ["loopback", [["127.0.0.0", 8, "ipv4"], ["::1", 128, "ipv6"]]],
  ["private", [["10.0.0.0", 8, "ipv4"], ["172.16.0.0", 12, "ipv4"], ["192.168.0.0", 16, "ipv4"], ["fec0::", 10, "ipv6"]]],
  ["shared address space", [["100.64.0.0", 10, "ipv4"]]],
  ["link-local", [["169.254.0.0", 16, "ipv4"], ["fe80::", 10, "ipv6"]]],
  ["unique-local", [["fc00::", 7, "ipv6"]]],
];
const NOT_PUBLIC = RANGES.map(([name, subnets]) => {
  const list = new net.BlockList();
  for (const [address, prefix, family] of subnets) list.addSubnet(address, prefix, family);
  return { name, list };
});

/**
 * Why an address is not one to connect to from a public site, or null when it is public. An IPv4 address
 * written inside an IPv6 one (::ffff:127.0.0.1, or ::ffff:7f00:1) is judged as the IPv4 address it holds.
 * @param {string} address an IPv4 or IPv6 address, with or without the brackets and a zone
 * @returns {string | null} the kind of range it is in
 */
export function notPublic(address) {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const family = net.isIP(bare);
  if (!family) return null;
  return NOT_PUBLIC.find(({ list }) => list.check(bare, family === 4 ? "ipv4" : "ipv6"))?.name ?? null;
}

/** @param {URL} url the host and port a connection to it uses */
const hostPort = (url) => `${url.hostname.replace(/^\[|\]$/g, "")}:${url.port || (url.protocol === "http:" ? "80" : "443")}`;

/**
 * What the command may connect to. When the posted address is public, any host, as long as the address the
 * connection uses is public: a name is judged by the answer the connection gets, so a name that answers
 * differently the second time is refused the second time. When the posted address is on this machine or its
 * network, which is how the command is tried, only that host and port and the plain-HTTP address given
 * beside it. Each connection asks, so a redirect, the sitemap, the picture, and a script all pass here.
 * @typedef {object} Guard
 * @property {boolean} local whether the posted address is local
 * @property {(url: URL) => string | null} refusal why a connection to this address is not made, from what the address says, or null
 * @property {net.LookupFunction} lookup the connection's name lookup, which refuses an answer that is not public
 * @property {(options: { host: string, port: number }) => net.Socket} connect
 */

/**
 * @param {URL} posted
 * @param {string[]} plain the plain-HTTP addresses the command may read in a local run
 * @param {{ lookup?: typeof dns.lookup, connect?: (options: { host: string, port: number, lookup: net.LookupFunction }) => net.Socket }} [seams]
 *   `lookup` and `connect` stand in for DNS and the socket, so a test can give a name a public address and still reach a server here
 * @returns {Promise<Guard>}
 */
async function guardFor(posted, plain, { lookup: resolve = dns.lookup, connect = net.connect } = {}) {
  const host = posted.hostname.replace(/^\[|\]$/g, "");
  /** @type {string[]} */
  const answers = net.isIP(host) ? [host] : await new Promise((done) => resolve(host, { all: true }, (error, found) => done(error ? [] : /** @type {dns.LookupAddress[]} */ (found).map((one) => one.address))));
  const local = answers.some((address) => notPublic(address) !== null);
  const allowed = new Set([hostPort(posted), ...plain.flatMap((address) => { try { return [hostPort(new URL(address))]; } catch { return []; } })]);
  /** @type {net.LookupFunction} */
  const lookup = (hostname, options, callback) => {
    resolve(hostname, options, (error, found, family) => {
      if (error || local) return callback(error, /** @type {never} */ (found), /** @type {never} */ (family));
      const list = typeof found === "string" ? [{ address: found }] : found;
      const bad = list.map((one) => ({ address: one.address, kind: notPublic(one.address) })).find((one) => one.kind);
      if (bad) return callback(Object.assign(new Error(`${hostname} answered ${bad.address}, a ${bad.kind} address`), { code: "EREFUSED" }), /** @type {never} */ (undefined), /** @type {never} */ (undefined));
      return callback(null, /** @type {never} */ (found), /** @type {never} */ (family));
    });
  };
  return {
    local,
    lookup,
    refusal(url) {
      if (local) return allowed.has(hostPort(url)) ? null : `${hostPort(url)} is not ${[...allowed].join(" or ")}, and a run on a local address reads nothing else`;
      const kind = notPublic(url.hostname);
      return kind ? `${url.hostname} is a ${kind} address` : null;
    },
    connect: (options) => connect({ ...options, lookup }),
  };
}

// --- Reading the connection -------------------------------------------------------------------------

/**
 * The size on the wire of each whole TLS record that starts at or after `from`. A TLS record has a
 * five-byte header: its type, a two-byte version, and a two-byte length of what follows (RFC 8446,
 * sections 5.1 and 5.2, read 2026-12-14). A record cut short by the end of the bytes is not counted.
 * @param {Buffer} bytes everything the server sent, from its first byte
 * @param {number} [from]
 * @returns {number[]}
 */
export function recordSizes(bytes, from = 0) {
  /** @type {number[]} */
  const sizes = [];
  for (let at = 0; at + 5 <= bytes.length;) {
    const size = 5 + bytes.readUInt16BE(at + 3);
    if (at + size > bytes.length) break;
    if (at >= from) sizes.push(size);
    at += size;
  }
  return sizes;
}

/** Passes bytes between a socket and TLS, and keeps a copy of what the server sent. */
class Tap extends Duplex {
  /** @param {net.Socket} raw */
  constructor(raw) {
    super();
    this.raw = raw;
    /** @type {Buffer[]} */
    this.sent = [];
    this.total = 0;
    raw.on("data", (chunk) => {
      this.sent.push(chunk);
      this.total += chunk.length;
      if (!this.push(chunk)) raw.pause();
    });
    raw.on("end", () => this.push(null));
    raw.on("error", (error) => this.destroy(error));
    raw.on("close", () => this.destroy());
  }

  _read() {
    this.raw.resume();
  }

  /** @type {Duplex["_write"]} */
  _write(chunk, _encoding, done) {
    this.raw.write(chunk, done);
  }

  /** @param {(error?: Error | null) => void} done */
  _final(done) {
    this.raw.end(done);
  }

  /** @type {Duplex["_destroy"]} */
  _destroy(error, done) {
    this.raw.destroy();
    done(error);
  }
}

/** The address a Location header names, or null when it names none. @param {string | undefined} location @param {string} from */
function target(location, from) {
  try {
    return location ? new URL(location, from) : null;
  } catch {
    return null;
  }
}

const seconds = (/** @type {number} */ ms) => (ms % 1000 === 0 ? `${ms / 1000} seconds` : `${ms} ms`);

/**
 * @param {unknown} error
 * @returns {{ kind: Miss["kind"], code: string, reason: string }}
 */
function classify(error) {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  const message = error instanceof Error ? error.message : String(error);
  const certificate = /^(DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|CERT_[A-Z_]+|UNABLE_TO_[A-Z_]+|ERR_TLS_CERT_ALTNAME_INVALID)$/.test(code);
  const secure = /^ERR_SSL|^ERR_TLS|SSL|TLS/.test(code) || /ssl|tls/i.test(message);
  const kind = code === "EREFUSED" ? "refused" : certificate ? "certificate" : secure ? "tls" : "unreached";
  return { kind, code, reason: `${code ? `${code}: ` : ""}${message}` };
}

/**
 * @param {Buffer} wire
 * @param {string} encoding
 */
function unpack(wire, encoding) {
  try {
    const limit = { maxOutputLength: 16 * 1024 * 1024 };
    if (encoding === "gzip" || encoding === "x-gzip") return gunzipSync(wire, limit);
    if (encoding === "br") return brotliDecompressSync(wire, limit);
    if (encoding === "deflate") return inflateSync(wire, limit);
  } catch {
    return wire;
  }
  return wire;
}

/**
 * One GET over HTTPS on a connection of its own. It offers HTTP/2 and HTTP/1.1, reads which the server
 * picked, and keeps the size of every TLS record the server sent after the request. It follows no redirect.
 * The guard decides first whether the address may be connected to at all, and then whether the address
 * the name resolves to may be.
 * @param {string} address
 * @param {{ timeoutMs: number, ca?: string | Buffer, maxBytes?: number, guard: Guard }} options
 * @returns {Promise<Attempt>}
 */
function get(address, { timeoutMs, ca, maxBytes = LIMITS.textBytes, guard }) {
  const url = new URL(address);
  const refusal = guard.refusal(url);
  if (refusal) return Promise.resolve(/** @type {Attempt} */ ({ ok: false, url: url.href, kind: "refused", code: "EREFUSED", reason: refusal }));
  return new Promise((resolve) => {
    let settled = false;
    /** @type {net.Socket | undefined} */
    let raw;
    /** @param {Attempt} value */
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      raw?.destroy();
      resolve(value);
    };
    /** @param {Miss["kind"]} kind @param {string} code @param {string} reason */
    const miss = (kind, code, reason) => finish({ ok: false, url: url.href, kind, code, reason });
    const timer = setTimeout(() => miss("timeout", "ETIMEDOUT", `no answer within ${seconds(timeoutMs)}`), timeoutMs);
    const failed = (/** @type {unknown} */ error) => {
      const found = classify(error);
      miss(found.kind, found.code, found.reason);
    };
    const host = url.hostname.replace(/^\[|\]$/g, "");
    /** @type {tls.TLSSocket} */
    let socket;
    /** @type {Tap} */
    let tap;
    try {
      raw = guard.connect({ host, port: Number(url.port) || 443 });
      raw.on("error", failed);
      tap = new Tap(raw);
      socket = tls.connect({ socket: tap, servername: net.isIP(host) ? undefined : host, ALPNProtocols: ["h2", "http/1.1"], ca });
    } catch (error) {
      failed(error);
      return;
    }
    socket.on("error", failed);
    socket.once("secureConnect", () => {
      const mark = tap.total;
      const alpn = socket.alpnProtocol || "";
      /** @type {Buffer[]} */
      const chunks = [];
      let got = 0;
      let truncated = false;
      /** @param {number} status @param {Record<string, string>} headers */
      const done = (status, headers) => {
        const wire = Buffer.concat(chunks);
        const body = unpack(wire, (headers["content-encoding"] ?? "").toLowerCase());
        finish({ ok: true, url: url.href, status, headers, body, wire: wire.length, truncated, alpn, tls: socket.getProtocol() ?? "", records: recordSizes(Buffer.concat(tap.sent), mark) });
      };
      /** @param {Buffer} chunk @returns {boolean} whether to keep reading */
      const take = (chunk) => {
        got += chunk.length;
        chunks.push(chunk);
        if (got <= maxBytes) return true;
        truncated = true;
        return false;
      };
      const headers = { "user-agent": USER_AGENT, accept: "*/*", "accept-encoding": "gzip, br" };
      const path = `${url.pathname}${url.search}`;
      if (alpn === "h2") {
        const session = http2.connect(`https://${url.host}`, { createConnection: () => socket });
        session.on("error", failed);
        const request = session.request({ ":method": "GET", ":path": path, ...headers });
        /** @type {Record<string, string>} */
        let answer = {};
        let status = 0;
        request.once("response", (received) => {
          status = Number(received[":status"]);
          answer = Object.fromEntries(Object.entries(received).filter(([name]) => !name.startsWith(":")).map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : String(value)]));
        });
        request.on("data", (/** @type {Buffer} */ chunk) => { if (!take(chunk)) { request.close(); done(status, answer); } });
        request.once("end", () => done(status, answer));
        request.on("error", failed);
      } else {
        const request = https.request({ createConnection: () => socket, method: "GET", host: url.hostname, port: url.port, path, headers: { ...headers, host: url.host, connection: "close" } }, (response) => {
          const answer = Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : String(value ?? "")]));
          response.on("data", (chunk) => { if (!take(chunk)) done(response.statusCode ?? 0, answer); });
          response.once("end", () => done(response.statusCode ?? 0, answer));
          response.on("error", failed);
        });
        request.on("error", failed);
        request.end();
      }
    });
  });
}

/**
 * One GET over plain HTTP, for the address a link posted without a scheme opens. It follows no redirect.
 * The guard speaks first, as it does for `get`.
 * @param {string} address
 * @param {number} timeoutMs
 * @param {Guard} guard
 * @returns {Promise<Attempt>}
 */
function getPlain(address, timeoutMs, guard) {
  const refusal = guard.refusal(new URL(address));
  if (refusal) return Promise.resolve(/** @type {Attempt} */ ({ ok: false, url: address, kind: "refused", code: "EREFUSED", reason: refusal }));
  return new Promise((resolve) => {
    let settled = false;
    /** @type {http.ClientRequest | undefined} */
    let request;
    /** @param {Attempt} value */
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request?.destroy();
      resolve(value);
    };
    const timer = setTimeout(() => finish({ ok: false, url: address, kind: "timeout", code: "ETIMEDOUT", reason: `no answer within ${seconds(timeoutMs)}` }), timeoutMs);
    request = http.get(address, { agent: false, lookup: guard.lookup, headers: { "user-agent": USER_AGENT, accept: "*/*" } }, (response) => {
      const headers = Object.fromEntries(Object.entries(response.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(", ") : String(value ?? "")]));
      /** @type {Buffer[]} */
      const chunks = [];
      let got = 0;
      const done = () => finish({ ok: true, url: address, status: response.statusCode ?? 0, headers, body: Buffer.concat(chunks), wire: got, truncated: false, alpn: "", tls: "", records: [] });
      response.on("data", (chunk) => { got += chunk.length; if (got <= 65_536) chunks.push(chunk); else done(); });
      response.once("end", done);
      response.once("error", () => done());
    });
    request.on("error", (error) => {
      const found = classify(error);
      finish({ ok: false, url: address, kind: found.kind === "refused" ? "refused" : "unreached", code: found.code, reason: found.reason });
    });
  });
}

// --- Reading the pages ------------------------------------------------------------------------------

/** @param {string} html */
const canonicalsOf = (html) => writtenTags(html, "link").filter(({ attributes }) => words(attributes.rel).includes("canonical")).map(({ attributes }) => attributes.href ?? "");
/** The address that the relative ones on a page start from: its first base, when that is one a browser takes. @param {string} html @param {string} url */
const baseOf = (html, url) => {
  const first = writtenTags(html, "base").find(({ attributes, shadow }) => attributes.href !== undefined && !shadow);
  const base = target(first?.attributes.href, url);
  return base && !["data:", "javascript:"].includes(base.protocol) ? base.href : url;
};
/** @param {string} html @param {string} key */
const metaOf = (html, key) => writtenTags(html, "meta").find(({ attributes }) => (attributes.property ?? attributes.name ?? "").toLowerCase() === key)?.attributes.content ?? null;
/**
 * The files under _astro/ a page names, wherever it names them: in a tag, in a script, or in a stylesheet. It walks
 * the page once, because a pattern that looks for the start of an address takes minutes on a page made to be slow.
 * @param {string} html
 * @returns {string[]}
 */
export function assetAddresses(html) {
  const found = new Set();
  for (let at = html.indexOf("/_astro/"), read = 0; at !== -1; at = html.indexOf("/_astro/", read)) {
    let start = at;
    while (start > read && !/["'\s()<>=,;]/.test(html[start - 1])) start -= 1;
    const rest = /[^"'\s()<>?#,]+/y;
    rest.lastIndex = at;
    read = at + (rest.exec(html)?.[0].length ?? 0);
    const address = /^.+\.(?:m?js|css)/.exec(html.slice(start, read))?.[0];
    if (address && address.length < 2_048) found.add(address);
  }
  return [...found];
}
/** A form, or something a visitor types into. Comments, scripts, and styles are left out. @param {string} html */
const hasControls = (html) => tags(html, "form", "input", "select", "textarea").length > 0;

/** @param {Attempt | "base" | null} attempt @returns {attempt is Reply} */
const answered = (attempt) => typeof attempt === "object" && attempt !== null && attempt.ok;
/** The pages that answered 200 with HTML: the home page, then the sitemap's pages. @param {Site} site @returns {{ url: string, reply: Reply }[]} */
function pagesRead(site) {
  const all = [...(site.page ? [{ url: site.page.url, attempt: /** @type {Attempt} */ (site.page) }] : []), ...site.pages];
  return all.flatMap(({ url, attempt }) => (attempt.ok && attempt.status === 200 && /html/i.test(attempt.headers["content-type"] ?? "") ? [{ url, reply: attempt }] : []));
}

/**
 * Reads the site the way a stranger does. It returns what it found, and judges nothing.
 * @param {string} address the posted address
 * @param {{ ca?: string | Buffer, http?: string, timeoutMs?: number, limit?: number, lookup?: typeof dns.lookup, connect?: (options: { host: string, port: number, lookup: net.LookupFunction }) => net.Socket }} [options]
 *   `ca` trusts one more certificate, `http` is the plain-HTTP address when the site is on a port, and `lookup`
 *   and `connect` stand in for DNS and the socket in a test
 * @returns {Promise<Site>}
 */
export async function readSite(address, options = {}) {
  const { ca, timeoutMs = LIMITS.timeoutMs, limit = LIMITS.pages } = options;
  const posted = new URL(address);
  posted.hash = "";
  // What a link posted without a scheme opens.
  const plainAddress = options.http ?? (posted.port ? null : `http://${posted.host}${posted.pathname}`);
  const guard = await guardFor(posted, plainAddress ? [plainAddress] : [], options);
  let files = 0;
  const read = (/** @type {string} */ url, /** @type {number} */ maxBytes = LIMITS.textBytes) => { files += 1; return get(url, { timeoutMs, ca, maxBytes, guard }); };
  /** @type {Site} */
  const site = {
    posted, local: guard.local, chain: [], blocked: null, page: null, plain: { url: null, hops: [], note: null }, assets: [], assetsNamed: 0, robots: null,
    sitemap: { url: null, attempt: null, note: null }, locs: [], pages: [], offsite: [], skipped: 0,
    share: { url: null, attempt: null, facts: null, note: null, unaddressed: false }, missing: null, limit, files: 0,
  };

  // The posted address, and each redirect the host makes from it, up to four.
  for (let next = posted.href, hop = 0; hop < 5; hop += 1) {
    const reply = await read(next);
    site.chain.push(reply);
    if (!reply.ok) break;
    const to = reply.status >= 300 && reply.status <= 399 ? target(reply.headers.location, reply.url) : null;
    if (to?.protocol !== "https:") break;
    next = to.href;
  }
  const first = site.chain[0];
  if (!first.ok) {
    site.blocked = first;
    site.files = files;
    return site;
  }
  const last = site.chain.at(-1);
  if (last?.ok && last.status === 200) site.page = last;

  if (!plainAddress) site.plain.note = `The site is on port ${posted.port}, so its plain http address is not known. Give it with HTTP=http://host:port/.`;
  else {
    site.plain.url = plainAddress;
    for (let at = plainAddress, hop = 0; hop < 5; hop += 1) {
      files += 1;
      const reply = await getPlain(at, timeoutMs, guard);
      site.plain.hops.push(reply);
      const to = reply.ok && reply.status >= 300 && reply.status <= 399 ? target(reply.headers.location, at) : null;
      if (!to) break;
      at = to.href;
      if (at.startsWith("https:")) break;
    }
  }
  if (!site.page) {
    site.files = files;
    return site;
  }

  const home = new URL(site.page.url);
  const html = site.page.body.toString("utf8");
  // The site's own folder: where the posted address is, or where it ended up when it names the folder without its slash.
  const base = new URL(".", posted.pathname.endsWith("/") ? posted : home);
  const sameOrigin = (/** @type {string} */ url) => new URL(url).origin === home.origin;

  // Files under _astro/ that the home page names.
  const named = [...new Set(assetAddresses(html).flatMap((address) => target(address, baseOf(html, home.href))?.href ?? []))].filter(sameOrigin);
  site.assetsNamed = named.length;
  for (const url of named.slice(0, LIMITS.assets)) site.assets.push({ url, attempt: await read(url) });

  // robots.txt is read at the top of the host (RFC 9309, section 2.3), so a site under a base path has none.
  site.robots = base.pathname === "/" ? await read(new URL("/robots.txt", home).href) : "base";

  // The sitemap robots.txt names, or sitemap.xml beside the home page.
  const listed = answered(site.robots) && site.robots.status === 200 ? sitemapsNamed(site.robots.body.toString("utf8"))[0] : undefined;
  const where = new URL(listed ?? "sitemap.xml", listed ? home : base);
  site.sitemap.url = where.href;
  if (where.origin !== home.origin) site.sitemap.note = `robots.txt names a sitemap at ${where.origin}, another site, so it was not fetched.`;
  else site.sitemap.attempt = await read(where.href);
  const map = site.sitemap.attempt;
  if (answered(map) && map.status === 200 && !map.truncated && /<urlset\b/i.test(map.body.toString("utf8"))) {
    site.locs = [...map.body.toString("utf8").matchAll(/<loc>([^<]*)<\/loc>/gi)].map((match) => decode(match[1].trim()));
    const others = [...new Set(site.locs)].filter((url) => url !== posted.href && url !== home.href);
    const here = (/** @type {string} */ url) => unreadableAs(false, () => sameOrigin(url));
    site.offsite = others.filter((url) => !here(url));
    const candidates = others.filter(here);
    for (const url of candidates.slice(0, limit)) site.pages.push({ url, attempt: await read(url) });
    site.skipped = Math.max(0, candidates.length - limit);
  }

  // The share picture: twitter:image, which X falls back from to og:image (X's markup reference, read 2026-12-14).
  const picture = metaOf(html, "twitter:image") ?? metaOf(html, "og:image");
  if (picture) {
    const url = target(picture, home.href);
    site.share.url = url?.href ?? picture;
    if (!url) site.share.unaddressed = true;
    else if (url.origin !== home.origin) site.share.note = `The picture is at ${url.origin}, another site, so it was not fetched.`;
    else {
      site.share.attempt = await read(url.href, SHARE_MAX_BYTES + 1);
      const reply = site.share.attempt;
      if (reply.ok && reply.status === 200 && !reply.truncated) {
        try {
          const { default: sharp } = await import("sharp");
          // The header alone says a size, whatever follows it, so the picture is decoded whole: a transfer that stopped
          // early leaves a whole header and too few pixels, and a visitor's picture would not show.
          const { format, width, height } = await sharp(reply.body).metadata();
          await sharp(reply.body).raw().toBuffer();
          site.share.facts = { format: String(format), width: width ?? 0, height: height ?? 0 };
        } catch (error) {
          site.share.facts = { error: error instanceof Error ? error.message : String(error) };
        }
      }
    }
  }

  // An address no site has.
  site.missing = await read(new URL(`web-workshop-live-check-${randomBytes(6).toString("hex")}/`, base).href);
  site.files = files;
  return site;
}

// --- The rules --------------------------------------------------------------------------------------

const kb = (/** @type {number} */ bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const count = (/** @type {number} */ n) => n.toLocaleString("en-US");
const where = (/** @type {string} */ url) => { const { pathname, search } = new URL(url); return `${pathname}${search}`; };
/** @param {string[]} items */
const some = (items) => (items.length > 3 ? `${items.slice(0, 3).join(", ")}, and ${items.length - 3} more` : items.join(", "));
/** @param {Attempt} attempt */
const unread = (attempt) => (attempt.ok ? `${where(attempt.url)} answered ${attempt.status}` : `${where(attempt.url) || attempt.url} gave ${attempt.reason}`);
/** A file that could not be read, as a verdict. @param {Attempt} attempt @returns {Verdict} */
const couldNot = (attempt) => ({ status: "unread", seen: `could not read: ${unread(attempt)}.` });
/** An answer that says the host is slowing the command down, which is not a finding about the site. @param {Attempt} attempt */
const limited = (attempt) => attempt.ok && attempt.status === 429;
/** The Cache-Control directives. One given twice with two values has none a browser must follow, so it reads as neither.
    @param {string | undefined} value */
function directives(value) {
  /** @type {Map<string, string>} */
  const found = new Map();
  // A comma inside quotes is part of a value.
  for (const part of (value ?? "").toLowerCase().match(/(?:"(?:\\.|[^"\\])*"|[^,])+/g) ?? []) {
    const [name, ...rest] = part.trim().split(/\s*=\s*/);
    const given = rest.join("=").replace(/^"(.*)"$/, "$1");
    if (name) found.set(name, found.has(name) && found.get(name) !== given ? "given twice" : given);
  }
  return found;
}
/** A directive's whole seconds, or NaN. @param {string | undefined} value */
const lasts = (value) => (/^\d+$/.test(value ?? "") ? Number(value) : NaN);
const TEXT = /^text\/|javascript|json|xml/i;
const COMPRESSED = new Set(["gzip", "x-gzip", "br", "zstd", "deflate"]);

/**
 * The safety rules differ only in the header they read.
 * @param {Site} site
 * @param {string} header what to name
 * @param {(reply: Reply, url: string) => boolean | string} has whether the page's answer carries it; a string says what is wrong with one it carries
 * @param {string} change
 * @returns {Verdict}
 */
function safety(site, header, has, change) {
  const pages = pagesRead(site);
  if (!pages.length) return { status: "unread", seen: "could not read: the home page did not answer 200 with HTML." };
  const judged = pages.map(({ url, reply }) => ({ url, reply, found: has(reply, url) }));
  const missing = judged.filter(({ found }) => found !== true);
  const forms = pages.filter(({ reply }) => hasControls(reply.body.toString("utf8")));
  if (!missing.length) return { status: "pass", seen: `All ${pages.length} pages read send ${header}.` };
  const absent = missing.filter(({ found }) => found === false);
  const wrong = [...new Set(missing.flatMap(({ found }) => (typeof found === "string" ? [found] : [])))];
  const lacking = `${[
    ...(absent.length ? [`No ${header} on ${some(absent.map(({ url }) => where(url)))}`] : []),
    ...wrong.map((text) => `${text} on ${some(missing.filter(({ found }) => found === text).map(({ url }) => where(url)))}`),
  ].join("; ")} (${missing.length} of ${pages.length} read).`;
  if (forms.length) return { status: "fail", form: true, seen: `${lacking} A form, input, select, or textarea is on ${some(forms.map(({ url }) => where(url)))}, so this is a failure.`, change };
  return { status: "warn", form: false, seen: `${lacking} There is no form, input, select, or textarea on any page read, so this does not fail the check.`, change: `${change} Do it before the site adds a form.` };
}

/**
 * The frame-ancestors sources of each Content-Security-Policy in one answer, a list for each policy that has the directive.
 * A policy names the directive once; the first counts, as in a browser.
 * @param {Reply} reply
 * @returns {string[][]}
 */
function frameAncestors(reply) {
  return (reply.headers["content-security-policy"] ?? "").split(",").flatMap((policy) => {
    for (const directive of policy.split(";")) {
      const [name, ...sources] = directive.trim().split(/\s+/);
      if (name.toLowerCase() === "frame-ancestors") return [sources];
    }
    return [];
  });
}

/**
 * The other sites that may frame a page, as the sources that let them, or none. A page is framed only where every policy
 * allows it, so a source counts only while each other policy has one that can name the same site.
 * @param {string[][]} policies the sources of each policy
 * @param {string} origin the origin of the page they are sent with
 */
export function framers(policies, origin) {
  // Only two sources that each name one host, and not the same one, can never allow one site. Any other pair is taken to,
  // a wildcard, a bare scheme, or a source that cannot be read among them, so a doubt is reported and never passed.
  const hostOf = (/** @type {string} */ source) => (/[*']|^[a-z][a-z0-9+.-]*:$/i.test(source) ? null
    : unreadableAs(null, () => new URL(/:\/\//.test(source) ? source : `https://${source}`).hostname));
  let open = [""];
  for (const sources of policies) {
    const others = sources.filter((source) => !framesOnlyItself(source, origin));
    open = [...new Set(open.flatMap((held) => others.flatMap((source) => {
      const [one, two] = [held && hostOf(held), hostOf(source)];
      if (!one) return [source];
      return two === null || one === two ? [held] : [];
    })))];
  }
  return open.filter(Boolean);
}

/**
 * Whether a frame-ancestors source lets only this site frame the page: 'none', 'self', or the page's own origin,
 * written with or without its scheme. A host with a wildcard, a bare scheme, and every other host do not.
 * @param {string} source
 * @param {string} origin the origin of the page it is sent with
 */
export function framesOnlyItself(source, origin) {
  if (/^'(?:none|self)'$/i.test(source)) return true;
  if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) return false;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(source) ? source : `https://${source}`).origin === origin;
  } catch {
    return false;
  }
}

/** Every file the command asked for, answered or not. @param {Site} site @returns {Attempt[]} */
const attemptsOf = (site) => [
  ...site.chain, ...site.plain.hops, ...site.assets.map(({ attempt }) => attempt), site.robots, site.sitemap.attempt,
  ...site.pages.map(({ attempt }) => attempt), site.share.attempt, site.missing,
].filter((attempt) => typeof attempt === "object" && attempt !== null);

/** @type {Rule[]} */
export const RULES = [
  {
    id: "https", group: "Speed", says: "A visitor reaches the site over HTTPS with a certificate their browser trusts.",
    source: ["none read: the command reads the TLS connection's own answers"],
    judge(site) {
      const first = site.chain[0];
      if (first.ok) return { status: "pass", seen: `${first.tls || "TLS"} with a certificate this machine trusts.` };
      if (first.kind === "certificate" || first.kind === "tls") {
        return { status: "fail", seen: `The TLS connection failed with ${first.reason}.`, change: "Serve the site over HTTPS with a certificate from a public authority, issued for this exact name and not expired." };
      }
      return { status: "unread", seen: `could not read: ${first.reason}.` };
    },
  },
  {
    id: "http2", group: "Speed", says: "The connection agrees on HTTP/2, the protocol the workshop's first-paint model assumes.",
    source: ["none read: the command reads which protocol the TLS connection agreed to (ALPN)", "none read: tooling/first-paint.mjs models HTTP/2 over TLS"],
    judge(site) {
      const first = site.chain[0];
      if (!first.ok) return couldNot(first);
      if (first.alpn === "h2") return { status: "pass", seen: `The connection agreed on h2 over ${first.tls}.` };
      return {
        status: "fail", seen: `The connection agreed on ${first.alpn || "no protocol, so HTTP/1.1"}.`,
        change: "Turn on HTTP/2 at the host. HTTP/3 is not read here, because Node 22 has no QUIC client, so a host that serves it is judged by the connection this command can open.",
      };
    },
  },
  {
    id: "compression", group: "Speed", says: "Text arrives compressed with gzip or Brotli.",
    source: ["MDN, Content-Encoding (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Encoding), read 2026-12-14"],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      const files = [{ url: site.page.url, reply: site.page }, ...site.assets.flatMap(({ url, attempt }) => (attempt.ok && attempt.status === 200 ? [{ url, reply: attempt }] : []))]
        .filter(({ reply }) => TEXT.test(reply.headers["content-type"] ?? "") && reply.body.length >= SMALL);
      const plain = files.filter(({ reply }) => !COMPRESSED.has((reply.headers["content-encoding"] ?? "").toLowerCase()));
      if (!plain.length) return { status: "pass", seen: `The home page is ${kb(site.page.body.length)} unpacked and ${kb(site.page.wire)} on the wire, and ${files.length} text files read are compressed.` };
      const lines = plain.slice(0, 3).map(({ url, reply }) => `${where(url)} is ${kb(reply.body.length)} with no content-encoding, and gzip would send ${kb(gzipSync(reply.body).length)}`);
      return { status: "fail", seen: `${lines.join("; ")}.`, change: "Turn on gzip or Brotli at the host for HTML, CSS, and JavaScript." };
    },
  },
  {
    id: "address-answers", group: "Speed", says: "The address you post answers with the page itself, with no redirect of the host's own, because each redirect delays the page.",
    source: ["web.dev, Optimize TTFB (web.dev/articles/optimize-ttfb), read 2026-12-14"],
    judge(site) {
      const first = site.chain[0];
      if (!first.ok) return couldNot(first);
      if (limited(first)) return { status: "unread", seen: "could not read: the host answered 429, which asks the command to slow down." };
      if (first.status === 200) return { status: "pass", seen: `${site.posted.href} answers 200 with the page, and no redirect.` };
      if (first.status >= 300 && first.status < 400) {
        return {
          status: "fail", seen: `${site.posted.href} answers ${first.status} and sends the visitor to ${first.headers.location ?? "nowhere"}.`,
          change: "Post the address the host redirects to, or change the host so the posted address answers with the page. A trailing slash or an added www is the usual cause.",
        };
      }
      return { status: "fail", seen: `${site.posted.href} answers ${first.status}, not the page.`, change: "Make the posted address answer 200 with the home page." };
    },
  },
  {
    id: "http-one-hop", group: "Speed", says: "A link posted without a scheme costs one hop, and that hop goes straight to the posted https address.",
    source: ["web.dev, Optimize TTFB (web.dev/articles/optimize-ttfb), read 2026-12-14"],
    judge(site) {
      if (site.plain.note) return { status: "unread", seen: `could not read: ${site.plain.note}` };
      const [first] = site.plain.hops;
      const url = site.plain.url ?? "http://";
      if (!first) return { status: "unread", seen: "could not read: http:// was not asked for." };
      if (!first.ok) {
        if (first.code === "ECONNREFUSED") return { status: "fail", seen: `${url} refused the connection.`, change: "Answer on port 80 with one redirect to the https address, so a link posted without https:// opens." };
        return { status: "unread", seen: `could not read: ${url} gave ${first.reason}.` };
      }
      if (limited(first)) return { status: "unread", seen: "could not read: the host answered 429, which asks the command to slow down." };
      const change = "Answer http:// with one redirect to the posted https address, and nothing else.";
      if (first.status >= 200 && first.status < 300) return { status: "fail", seen: `${url} answers ${first.status} with a page over plain http.`, change };
      if (first.status < 300 || first.status > 399) return { status: "fail", seen: `${url} answers ${first.status}.`, change };
      const to = target(first.headers.location, url);
      if (!to) return { status: "fail", seen: `${url} answers ${first.status} with no address to go to.`, change };
      if (to.href === site.posted.href) return { status: "pass", seen: `${url} answers ${first.status} once, to ${to.href}.` };
      return { status: "fail", seen: `${url} answers ${first.status} and sends the visitor to ${to.href}, not to ${site.posted.href}, so the visitor needs another redirect.`, change };
    },
  },
  {
    id: "cache-assets", group: "Speed", says: "Files under _astro/ are cached for a year and marked immutable, because their names carry a hash.",
    source: ["MDN, Cache-Control (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control), read 2026-12-14", "The year is this repository's choice. MDN's examples use 604,800 seconds."],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      if (!site.assets.length) return { status: "na", seen: "The home page names no file under _astro/, so there is nothing to cache." };
      const failed = site.assets.find(({ attempt }) => !attempt.ok || attempt.status !== 200);
      if (failed) return { status: "unread", seen: `could not read: the home page names ${where(failed.url)}, and ${unread(failed.attempt)}.` };
      const bad = site.assets.flatMap(({ url, attempt }) => {
        if (!attempt.ok) return [];
        const found = directives(attempt.headers["cache-control"]);
        const age = lasts(found.get("max-age"));
        return age >= YEAR && found.has("immutable") ? [] : [`${where(url)} sends ${attempt.headers["cache-control"] ? `"${attempt.headers["cache-control"]}"` : "no Cache-Control"}`];
      });
      const more = site.assetsNamed > site.assets.length ? ` ${site.assetsNamed - site.assets.length} more were not read.` : "";
      if (!bad.length) return { status: "pass", seen: `All ${site.assets.length} files read under _astro/ send max-age of at least ${count(YEAR)} and immutable.${more}` };
      return { status: "fail", seen: `${some(bad)}.${more}`, change: `Send "Cache-Control: public, max-age=${YEAR}, immutable" for files under _astro/.` };
    },
  },
  {
    id: "cache-pages", group: "Speed", says: "Pages are kept for at most ten minutes, so the next page opens with no wait, and a visitor soon gets a new deploy.",
    source: ["MDN, Cache-Control (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control), read 2026-12-14"],
    judge(site) {
      const pages = pagesRead(site);
      if (!pages.length) return { status: "unread", seen: "could not read: the home page did not answer 200 with HTML." };
      /** How long a browser keeps a page, in seconds. @param {{ reply: { headers: Record<string, string | undefined> } }} page */
      const life = ({ reply }) => {
        const found = directives(reply.headers["cache-control"]);
        // no-cache="Set-Cookie" is about that one header, and not about the page.
        if (found.get("no-cache") === "" || found.has("no-store")) return 0;
        // With stale-while-revalidate a browser still shows the old page for that much longer.
        return lasts(found.get("max-age")) + (found.has("stale-while-revalidate") ? lasts(found.get("stale-while-revalidate")) : 0);
      };
      const named = (/** @type {typeof pages} */ which) => which.map(({ url, reply }) => `${where(url)} sends ${reply.headers["cache-control"] ? `"${reply.headers["cache-control"]}"` : "no Cache-Control"}`);
      const change = 'Send "Cache-Control: public, max-age=300" for pages.';
      const long = pages.filter((page) => !(life(page) <= PAGE_LIFE));
      if (long.length) {
        return { status: "fail", seen: `${some(named(long))}. A visitor could keep an old page, which names files a new deploy removed.`, change };
      }
      const asks = pages.filter((page) => life(page) === 0);
      if (asks.length) {
        return { status: "warn", form: false, seen: `${some(named(asks))}. The site loads its next pages before a tap, and Safari then asks the host again before it shows one.`, change };
      }
      return { status: "pass", seen: `All ${pages.length} pages read are kept for ${PAGE_LIFE} seconds or less.` };
    },
  },
  {
    id: "tls-records", group: "Speed", says: "The host sends small TLS records at the start of a connection, so a browser can read the first part of the page after one round trip.",
    source: [
      "RFC 8446 sections 5.1 and 5.2 (rfc-editor.org/rfc/rfc8446.txt), read 2026-12-14",
      "RFC 6928 (rfc-editor.org/rfc/rfc6928.txt), read 2026-12-14: a new connection sends at most 14,600 bytes before it hears back",
      "nginx, ssl_buffer_size (nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_buffer_size), read 2026-12-14",
      "The line at half the window is this repository's choice.",
    ],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      const sizes = site.page.records;
      if (!sizes.length) return { status: "unread", seen: "could not read: no TLS record followed the request." };
      const total = sizes.reduce((sum, size) => sum + size, 0);
      const shown = `${sizes.slice(0, 6).map(count).join(", ")}${sizes.length > 6 ? ", ..." : ""}`;
      if (total <= WINDOW) return { status: "pass", seen: `The whole answer is ${count(total)} bytes in ${sizes.length} records (${shown}), so it fits in the first ${count(WINDOW)} bytes.` };
      let [offset, readable] = [0, 0];
      for (const size of sizes) {
        if (offset + size > WINDOW) break;
        offset += size;
        readable += size;
      }
      const seen = `Of the first ${count(WINDOW)} bytes after the request, ${count(readable)} sit in whole records a browser can read after one round trip. The records were ${shown} bytes.`;
      if (readable * 2 >= WINDOW) return { status: "pass", seen };
      return {
        status: "fail", seen,
        change: "Make the host send smaller TLS records at the start of a connection. nginx does it with ssl_buffer_size 4k (nginx docs, read 2026-12-14). A host with no such setting cannot meet this rule.",
      };
    },
  },
  {
    id: "canonical", group: "Finding", says: "Each page's canonical link names the address the page was fetched from.",
    source: ["none read: the workshop's layout writes the link from SITE (src/layouts/Site.astro)"],
    judge(site) {
      const pages = pagesRead(site);
      if (!pages.length) return { status: "unread", seen: "could not read: the home page did not answer 200 with HTML." };
      const bad = pages.flatMap(({ url, reply }) => {
        const html = reply.body.toString("utf8");
        const links = canonicalsOf(html);
        if (!links.length) return [`${where(url)} has no canonical link`];
        return links.filter((link) => target(link, baseOf(html, url))?.href !== url).map((link) => `${where(url)} says ${link}`);
      });
      if (!bad.length) return { status: "pass", seen: `All ${pages.length} pages read name their own address.` };
      return { status: "fail", seen: `${some(bad)}.`, change: "Build the site with SITE set to the address visitors use, so each page's canonical link names the address it is fetched from." };
    },
  },
  {
    id: "share-picture", group: "Finding", says: "The picture a link shows loads, is the type it claims, and is the size X and Messages ask for.",
    source: [
      "X, Summary with large image (developer.x.com/en/docs/x-for-websites/cards/overview/summary-card-with-large-image), read 2026-12-14 as the Internet Archive's copy of 2026-02-04",
      "X, Cards markup tag reference (developer.x.com/en/docs/x-for-websites/cards/overview/markup), read 2026-12-14 as the Internet Archive's copy of 2026-02-01",
      "Apple, TN3156 (developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages), read 2026-12-14",
    ],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      const { url, attempt, facts, note, unaddressed } = site.share;
      if (!url) return { status: "fail", seen: "The home page names no share picture with twitter:image or og:image.", change: "Build the site with SITE set, so the build writes og:image and draws the picture." };
      if (unaddressed) return { status: "fail", seen: `The home page's share picture is ${JSON.stringify(url)}, which is not an address.`, change: "Build the site with SITE set, so the build writes og:image as a full address." };
      if (note) return { status: "unread", seen: `could not read: ${note}` };
      if (!attempt) return { status: "unread", seen: "could not read: the picture was not asked for." };
      if (!attempt.ok || limited(attempt)) return couldNot(attempt);
      const change = "Serve a PNG that is twice as wide as it is tall, between 900 and 4,096 pixels wide, under 5 MB, at the address og:image names.";
      if (attempt.status !== 200) return { status: "fail", seen: `${where(url)} answers ${attempt.status}, not the picture.`, change };
      if (attempt.truncated || attempt.body.length >= SHARE_MAX_BYTES) return { status: "fail", seen: `${where(url)} is 5 MB or more, and X reads an image under 5 MB.`, change };
      const claimed = /^image\/([a-z0-9.+-]+)/i.exec(attempt.headers["content-type"] ?? "")?.[1]?.toLowerCase() ?? "";
      if (claimed.startsWith("svg")) return { status: "fail", seen: `${where(url)} is sent as ${attempt.headers["content-type"]}, and X does not read SVG.`, change };
      if (!["png", "jpeg", "webp", "gif"].includes(claimed)) return { status: "fail", seen: `${where(url)} is sent as "${attempt.headers["content-type"] ?? "no type"}", which is not a PNG, JPEG, WebP, or GIF.`, change };
      if (!facts || "error" in facts) return { status: "fail", seen: `${where(url)} is sent as image/${claimed}, and its bytes are not an image that can be read (${facts && "error" in facts ? facts.error : "unread"}).`, change };
      if (facts.format !== claimed) return { status: "fail", seen: `${where(url)} is sent as image/${claimed}, and its bytes are ${facts.format}.`, change };
      const wrong = [];
      if (facts.width !== 2 * facts.height) wrong.push("is not twice as wide as it is tall");
      if (facts.width < SHARE_MIN_WIDTH) wrong.push(`is under ${SHARE_MIN_WIDTH} pixels wide`);
      if (facts.width > 4096 || facts.height > 4096) wrong.push("is over 4,096 pixels");
      if (wrong.length) return { status: "fail", seen: `${where(url)} is ${facts.width} by ${facts.height} and ${wrong.join(" and ")}.`, change };
      return { status: "pass", seen: `${where(url)} is a ${facts.format} of ${facts.width} by ${facts.height}, ${kb(attempt.body.length)}, sent as image/${claimed}.` };
    },
  },
  {
    id: "robots", group: "Finding", says: "robots.txt answers as plain text.",
    source: ["RFC 9309, section 2.3 (rfc-editor.org/rfc/rfc9309.txt), read 2026-12-14"],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      if (site.robots === "base") return { status: "na", seen: "The site is under a base path, and robots.txt is read at the top of the host (RFC 9309, section 2.3), so the site has none." };
      const robots = site.robots;
      if (!robots) return { status: "unread", seen: "could not read: robots.txt was not asked for." };
      if (!robots.ok || limited(robots)) return couldNot(robots);
      const change = "Serve /robots.txt as text/plain. The build writes it when SITE is set.";
      if (robots.status !== 200) return { status: "fail", seen: `/robots.txt answers ${robots.status}.`, change };
      const type = robots.headers["content-type"] ?? "";
      if (!/^text\/plain/i.test(type)) return { status: "fail", seen: `/robots.txt answers 200 as ${type || "no type"}, and RFC 9309 asks for text/plain.`, change };
      return { status: "pass", seen: `/robots.txt answers 200 as ${type}.` };
    },
  },
  {
    id: "sitemap", group: "Finding", says: "The sitemap answers with the addresses of the site's pages.",
    source: ["sitemaps.org protocol (sitemaps.org/protocol.html), read 2026-12-14"],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      if (site.sitemap.note) return { status: "unread", seen: `could not read: ${site.sitemap.note}` };
      const map = site.sitemap.attempt;
      if (!map) return { status: "unread", seen: "could not read: the sitemap was not asked for." };
      if (!map.ok || limited(map)) return couldNot(map);
      const name = where(map.url);
      const change = "Serve a sitemap of the site's pages at the address robots.txt names, or at sitemap.xml. The build writes it when SITE is set.";
      if (map.status !== 200) return { status: "fail", seen: `${name} answers ${map.status}.`, change };
      if (map.truncated) return { status: "unread", seen: `could not read: ${name} is larger than the ${kb(LIMITS.textBytes)} this command reads.` };
      const text = map.body.toString("utf8");
      if (/<sitemapindex\b/i.test(text)) return { status: "unread", seen: `could not read: ${name} is an index of sitemaps, and this command reads a sitemap of addresses.` };
      if (!/<urlset\b/i.test(text)) return { status: "fail", seen: `${name} answers 200 and is not a sitemap.`, change };
      if (!site.locs.length) return { status: "fail", seen: `${name} lists no address.`, change };
      return { status: "pass", seen: `${name} lists ${site.locs.length} addresses.` };
    },
  },
  {
    id: "sitemap-urls", group: "Finding", says: "Every address in the sitemap answers 200.",
    source: ["sitemaps.org protocol (sitemaps.org/protocol.html), read 2026-12-14"],
    judge(site) {
      const map = site.sitemap.attempt;
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      if (!map || !map.ok || map.status !== 200 || !site.locs.length) return { status: "unread", seen: "could not read: there is no sitemap to read the addresses from." };
      const change = "List only addresses of this site that answer 200. A page that moved or was removed leaves the sitemap in the same deploy.";
      const wrong = [
        ...site.offsite.map((url) => `${url} is on another site and was not fetched`),
        ...site.pages.flatMap(({ url, attempt }) => (attempt.ok && attempt.status !== 200 && !limited(attempt) ? [`${where(url)} answers ${attempt.status}`] : [])),
      ];
      if (wrong.length) return { status: "fail", seen: `${some(wrong)}.`, change };
      const missed = site.pages.find(({ attempt }) => !attempt.ok || limited(attempt));
      if (missed) return { status: "unread", seen: `could not read: ${unread(missed.attempt)}.` };
      if (site.skipped) return { status: "unread", seen: `could not read ${site.skipped} addresses: the sitemap lists ${site.locs.length} addresses and this run read ${site.limit}. Raise the limit to read the rest.` };
      return { status: "pass", seen: `All ${site.locs.length} addresses answer 200. The posted address is read once, by address-answers.` };
    },
  },
  {
    id: "not-found", group: "Finding", says: "An address that does not exist answers 404, never 200 and never a redirect home.",
    source: ["none read: this follows from what the status code means"],
    judge(site) {
      if (!site.page) return { status: "unread", seen: "could not read: the home page did not answer 200." };
      const reply = site.missing;
      if (!reply) return { status: "unread", seen: "could not read: a missing address was not asked for." };
      if (!reply.ok || limited(reply)) return couldNot(reply);
      if (reply.status === 404) return { status: "pass", seen: `${where(reply.url)}, an address no site has, answers 404.` };
      const change = "Make the host answer 404 for an address that does not exist, and serve the not-found page with that status.";
      if (reply.status >= 300 && reply.status < 400) return { status: "fail", seen: `${where(reply.url)}, an address no site has, answers ${reply.status} and sends the visitor to ${reply.headers.location ?? "nowhere"}.`, change };
      return { status: "fail", seen: `${where(reply.url)}, an address no site has, answers ${reply.status}.`, change };
    },
  },
  {
    id: "hsts", group: "Safety", says: "The host tells browsers to use HTTPS only, with Strict-Transport-Security.",
    source: ["MDN, Strict-Transport-Security (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security), read 2026-12-14", "web.dev, Optimize TTFB (web.dev/articles/optimize-ttfb), read 2026-12-14: HSTS removes the HTTP-to-HTTPS redirect from later visits"],
    judge: (site) => safety(site, "Strict-Transport-Security with a max-age above 0", (reply) => Number(/max-age=(\d+)/i.exec(reply.headers["strict-transport-security"] ?? "")?.[1] ?? 0) > 0, 'Send "Strict-Transport-Security: max-age=31536000" on every page.'),
  },
  {
    id: "nosniff", group: "Safety", says: "The host tells browsers to trust each file's declared type, with X-Content-Type-Options: nosniff.",
    source: ["MDN, X-Content-Type-Options (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Content-Type-Options), read 2026-12-14"],
    judge: (site) => safety(site, "X-Content-Type-Options: nosniff", (reply) => (reply.headers["x-content-type-options"] ?? "").toLowerCase().split(",").some((value) => value.trim() === "nosniff"), 'Send "X-Content-Type-Options: nosniff" on every file.'),
  },
  {
    id: "frame-ancestors", group: "Safety", says: "The host forbids other sites to frame the pages, with frame-ancestors in a Content-Security-Policy header.",
    source: [
      "MDN, CSP frame-ancestors (developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), read 2026-12-14: the directive is not supported in a meta element, and 'none' is similar to X-Frame-Options: deny",
    ],
    judge: (site) => safety(
      site, "frame-ancestors that shuts other sites out (or X-Frame-Options: DENY or SAMEORIGIN)",
      (reply, url) => {
        const policies = frameAncestors(reply);
        const origin = new URL(url).origin;
        if (policies.length) {
          const open = framers(policies, origin);
          return open.length ? `frame-ancestors lets ${open.join(" and ")} frame the page` : true;
        }
        return ["DENY", "SAMEORIGIN"].includes((reply.headers["x-frame-options"] ?? "").trim().toUpperCase());
      },
      "Send \"Content-Security-Policy: frame-ancestors 'none'\" as a response header, or name only 'self' or this site's own address in it. A meta tag cannot carry this directive.",
    ),
  },
  {
    id: "public-hops", group: "Safety", says: "A public site sends the command only to public addresses, never to this machine or the network around it.",
    source: [
      "this repository's choice: a redirect, a sitemap entry, or a picture that names a loopback, private, link-local, unique-local, or unspecified address would have the command read what only its own network can reach. The ranges are in docs/reference/live-check-reference.md",
    ],
    judge(site) {
      const refused = attemptsOf(site).flatMap((attempt) => (!attempt.ok && attempt.kind === "refused" ? [attempt] : []));
      if (!refused.length) {
        return {
          status: "pass",
          seen: site.local
            ? "The posted address is on this machine or its network, so the command read it and the plain-HTTP address beside it and nothing else."
            : "Every address the command connected to is public.",
        };
      }
      const named = [...new Map(refused.map((attempt) => [attempt.url, `${attempt.url} (${attempt.reason})`])).values()];
      return {
        status: "fail",
        seen: `The command did not connect to ${some(named)}.`,
        change: site.local
          ? "A run on a local address reads only that address and the plain-HTTP address beside it. Send no redirect or link to another host or port, or run the command on the public address."
          : "Send no redirect, sitemap entry, or picture to an address on a private network or on the machine itself. Name an address a stranger can reach.",
      };
    },
  },
];

/** @type {Record<string, Host>} */
export const HOSTS = {
  "github-pages": {
    name: "GitHub Pages",
    cannot: ["cache-assets", "cache-pages", "tls-records", "hsts", "nosniff", "frame-ancestors"],
    limit: "gives a site no setting for its response headers or its TLS records",
    read: [
      "GitHub Docs, What is GitHub Pages?, GitHub Pages limits, and Securing your GitHub Pages site with HTTPS (docs.github.com/en/pages/getting-started-with-github-pages), read 2026-12-14: none describes such a setting",
      "GitHub Community discussion 54257 (github.com/orgs/community/discussions/54257), read 2026-12-14: the account yoannchaudet answered on 2023-05-02 \"We don't support this feature today\", which is a community reply and not GitHub documentation",
    ],
  },
};

/**
 * Judges what was read, rule by rule. A rule a host cannot meet is advice, except a safety rule on a site with a form.
 * @param {Site} site
 * @param {{ host?: string }} [options]
 * @returns {Result[]}
 */
export function judge(site, { host } = {}) {
  const policy = host ? HOSTS[host] : undefined;
  return RULES.map((rule) => {
    /** @type {Verdict} */
    const verdict = site.blocked && rule.id !== "https"
      ? { status: "unread", seen: `could not read: the HTTPS connection did not open (${site.blocked.reason}).` }
      : rule.judge(site);
    const result = { id: rule.id, group: rule.group, says: rule.says, status: verdict.status, seen: verdict.seen, change: verdict.change ?? "" };
    if (!policy || !policy.cannot.includes(rule.id) || (verdict.status !== "fail" && verdict.status !== "warn")) return /** @type {Result} */ (result);
    const because = `${policy.name} ${policy.limit}. ${policy.read.join(". ")}.`;
    if (verdict.form) return /** @type {Result} */ ({ ...result, change: `${result.change} ${policy.name} cannot send it, so move the site to a host that can.` });
    return /** @type {Result} */ ({ ...result, status: "advice", because });
  });
}

// --- The report -------------------------------------------------------------------------------------

/** @type {Record<Result["status"], [string, number]>} */
const LABELS = { pass: ["PASS", 32], fail: ["FAIL", 31], warn: ["WARN", 33], advice: ["ADVICE", 36], unread: ["UNREAD", 35], na: ["N/A", 2] };

/**
 * The report as lines of text.
 * @param {Site} site
 * @param {Result[]} results
 * @param {{ color?: boolean, host?: string }} [options]
 * @returns {string[]}
 */
export function render(site, results, { color = false, host } = {}) {
  const paint = (/** @type {number} */ code, /** @type {string} */ text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  const lines = [`Live check of ${site.posted.href}${host ? ` on ${HOSTS[host].name}` : ""}`];
  const blocked = site.blocked ? results.filter((result) => result.id !== "https") : [];
  for (const group of /** @type {const} */ (["Speed", "Finding", "Safety"])) {
    const members = results.filter((result) => result.group === group && !blocked.includes(result));
    if (!members.length) continue;
    lines.push("", group);
    for (const result of members) {
      const [label, code] = LABELS[result.status];
      lines.push(`  ${paint(code, label.padEnd(7))} ${result.id.padEnd(16)} ${result.says}`);
      if (result.status === "pass") continue;
      lines.push(`          Seen: ${result.seen}`);
      if (result.change && result.status !== "na") lines.push(`          Change: ${result.change}`);
      if (result.because) lines.push(`          Why this is advice and not a failure: ${result.because}`);
    }
  }
  if (blocked.length) lines.push("", `  ${paint(35, "UNREAD".padEnd(7))} ${blocked.length} other rules could not be read, because the HTTPS connection did not open.`);
  const tally = (/** @type {Result["status"]} */ status) => results.filter((result) => result.status === status).length;
  const parts = [`${tally("pass")} passed`, `${tally("fail")} failed`, `${tally("warn")} warnings`, `${tally("advice")} advice`, `${tally("unread")} could not be read`, `${tally("na")} not applicable`];
  lines.push("", `${results.length} rules, ${parts.join(", ")}.`);
  lines.push(`Files read: ${site.files}, with GET only, as ${USER_AGENT.split(" ")[0]}. It runs no script, so a form or button that a script adds is not seen.`);
  return lines;
}

/** Whether a run passes: nothing failed, and nothing was left unread. @param {Result[]} results */
export const passes = (results) => results.every((result) => result.status !== "fail" && result.status !== "unread");

// --- The command ------------------------------------------------------------------------------------

/** @param {string} message */
function usage(message) {
  console.error(`${message}\nUsage: make live-check SITE=https://example.org [HOST=github-pages] [HTTP=http://example.org/]`);
  process.exit(2);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { host: { type: "string" }, http: { type: "string" }, limit: { type: "string" }, timeout: { type: "string" } },
  });
  const [given] = positionals;
  if (!given) usage("Give the site's address.");
  /** @type {URL | null} */
  let address = null;
  try {
    address = new URL(given);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  if (!address || address.protocol !== "https:") usage(`The address is ${JSON.stringify(given)}. Give the address visitors use, which starts with https://.`);
  if (values.host && !HOSTS[values.host]) usage(`HOST is ${values.host}. The hosts this command knows are ${Object.keys(HOSTS).join(", ")}. Leave HOST out for a host that sets its own headers.`);
  const limit = values.limit === undefined ? LIMITS.pages : Number(values.limit);
  const timeout = values.timeout === undefined ? LIMITS.timeoutMs / 1000 : Number(values.timeout);
  if (!Number.isInteger(limit) || limit < 1) usage(`The limit is ${values.limit}. Give a whole number of pages, 1 or more.`);
  if (!(timeout > 0)) usage(`The timeout is ${values.timeout}. Give a number of seconds above 0.`);
  const site = await readSite(/** @type {URL} */ (address).href, { http: values.http, limit, timeoutMs: timeout * 1000 });
  const results = judge(site, { host: values.host });
  const color = process.env.NO_COLOR ? false : Boolean(process.env.FORCE_COLOR) || Boolean(process.stdout.isTTY);
  console.log(render(site, results, { color, host: values.host }).join("\n"));
  process.exit(passes(results) ? 0 : 1);
}
