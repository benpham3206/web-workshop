// The world's contract, checked in a real browser against the built site.
// Run with `make verify` (it builds and serves dist/ first). Uses the installed Chrome,
// or Playwright's Chromium in CI.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { budgets } from "../scripts/budgets.mjs";

const BASE = process.env.WORLD_URL ?? "http://localhost:4321";
const SHOTS = process.env.WORLD_SHOTS; // a folder: save a screenshot of each place for review
let browser;

before(async () => {
  browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome", args: ["--enable-gpu-rasterization", "--ignore-gpu-blocklist"] });
});
after(async () => browser?.close());

const open = async (path, options = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(BASE + path, { waitUntil: "load" });
  return { page, context, errors };
};

const waitForWorld = (page) => page.waitForFunction(() => window.__world?.inits === 1, null, { timeout: 10_000 });

test("every place renders, names its view, and logs no errors", async () => {
  for (const [path, view] of [["/", "sky"], ["/log/", "log"], ["/log/0042-one-clock/", "entry"], ["/keeper/", "keeper"], ["/nowhere/", "uncharted"]]) {
    const { page, context, errors } = await open(path);
    await waitForWorld(page);
    assert.equal(await page.evaluate(() => document.body.dataset.view), view, path);
    await page.mouse.move(1000, 300);
    await page.waitForTimeout(2200);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${view}.png` });
    // The uncharted page is served with status 404 on purpose; that is its only allowed error.
    const unexpected = errors.filter((e) => !(view === "uncharted" && /status of 404/.test(e)));
    assert.deepEqual(unexpected, [], `${path} logged errors`);
    await context.close();
  }
});

test("the world survives navigation and holds its frame budget", async () => {
  const { page, context } = await open("/");
  await waitForWorld(page);
  await page.waitForTimeout(1500);
  const result = await page.evaluate(async () => {
    const canvas = document.getElementById("world");
    const frames = [];
    let long = 0;
    new PerformanceObserver((l) => (long += l.getEntries().length)).observe({ type: "longtask" });
    let run = true;
    let last = performance.now();
    const tick = (t) => { if (!run) return; frames.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const perNav = [];
    for (let i = 0; i < 10; i++) {
      const start = frames.length;
      const to = location.pathname === "/" ? "/log/" : "/";
      document.querySelector(`.places a[href="${to}"]`).click();
      await new Promise((r) => document.addEventListener("astro:page-load", r, { once: true }));
      await wait(900);
      // A frame of n vsyncs drops n - 1 of them.
      perNav.push(frames.slice(start).reduce((s, f) => s + Math.max(0, Math.round(f / 16.67) - 1), 0));
    }
    run = false;
    const sorted = frames.slice(5).sort((a, b) => a - b);
    return {
      sameCanvas: document.getElementById("world") === canvas,
      inits: window.__world.inits,
      lost: window.__world.contextLost,
      p95: sorted[Math.floor(sorted.length * 0.95)],
      firstNav: perNav[0],
      worstNav: Math.max(...perNav.slice(1)),
      long,
    };
  });
  await context.close();
  console.log(`  frames: p95 ${result.p95.toFixed(1)} ms, first navigation dropped ${result.firstNav}, worst later navigation dropped ${result.worstNav}, long tasks ${result.long}`);
  assert.ok(result.sameCanvas, "the canvas was replaced");
  assert.equal(result.inits, 1, "the world booted more than once");
  assert.equal(result.lost, 0, "the WebGL context was lost");
  assert.ok(result.p95 <= budgets.frameP95Ms, `p95 frame ${result.p95} ms > ${budgets.frameP95Ms}`);
  assert.ok(result.firstNav <= budgets.droppedFramesFirstNavigation, `the first navigation dropped ${result.firstNav} frames`);
  assert.ok(result.worstNav <= budgets.droppedFramesPerNavigation, `a navigation dropped ${result.worstNav} frames`);
  assert.equal(result.long, 0, "long tasks during navigation");
});

test("reduced motion skips the intro and stops the sky turning", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" });
  await waitForWorld(page);
  const css = await page.evaluate(() => getComputedStyle(document.querySelector("main")).animationDuration);
  assert.ok(parseFloat(css) < 0.001, `main still animates for ${css}`);
  const status = await page.textContent("#status-text");
  assert.notEqual(status, "Opening the dome.");
  await context.close();
});

test("without JavaScript the painted sky shows and every page still works", async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false });
  assert.equal(await page.isVisible(".painted-sky"), true);
  const links = await page.$$eval(".places a", (as) => as.map((a) => a.getAttribute("href")));
  assert.deepEqual(links, ["/", "/log/", "/keeper/"]);
  await page.click(".places a[href='/log/']");
  assert.match(await page.textContent("h1"), /The log/);
  await context.close();
});

test("no accessibility violations on any place", async () => {
  for (const path of ["/", "/log/", "/log/0041-the-dome/", "/keeper/", "/nowhere/"]) {
    const { page, context } = await open(path);
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.help}`), [], path);
    await context.close();
  }
});
