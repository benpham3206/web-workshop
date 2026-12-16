// Times the home page's first paint the way a phone meets it from a link in a post: a cold browser,
// a slow network, and one redirect from another origin before the site. `make first-paint` builds
// and runs it; `node tooling/first-paint.mjs --dist <folder>` measures a build you already have.
//
// The network is a model. A proxy on this Mac sits in front of each server and adds:
//   - 150 ms round trip, 1,638.4 Kbps down and 750 Kbps up: Lighthouse's mobile preset.
//     https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md (read 2026-12-14)
//   - TCP slow start from 10 segments of 1,460 bytes, the initial window RFC 6928 allows.
//     https://www.rfc-editor.org/rfc/rfc6928.txt (read 2026-12-14). The window grows only while the
//     connection fills it, as Linux's tcp_is_cwnd_limited has it, without loss.
//     https://raw.githubusercontent.com/torvalds/linux/master/include/net/tcp.h (read 2026-12-14)
//   - One round trip for each new TCP connection, and the TLS handshake's own trips.
// It does not add DNS time, packet loss, or a real certificate chain's bytes.
// The servers speak HTTP/2 over TLS and gzip text at zlib's default level.
//
// TLS records are 16,384 bytes, the default of Node and of nginx. A record is decrypted as one piece
// (RFC 8446, section 5.2), so nothing in it can be read until all of it has arrived, and a page a
// little over the first window waits a round trip. `--records 4096` models a host that sends smaller
// ones, the example nginx gives for a faster first byte.
// https://nginx.org/en/docs/http/ngx_http_ssl_module.html#ssl_buffer_size (read 2026-12-14)
// https://www.rfc-editor.org/rfc/rfc8446.txt (read 2026-12-14)
// `--then /support/` also taps that link on the home page, `--read` milliseconds after the page is
// ready, and times the second page from the tap. Every file then carries the cache lifetime GitHub
// Pages sends, ten minutes, because a host that forbids reuse makes a page fetched ahead useless.
// WebKit has no CPU throttle, so its runs use this Mac's full speed. `--engine chromium` runs
// Chromium with a 4x CPU slowdown, the one Lighthouse uses for a mobile page.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import http2 from "node:http2";
import net from "node:net";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { setTimeout as readFor } from "node:timers/promises";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import * as playwright from "playwright";
import { paintImports, renderBlocking } from "../scripts/budgets.mjs";

/** @import { Http2ServerRequest, Http2ServerResponse } from "node:http2" */
/** @import { LaunchOptions } from "playwright" */
/** @typedef {{ fcp?: number, lcp?: number, live?: number, element?: string }} Seen what the page noted, in its own milliseconds */
/** @typedef {{ listen: (port: number, host: string, done: () => void) => unknown, address: () => import("node:net").AddressInfo | string | null }} Listener */
/** @typedef {(at: number, write: (socket: net.Socket) => void) => void} Schedule */

const { values: options } = parseArgs({
  options: {
    dist: { type: "string", default: "dist" },
    runs: { type: "string", default: "5" },
    engine: { type: "string", default: "webkit" },
    records: { type: "string", default: "16384" },
    // Arrive at the site itself, to see what the redirect costs.
    direct: { type: "boolean", default: false },
    // biome-ignore lint/suspicious/noThenProperty: an option name for parseArgs, and the object is never awaited.
    then: { type: "string" },
    read: { type: "string", default: "2000" },
  },
});
const NETWORK = { rttMs: 150, downKbps: 1638.4, upKbps: 750, segment: 1460, initialSegments: 10 };
const CPU_SLOWDOWN = 4;
const ENGINES = { webkit: playwright.webkit, chromium: playwright.chromium, firefox: playwright.firefox };
const engine = Object.entries(ENGINES).find(([name]) => name === options.engine)?.[1];
if (!engine) throw new Error(`--engine is ${options.engine}. Use ${Object.keys(ENGINES).join(", ")}.`);
/** @type {Record<string, string>} */
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".xml": "application/xml", ".png": "image/png", ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2" };
const TEXT = new Set([".html", ".css", ".js", ".svg", ".xml"]);

const certificate = () => {
  const folder = mkdtempSync(join(tmpdir(), "first-paint-"));
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "pipe" });
  return { key: readFileSync(key), cert: readFileSync(cert) };
};

