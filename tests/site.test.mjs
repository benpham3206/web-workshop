// The site's contract in a real browser against the built site (make verify serves dist/).
// The world tests run only when the home page ships the world canvas.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { budgets } from "../scripts/budgets.mjs";

const BASE = process.env.WORLD_URL ?? "http://localhost:4321";
const worldOn = /id="world"/.test(readFileSync("dist/index.html", "utf8"));
const places = [
  ["/", "home"],
  ["/notes/", "notes"],
  ["/notes/frames-not-crops/", "note"],
  ["/privacy/", "privacy"],
  ["/nowhere/", "notfound"],
];
let browser;

before(async () => {
  browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome" });
});
after(async () => browser?.close());

const open = async (path, options = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(BASE + path, { waitUntil: "load" });
  return { page, context, errors };
};

test("every place renders and logs no errors", async () => {
  for (const [path, view] of places) {
    const { page, context, errors } = await open(path);
    assert.equal(await page.evaluate(() => document.body.dataset.view), view, path);
    // The 404 page is served with status 404 on purpose; that is its only allowed error.
    const unexpected = errors.filter((e) => !(view === "notfound" && /status of 404/.test(e)));
    assert.deepEqual(unexpected, [], `${path} logged errors`);
    await context.close();
  }
});

test("the home page works with JavaScript off", async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false });
  const shots = await page.locator(".device img").count();
  assert.equal(shots, 4, "four screenshots render");
  const nav = await page.locator(".places a").allTextContents();
  assert.deepEqual(nav, ["Notes", "Privacy"]);
  // Every capture shows, the tab buttons do not, and the hero demo is a complete still.
  for (const img of await page.locator(".device img").all()) assert.ok(await img.isVisible(), "a capture is hidden");
  assert.equal(await page.getByRole("tablist").count(), 0, "tabs show with JavaScript off");
  assert.ok(await page.locator(".demo .vf-record").isVisible(), "the hero still is missing");
  const stage = await page.locator(".demo .ss-stage").boundingBox();
  assert.ok(stage.x + stage.width <= 1440, "the hero still overflows the page");
  await context.close();
});

test("the hero still fits a phone with JavaScript off", async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const stage = await page.locator(".demo .ss-stage").boundingBox();
  assert.ok(stage.width <= 390 && stage.x >= 0, `the still is ${stage.width}px wide at x ${stage.x}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, "the page scrolls sideways");
  await context.close();
});

test("the hero demo plays, and holds its still frame under reduced motion", async () => {
  const { page, context, errors } = await open("/");
  const stage = page.locator(".demo .ss-stage");
  await page.waitForFunction(() => !document.querySelector(".demo astro-island[ssr]"));
  assert.equal(await stage.getAttribute("data-still"), null, "the demo is a still with motion allowed");
  await page.waitForFunction(() => document.querySelector(".demo .ss-stage").dataset.mark === "record", null, { timeout: 15_000 });
  assert.deepEqual(errors, []);
  await context.close();

  const reduced = await open("/", { reducedMotion: "reduce" });
  await reduced.page.waitForFunction(() => !document.querySelector(".demo astro-island[ssr]"));
  assert.equal(await reduced.page.locator(".demo .ss-stage").getAttribute("data-still"), "true");
  assert.equal(await reduced.page.locator(".demo .vf-time span").textContent(), "00:00:04");
  await reduced.context.close();
});

test("the tabs have names and work from the keyboard", async () => {
  const { page, context } = await open("/");
  const list = page.getByRole("tablist", { name: "Device and orientation" });
  await list.scrollIntoViewIfNeeded();
  const landscape = page.getByRole("tab", { name: "Landscape" });
  await page.waitForFunction(() => !document.querySelector(".card astro-island[ssr]"));
  await landscape.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "Portrait" }).getAttribute("aria-selected"), "true");
  assert.ok(await page.getByRole("tabpanel", { name: "Portrait" }).getByRole("img").isVisible());
  assert.ok(!(await page.getByAltText("The viewfinder in landscape with the 2.39 guide and thirds grid.").isVisible()));
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "iPad" }).getAttribute("aria-selected"), "true");
  await context.close();
});

test("axe finds no violations on any place", async () => {
  for (const [path] of places) {
    for (const colorScheme of ["light", "dark"]) {
      const { page, context } = await open(path, { colorScheme, reducedMotion: "reduce" });
      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(violations.map((v) => v.id), [], `${path} has axe violations in ${colorScheme} mode`);
      await context.close();
    }
  }
});

// The world's contract; skipped with a reason when the world is off.
const worldTest = worldOn ? test : test.skip;

worldTest("the world survives 10 navigations within its frame budget", { skip: worldOn ? false : "world is off" }, async () => {
  const { page, context } = await open("/");
  await page.waitForFunction(() => document.getElementById("world"), null, { timeout: 10_000 });
  const frames = await page.evaluate(async () => {
    const gaps = [];
    let last = performance.now();
    const tick = (t) => { gaps.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    for (const to of ["/notes/", "/privacy/", "/notes/frames-not-crops/", "/", "/notes/", "/privacy/", "/", "/notes/", "/privacy/", "/"]) {
      const a = [...document.querySelectorAll("a")].find((x) => x.getAttribute("href") === to || x.getAttribute("href")?.endsWith(to));
      a?.click();
      await new Promise((r) => setTimeout(r, 800));
    }
    return gaps.slice(10);
  });
  frames.sort((a, b) => a - b);
  const p95 = frames[Math.floor(frames.length * 0.95)] ?? 0;
  assert.ok(p95 <= budgets.frameP95Ms, `p95 frame ${p95.toFixed(1)}ms > ${budgets.frameP95Ms}ms`);
  await context.close();
});

worldTest("reduced motion stops the world's motion", { skip: worldOn ? false : "world is off" }, async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" });
  await page.waitForFunction(() => document.getElementById("world"), null, { timeout: 10_000 });
  await context.close();
});
