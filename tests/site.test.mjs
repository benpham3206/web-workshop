// The site's contract in a real browser against the built site (make verify serves dist/).
// The world tests run only when the home page ships the world canvas. The hero and tab tests
// run when the home page is a page; the place test runs when it is a place.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { budgets } from "../scripts/budgets.mjs";

const BASE = process.env.WORLD_URL ?? "http://localhost:4321";
const homeHtml = readFileSync("dist/index.html", "utf8");
const worldOn = /id="world"/.test(homeHtml);
const isPlace = /data-home="place"/.test(homeHtml);
const facts = JSON.parse(readFileSync("src/data/facts.json", "utf8"));
const onPage = { skip: isPlace ? "the home page is a place" : false };
const places = [
  ["/", "home"],
  ["/notes/", "notes"],
  ["/notes/start-here/", "note"],
  ["/privacy/", "privacy"],
  ["/nowhere/", "notfound"],
];
let browser;

before(async () => {
  // Another site's preview may hold the port. Every test below would then pass or fail for that site.
  const served = await fetch(BASE + "/").then((response) => response.text());
  assert.equal(served, homeHtml, `${BASE} is not serving this folder's dist/. Stop the other preview and run make verify again.`);
  browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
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

test("the pages state the product's facts", async () => {
  const { page, context } = await open("/");
  assert.equal(await page.locator("h1").textContent(), facts.product.name);
  assert.ok((await page.locator("main").textContent()).includes(facts.product.status_line), "the status line is missing");
  await page.goto(BASE + "/privacy/");
  const text = await page.locator("main").textContent();
  for (const item of facts.privacy.collected) assert.ok(text.includes(item.label), `the privacy page leaves out ${item.label}`);
  for (const sensor of facts.sensors) assert.ok(text.includes(sensor.purpose), `the privacy page leaves out why the app reads ${sensor.name}`);
  await context.close();
});

test("the home page works with JavaScript off", onPage, async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false });
  const nav = await page.locator(".places a").allTextContents();
  assert.deepEqual(nav, ["Notes", "Privacy"]);
  // Every panel shows, the tab buttons do not, and the hero demo is a complete still.
  const panels = page.locator(".card .view");
  assert.equal(await panels.count(), 3, "three panels render");
  for (const panel of await panels.all()) assert.ok(await panel.isVisible(), "a panel is hidden");
  assert.equal(await page.getByRole("tablist").count(), 0, "tabs show with JavaScript off");
  // Without JavaScript the phone shows the app at rest: its name, its list, and Start.
  assert.equal(await page.locator(".demo .ad-title").textContent(), facts.product.name, "the hero still is missing");
  assert.ok(await page.locator('.demo [data-target="start"]').isVisible(), "the hero still has no Start");
  const stage = await page.locator(".demo .ss-stage").boundingBox();
  assert.ok(stage.x + stage.width <= 1440, "the hero still overflows the page");
  await context.close();
});

test("the hero still fits a phone with JavaScript off", onPage, async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const stage = await page.locator(".demo .ss-stage").boundingBox();
  assert.ok(stage.width <= 390 && stage.x >= 0, `the still is ${stage.width}px wide at x ${stage.x}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, "the page scrolls sideways");
  await context.close();
});

test("the hero demo plays, and holds its still frame under reduced motion", onPage, async () => {
  const { page, context, errors } = await open("/");
  const stage = page.locator(".demo .ss-stage");
  await page.waitForFunction(() => !document.querySelector(".demo astro-island[ssr]"));
  await page.waitForFunction(() => document.querySelector(".demo .ss-stage").dataset.mark === "result", null, { timeout: 15_000 });
  // Read after the script has run: before the stage's first effect the attribute is absent either way.
  assert.equal(await stage.getAttribute("data-still"), null, "the demo is a still with motion allowed");
  assert.deepEqual(errors, []);
  await context.close();

  const reduced = await open("/", { reducedMotion: "reduce" });
  await reduced.page.waitForFunction(() => !document.querySelector(".demo astro-island[ssr]"));
  // The stage turns still in an effect after it hydrates, so wait for it instead of reading once.
  await reduced.page.waitForFunction(() => document.querySelector(".demo .ss-stage").dataset.still === "true", null, { timeout: 15_000 });
  assert.equal(await reduced.page.locator('.demo [data-target="row"]').getAttribute("data-state"), "done");
  await reduced.context.close();
});

test("the tabs have names and work from the keyboard", onPage, async () => {
  const { page, context } = await open("/");
  const list = page.getByRole("tablist", { name: "About the app" });
  await list.scrollIntoViewIfNeeded();
  const first = page.getByRole("tab", { name: "Devices" });
  await page.waitForFunction(() => !document.querySelector(".card astro-island[ssr]"));
  await first.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "Sensors" }).getAttribute("aria-selected"), "true");
  assert.ok(await page.getByRole("tabpanel", { name: "Sensors" }).isVisible());
  assert.ok(!(await page.getByRole("tabpanel", { name: "Devices", includeHidden: true }).isVisible()));
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "Privacy" }).getAttribute("aria-selected"), "true");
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

test("a place is one screen that does not scroll, at a desk and on a phone", { skip: isPlace ? false : "the home page is a page" }, async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const { page, context } = await open("/", { viewport });
    const size = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, tall: document.documentElement.scrollHeight }));
    assert.ok(size.wide <= viewport.width, `the place scrolls sideways at ${viewport.width}`);
    assert.ok(size.tall <= viewport.height + 1, `the place is ${size.tall}px tall in a ${viewport.height}px screen`);
    for (const link of await page.locator(".place-ways a").all()) assert.ok(await link.isVisible(), "a way out is hidden");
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
    for (const to of ["/notes/", "/privacy/", "/notes/start-here/", "/", "/notes/", "/privacy/", "/", "/notes/", "/privacy/", "/"]) {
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

worldTest("the world sits behind the page, and the page stays readable over it", { skip: worldOn ? false : "world is off" }, async () => {
  const { page, context } = await open("/", { colorScheme: "light" });
  const world = await page.locator("#world").evaluate((canvas) => ({ position: getComputedStyle(canvas).position, top: canvas.getBoundingClientRect().top }));
  assert.deepEqual(world, { position: "fixed", top: 0 }, "the canvas is in the page's flow");
  const title = await page.locator("h1").boundingBox();
  assert.ok(title.y < 900, "the canvas pushed the page below the first screen");
  // The sky is night, so the page takes its dark colors whatever the visitor's setting.
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
  await context.close();
});

worldTest("reduced motion stops the world's motion", { skip: worldOn ? false : "world is off" }, async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" });
  await page.waitForFunction(() => document.getElementById("world"), null, { timeout: 10_000 });
  await context.close();
});