// What the server sends for a path, and how many bytes that is on the wire before TLS.
/** @type {Map<string, { raw: number, wire: number }>} */
const sent = new Map();
// When the site's server received the request for the home page, on this Mac's clock.
let reached = 0;
// Every path the site's server was asked for in this run, and when, on this Mac's clock.
/** @type {{ path: string, at: number }[]} */
let asked = [];
/** @type {(dist: string, path: string) => { body: Buffer, headers: Record<string, string> } | null} */
function file(dist, path) {
  let name = join(dist, decodeURIComponent(path));
  if (statSync(name, { throwIfNoEntry: false })?.isDirectory()) name = join(name, "index.html");
  if (!statSync(name, { throwIfNoEntry: false })?.isFile()) return null;
  const raw = readFileSync(name);
  const gzip = TEXT.has(extname(name));
  const body = gzip ? gzipSync(raw) : raw;
  sent.set(path, { raw: raw.length, wire: body.length });
  return { body, headers: { "content-type": TYPES[extname(name)] ?? "application/octet-stream", ...(gzip && { "content-encoding": "gzip" }) } };
}

/** @type {(server: Listener) => Promise<number>} */
async function listen(server) {
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
  return /** @type {import("node:net").AddressInfo} */ (server.address()).port;
}

// One pipe each way, shared by every connection, as a phone's radio link is.
const linkFree = { down: 0, up: 0 };
/** @type {(direction: "down" | "up", bytes: number, kbps: number) => number} */
function transmit(direction, bytes, kbps) {
  linkFree[direction] = Math.max(performance.now(), linkFree[direction]) + (bytes * 8) / kbps;
  return linkFree[direction];
}

// Writes to a socket at the given times, in order.
/** @type {(socket: net.Socket) => Schedule} */
function scheduled(socket) {
  /** @type {{ at: number, write: (socket: net.Socket) => void }[]} */
  const queue = [];
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  const drain = () => {
    timer = undefined;
    while (queue.length && queue[0].at <= performance.now() + 0.5) queue.shift()?.write(socket);
    if (queue.length) timer = setTimeout(drain, queue[0].at - performance.now());
  };
  return (at, write) => {
    queue.push({ at, write });
    if (timer === undefined) timer = setTimeout(drain, at - performance.now());
  };
}

/** @type {(port: number) => Promise<number>} */
async function shaped(port) {
  const oneWay = NETWORK.rttMs / 2;
  const proxy = net.createServer((client) => {
    const server = net.connect(port, "127.0.0.1");
    const toClient = scheduled(client);
    const toServer = scheduled(server);
    // The loopback handshake is instant, so the first bytes wait the round trip it would have taken.
    const open = performance.now() + NETWORK.rttMs;
    client.on("data", (data) => {
      const left = Math.max(open + (data.length * 8) / NETWORK.upKbps, transmit("up", data.length, NETWORK.upKbps));
      toServer(left + oneWay, (socket) => socket.write(data));
    });
    // Slow start: a segment leaves only while fewer than `window` are unacknowledged. Each
    // acknowledgement, one round trip later, widens the window by one while it is less than twice the
    // most ever in flight, so a short TLS handshake does not widen it.
    /** @type {Buffer[]} */
    const waiting = [];
    let window = NETWORK.initialSegments;
    let flying = 0;
    let most = 0;
    let ended = false;
    let lastArrival = 0;
    const pump = () => {
      while (flying < window) {
        const data = waiting.shift();
        if (!data) break;
        flying += 1;
        most = Math.max(most, flying);
        lastArrival = transmit("down", data.length, NETWORK.downKbps) + oneWay;
        toClient(lastArrival, (socket) => socket.write(data));
        setTimeout(() => { flying -= 1; if (window < 2 * most) window += 1; pump(); }, lastArrival + oneWay - performance.now());
      }
      if (ended && !waiting.length) toClient(Math.max(lastArrival, performance.now() + oneWay), (socket) => socket.end());
    };
    server.on("data", (data) => {
      for (let at = 0; at < data.length; at += NETWORK.segment) waiting.push(data.subarray(at, at + NETWORK.segment));
      pump();
    });
    server.on("end", () => { ended = true; pump(); });
    client.on("end", () => server.end());
    client.on("error", () => server.destroy());
    server.on("error", () => client.destroy());
  });
  return listen(proxy);
}

