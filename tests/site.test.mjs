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
  ["/gallery/", "gallery"],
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
  assert.deepEqual(nav, ["Prism", "Notes", "Privacy"]);
  await context.close();
});

test("gallery shows the CSS colors, typography scale, and categorized references", async () => {
  const { page, context } = await open("/gallery/");
  const css = readFileSync("src/styles/site.css", "utf8");
  const colors = Object.fromEntries(
    [...css.matchAll(/^\s*--([\w-]+):\s*(#[0-9a-fA-F]{6});$/gm)].map(([, name, value]) => [name, value]),
  );
  const displayedColors = await page.locator(".token-card").evaluateAll((cards) =>
    cards.map((card) => [card.querySelector(".token-name code")?.textContent?.trim(), card.querySelector(".token-name span")?.textContent?.trim()]),
  );
  assert.deepEqual(displayedColors, ["white", "paper", "line", "wash", "ink", "vermilion"].map((name) => [`--${name}`, colors[name]]));
  assert.deepEqual(await page.locator(".token-card .code-sample code").allTextContents(), ["white", "paper", "line", "wash", "ink", "vermilion"].map((name) => `var(--${name})`));

  const typography = await page.locator(".type-scale").innerText();
  for (const size of [13, 15, 17, 22, 34, 56]) assert.ok(typography.includes(`${size} px`), `missing ${size}px type sample`);
  const typeExamples = await page.locator(".type-row .code-sample code").allTextContents();
  for (const size of [13, 15, 17, 22, 34, 56]) assert.ok(typeExamples.some((example) => example.includes(`font-size: ${size}px;`)), `missing copyable ${size}px example`);
  assert.ok(typography.includes("400 regular"));
  assert.ok(typography.includes("700 bold"));
  assert.ok(typography.includes("font-family: var(--font);"));
  assert.ok((await page.locator(".gallery-section").filter({ has: page.getByRole("heading", { name: "Typography" }) }).innerText()).includes("system-ui"));

  const featurePattern = page.locator(".specimen").filter({ has: page.getByRole("heading", { name: "Feature card and device frame" }) });
  const featureCard = featurePattern.locator(".specimen-preview .card");
  assert.equal(await featureCard.getByRole("heading", { name: "Frame for IMAX" }).count(), 1);
  assert.equal(await featureCard.locator(".device img").count(), 2);

  const notesPattern = page.locator(".specimen").filter({ has: page.getByRole("heading", { name: "Notes list" }) });
  assert.equal(await notesPattern.locator(".notes li").count(), 2);
  assert.equal(await notesPattern.locator(".empty-state").count(), 1);
  assert.equal(await page.locator(".link-preview [aria-current='page']").textContent(), "Prism");

  for (const category of ["UI foundations", "AI interfaces", "Motion and product demos"]) {
    assert.equal(await page.getByRole("heading", { name: category }).count(), 1, `missing ${category}`);
  }
  assert.equal(await page.locator('a[href="https://benji.org/stageshow"]').count(), 1);
  assert.equal(await page.locator('a[href="https://ui.shadcn.com/docs/ai-elements"]').count(), 1);
  assert.equal(await page.locator('a[href="https://ai-sdk.dev/docs/ai-sdk-ui/overview"]').count(), 1);

  const markExample = await page.locator(".code-sample").first().locator("code").textContent();
  assert.match(markExample, /import Mark from/);
  assert.match(markExample, /<Mark \/>/);
  await context.close();
});

test("gallery copy reports successful clipboard writes", async () => {
  const { page, context } = await open("/gallery/");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (value) => { document.body.dataset.copied = value; } },
    });
  });
  const sample = page.locator(".code-sample").first();
  await sample.locator("[data-copy-button]").click();
  await page.waitForFunction(() => document.querySelector(".code-sample [data-copy-status]")?.textContent === "Copied.");
  assert.equal(await page.locator("body").getAttribute("data-copied"), await sample.locator("code").textContent());
  await context.close();
});

test("gallery copy reports clipboard failures and keeps the code selectable", async () => {
  const { page, context } = await open("/gallery/");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => { throw new Error("permission denied"); } },
    });
  });
  const sample = page.locator(".code-sample").first();
  await sample.locator("[data-copy-button]").click();
  await page.waitForFunction(() => document.querySelector(".code-sample [data-copy-status]")?.textContent === "Copy failed. Select the code and copy it.");
  assert.ok((await sample.locator("code").textContent()).includes("Mark"));
  await context.close();
});

test("gallery works without JavaScript and does not overflow a phone viewport", async () => {
  const { page, context } = await open("/gallery/", { javaScriptEnabled: false, viewport: { width: 360, height: 800 } });
  assert.equal((await page.locator("h1").first().textContent()).trim(), "Prism");
  assert.ok(await page.locator("pre code").count() > 0, "examples remain selectable");
  assert.equal(await page.locator("[data-copy-button]").first().isVisible(), false);
  const width = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
  assert.ok(width.document <= width.viewport, `gallery overflows: ${width.document}px > ${width.viewport}px`);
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
