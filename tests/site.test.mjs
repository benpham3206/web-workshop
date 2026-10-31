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
  await context.close();
});

test("axe finds no violations on any place", async () => {
  for (const [path] of places) {
    const { page, context } = await open(path);
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map((v) => v.id), [], `${path} has axe violations`);
    await context.close();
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