/** @type {(dist: string) => Promise<string>} */
async function servers(dist) {
  const keys = certificate();
  const serve = (/** @type {(request: Http2ServerRequest, response: Http2ServerResponse) => void} */ handle) => {
    const server = http2.createSecureServer({ ...keys, allowHTTP1: true });
    server.on("request", handle);
    server.on("secureConnection", (socket) => socket.setMaxSendFragment(Number(options.records)));
    server.on("sessionError", () => {});
    return listen(server);
  };
  const origin = await shaped(await serve((request, response) => {
    if (request.url === "/") reached = Date.now();
    const path = new URL(request.url, "https://localhost").pathname;
    asked.push({ path, at: Date.now() });
    const found = file(dist, path);
    response.writeHead(found ? 200 : 404, { ...found?.headers, ...(options.then && { "cache-control": "max-age=600" }) });
    response.end(found?.body ?? "");
  }));
  const site = `https://localhost:${origin}/`;
  // Another host name makes another origin, as a link shortener is.
  const redirect = await shaped(await serve((_request, response) => {
    response.writeHead(301, { location: site });
    response.end();
  }));
  return options.direct ? site : `https://127.0.0.1:${redirect}/`;
}

// Recorded in the page before any of its own scripts.
function record() {
  /** @type {Seen} */
  const seen = {};
  Object.assign(window, { firstPaint: seen });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntriesByName("first-contentful-paint")) seen.fcp = entry.startTime;
  }).observe({ type: "paint", buffered: true });
  if (PerformanceObserver.supportedEntryTypes.includes("largest-contentful-paint")) {
    new PerformanceObserver((list) => {
      const entry = /** @type {(PerformanceEntry & { element?: Element | null }) | undefined} */ (list.getEntries().at(-1));
      if (!entry) return;
      seen.lcp = entry.startTime;
      const element = entry.element;
      seen.element = element ? [element.localName, ...element.classList].join(".") : "unnamed";
    }).observe({ type: "largest-contentful-paint", buffered: true });
  }
  // The hero is the first island on the home page. It is live when Astro reports it hydrated.
  document.addEventListener("astro:hydrate", () => (seen.live ??= performance.now()), true);
  // The moment of a tap, kept for the page it opens.
  document.addEventListener("click", () => sessionStorage.setItem("tapped", String(Date.now())), true);
}

/** Taps the link to `path` as a reader would, and times the page it opens. */
async function follow(/** @type {import("playwright").Page} */ page, /** @type {string} */ path) {
  await readFor(Number(options.read));
  const tapped = Date.now();
  const ahead = asked.some((request) => request.path === path);
  await page.evaluate(() => { Object.assign(window, { sameDocument: true }); });
  await page.locator(`a[href="${path}"]:visible`).first().tap();
  await page.waitForURL(`**${path}`);
  const asks = () => asked.filter((request) => request.path === path && request.at >= tapped).length;
  // With the world or Dew on, the page router puts the next page into this document, which has painted already.
  if (await page.evaluate(() => "sameDocument" in window)) return { fcp: undefined, ahead, asks: asks() };
  await page.waitForFunction(() => /** @type {Window & { firstPaint?: Seen }} */ (window).firstPaint?.fcp !== undefined);
  const fcp = await page.evaluate(() => {
    const seen = /** @type {Window & { firstPaint?: Seen }} */ (window).firstPaint;
    return performance.timeOrigin + (seen?.fcp ?? 0) - Number(sessionStorage.getItem("tapped"));
  });
  return { fcp, ahead, asks: asks() };
}

async function run(/** @type {string} */ link) {
  // A new browser for each run, so no connection, TLS session, or cache carries over. Chromium is the
  // installed Chrome where there is one, as the site's tests use. Each has a new profile on disk: a
  // private window in WebKit keeps no page it fetched ahead, and a reader's browser does.
  const profile = mkdtempSync(join(tmpdir(), "first-paint-profile-"));
  const launch = (/** @type {LaunchOptions} */ more = {}) => /** @type {typeof playwright.webkit} */ (engine)
    .launchPersistentContext(profile, { ...playwright.devices["iPhone 15"], ignoreHTTPSErrors: true, ...more });
  const context = await (options.engine === "chromium" ? launch({ channel: "chrome" }).catch(() => launch()) : launch());
  try {
    asked = [];
    const page = await context.newPage();
    if (options.engine === "chromium") {
      await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
    }
    await page.addInitScript(record);
    const tap = Date.now();
    await page.goto(link, { waitUntil: "load" });
    await page.waitForLoadState("networkidle");
    // The hero is the last thing timed. A page with no island has nothing more to wait for.
    await page.waitForFunction(() => !document.querySelector("astro-island")
      || /** @type {Window & { firstPaint?: Seen }} */ (window).firstPaint?.live !== undefined);
    const seen = await page.evaluate(() => ({
      .../** @type {Window & { firstPaint?: Seen }} */ (window).firstPaint,
      origin: performance.timeOrigin,
      requests: performance.getEntriesByType("resource").map((entry) => ({ path: new URL(entry.name).pathname, start: entry.startTime })),
    }));
    const next = options.then ? await follow(page, options.then) : undefined;
    const fromTap = (/** @type {number | undefined} */ time) => (time === undefined ? undefined : seen.origin + time - tap);
    return {
      version: context.browser()?.version() ?? "",
      reached: reached - tap,
      fcp: fromTap(seen.fcp),
      lcp: fromTap(seen.lcp),
      live: fromTap(seen.live),
      element: seen.element,
      // A request started before the paint competes with it for the link.
      early: seen.requests.filter((request) => request.start < (seen.fcp ?? 0)).map((request) => request.path),
      requests: seen.requests.map((request) => request.path),
      next,
    };
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

const dist = options.dist;
const html = readFileSync(join(dist, "index.html"), "utf8");
const link = await servers(dist);
const runs = [];
for (let index = 0; index < Number(options.runs); index += 1) runs.push(await run(link));

const ms = (/** @type {number | undefined} */ value) => (value === undefined ? "none" : `${Math.round(value)}`);
const median = (/** @type {number[]} */ values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const kb = (/** @type {number} */ bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const cpu = options.engine === "chromium" ? `${CPU_SLOWDOWN}x CPU slowdown` : "no CPU slowdown";
const arrival = options.direct ? "no redirect" : "one redirect";
console.log(`${options.engine} ${runs[0].version}, iPhone 15 viewport, ${NETWORK.rttMs} ms RTT, ${NETWORK.downKbps} Kbps down, ${cpu}, ${arrival}, ${options.records}-byte TLS records, ${runs.length} cold runs of ${dist}/`);
console.log("\nMilliseconds from the tap. Median (lowest to highest), then each run.");
for (const [name, key] of /** @type {const} */ ([["request for HTML arrived", "reached"], ["first contentful paint", "fcp"], ["largest contentful paint", "lcp"], ["hero hydrated", "live"]])) {
  const all = runs.map((result) => result[key]);
  const values = all.filter((value) => value !== undefined);
  if (values.length < all.length) console.log(`${name.padEnd(26)} not reported in every run: ${all.map(ms).join(" ")}`);
  else console.log(`${name.padEnd(26)} ${ms(median(values)).padStart(5)}  (${ms(Math.min(...values))} to ${ms(Math.max(...values))})   ${values.map(ms).join(" ")}`);
}
console.log(`largest element            ${[...new Set(runs.map((result) => result.element))].join(", ")}`);

const nexts = runs.flatMap((result) => (result.next ? [result.next] : []));
if (nexts.length) {
  const times = nexts.flatMap((result) => result.fcp ?? []);
  console.log(`\nThe next page, ${options.then}, from a tap ${options.read} ms after the home page was ready:`);
  if (times.length) console.log(`first contentful paint     ${ms(median(times)).padStart(5)}  (${ms(Math.min(...times))} to ${ms(Math.max(...times))})   ${times.map(ms).join(" ")}`);
  else console.log("not timed: the page router opens it inside the home page's document, which has no second first paint to time.");
  console.log(`  fetched before the tap in ${nexts.filter((result) => result.ahead).length} of ${nexts.length}, and asked for again after it in ${nexts.filter((result) => result.asks > 0).length}`);
}

console.log("\nNeeded before the first paint (gzip as sent):");
const home = sent.get("/");
if (!home) throw new Error("No run asked this server for the home page, so there is nothing to report.");
console.log(`  /  ${kb(home.wire)} of HTML (${kb(home.raw)} unpacked)`);
let needed = home.wire;
// A stylesheet the page holds its paint on can @import another file, which holds it for that file too.
const blocking = renderBlocking(html);
const held = [...blocking, ...paintImports(dist, html, blocking).files.map((file) => `/${relative(dist, file)}`)];
for (const path of held) {
  const size = sent.get(path) ?? { raw: 0, wire: 0 };
  needed += size.wire;
  console.log(`  ${path}  ${kb(size.wire)} (${kb(size.raw)} unpacked), render-blocking`);
}
console.log(`  total ${kb(needed)} in ${1 + held.length} requests`);
console.log("\nEvery file the page asked for, and how many runs asked for it before the first paint:");
for (const path of [...new Set(runs.flatMap((result) => result.requests))].sort()) {
  const early = runs.filter((result) => result.early.includes(path)).length;
  const size = sent.get(path);
  console.log(`  ${path}  ${size ? kb(size.wire) : "not served"}  before the paint in ${early} of ${runs.length}`);
}
process.exit(0);
