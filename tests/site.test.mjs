// The site's contract in a real browser against the built site (make verify ALL=1 serves dist/).
// Each test protects a visitor: the pages load without an error, read without JavaScript, take no script the
// policy does not name, paint before what is still loading, and pass an accessibility scan.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import * as playwright from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { check } from "./check.mjs";
import { readTextFit, watchMotion } from "./motion.mjs";

/** @import { Browser, BrowserContextOptions, Page } from "playwright" */
/** @import { Facts } from "../src/lib/facts.ts" */

const BASE = process.env.WORLD_URL ?? "http://localhost:4321";
// The browser engine the suite runs in. `make test-browsers` sets it to webkit and then firefox.
const ENGINE = process.env.ENGINE || "chromium";
if (!["chromium", "webkit", "firefox"].includes(ENGINE)) throw new Error(`ENGINE is ${ENGINE}. Use chromium, webkit, or firefox.`);
const homeHtml = readFileSync("dist/index.html", "utf8");
const isPlace = /data-home="place"/.test(homeHtml);
/** @type {Facts} */
const facts = JSON.parse(readFileSync("src/data/facts.json", "utf8"));
const onPage = { skip: isPlace ? "the home page is a place" : false };
const places = [
  ["/", "home"],
  ["/notes/", "notes"],
  ["/notes/start-here/", "note"],
  ["/support/", "support"],
  ["/privacy/", "privacy"],
  ["/nowhere/", "notfound"],
];
/** @type {Browser} */
let browser;

before(async () => {
  // Another site's preview may hold the port. Every test below would then pass or fail for that site.
  const served = await fetch(BASE + "/").then((response) => response.text());
  assert.equal(served, homeHtml, `${BASE} is not serving this folder's dist/. Stop the other preview and run make verify again.`);
  if (ENGINE === "chromium") {
    browser = await playwright.chromium.launch({ channel: "chrome", headless: true }).catch(() => playwright.chromium.launch({ headless: true }));
  } else {
    browser = await (ENGINE === "webkit" ? playwright.webkit : playwright.firefox).launch({ headless: true });
  }
});
after(async () => browser?.close());

/**
 * A page of the site in a context of its own, with every error it logs.
 * @param {string} path
 * @param {BrowserContextOptions} [options]
 * @param {boolean} [motion]
 */
const open = async (path, options = {}, motion = false) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  // CPU_SLOWDOWN=6 runs Chromium six times slower, to see on this machine what a busy CI runner sees.
  const slowdown = Number(process.env.CPU_SLOWDOWN ?? 1);
  if (slowdown > 1 && ENGINE === "chromium") {
    await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: slowdown });
  }
  if (motion) await page.addInitScript(watchMotion);
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(BASE + path, { waitUntil: "load" });
  return { page, context, errors };
};

// Open the menu and wait for it to finish arriving, so a measurement never reads it mid-fade. The test
// asks until the menu has no transition running, because with JavaScript off the page cannot wait itself.
const openMenu = async (/** @type {Page} */ page) => {
  await page.getByRole("button", { name: "Menu" }).click();
  const deadline = Date.now() + 5000;
  while (await page.locator("#site-menu").evaluate((menu) => menu.getAnimations().length > 0)) {
    assert.ok(Date.now() < deadline, "the menu never finished arriving");
  }
};


// A script element whose type is not JavaScript is a data block. The browser parses it and never runs it, so
// the policy's script-src does not govern it. Every other inline script is code, and the policy has to name it.
const DATA_BLOCK = /\stype="application\/ld\+json"/i;
const inlineScripts = (/** @type {string} */ html) => [...html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g)].filter((match) => !DATA_BLOCK.test(match[1]));

test("every place renders and logs no errors, visible jumps, or cut-off text", { concurrency: 3 }, async (t) => {
  const known = new Set(["/404.html", ...places.map(([path]) => path)]);
  const extra = readdirSync("dist", { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".html"))
    .map((name) => "/" + name.replace(/(^|\/)index\.html$/, "$1"))
    .filter((path) => !known.has(path))
    .map((path) => /** @type {const} */ ([path, null]));
  await Promise.all([...places, ...extra].map(([path, view]) => t.test(path, async (visit) => {
    const { page, context, errors } = await open(path, {}, true);
    visit.after(() => context.close());
    if (view) assert.equal(await page.evaluate(() => document.body.dataset.view), view, path);
    // The 404 page is served with status 404 on purpose; that is its only allowed error.
    const unexpected = errors.filter((e) => !(view === "notfound" && /status of 404/.test(e)));
    assert.deepEqual(unexpected, [], `${path} logged errors`);
    /** @type {string[]} */
    const cutOff = [];
    const readText = async () => {
      const fit = await page.evaluate(readTextFit);
      for (const reason of fit.exceptions) visit.diagnostic(reason);
      cutOff.push(...fit.findings);
    };
    if (path === "/") {
      await openMenu(page);
      await page.keyboard.press("Escape");
      if (!isPlace) await page.getByRole("tab").nth(1).click();
    }
    const motion = await page.evaluate(() => window.readMotion?.());
    assert.ok(motion, `${path} has no motion reader.`);
    // Without three on-time frames in five seconds the page was not measured for jumps, which is a skip with its reason.
    if (motion.measured) {
      for (const reason of motion.exceptions) visit.diagnostic(reason);
      assert.equal(motion.findings.length, 0, motion.findings.join("\n"));
    } else {
      visit.skip(`jumps not measured: this machine drew ${motion.frames} frames on time in five seconds`);
    }
    // Text is read at a desk and at the narrowest phone, where it is most likely not to fit. On the home page it is read
    // with the menu open and with each tab chosen, since a hidden panel is skipped.
    for (const width of [1440, 320]) {
      if (width !== 1440) {
        await page.setViewportSize({ width, height: 568 });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      await readText();
      if (path !== "/") continue;
      await openMenu(page);
      await readText();
      await page.keyboard.press("Escape");
      if (isPlace) continue;
      for (const tab of await page.getByRole("tab").all()) {
        await tab.click();
        await readText();
      }
    }
    assert.equal(cutOff.length, 0, cutOff.join("\n"));
  })));
});

test("the home page works with JavaScript off", onPage, async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false });
  const nav = await page.locator(".places a").allTextContents();
  assert.deepEqual(nav, ["Notes", "Support", "Privacy"]);
  // Every panel shows, the tab buttons do not, and the hero demo is a complete still.
  const panels = page.locator(".card .view");
  assert.equal(await panels.count(), 3, "three panels render");
  for (const panel of await panels.all()) assert.ok(await panel.isVisible(), "a panel is hidden");
  assert.equal(await page.getByRole("tablist").count(), 0, "tabs show with JavaScript off");
  // Without JavaScript the phone shows the app at rest: its name, its list, and Start.
  assert.equal(await page.locator(".demo .ad-title").textContent(), facts.product.name, "the hero still is missing");
  assert.ok(await page.locator('.demo [data-target="start"]').isVisible(), "the hero still has no Start");
  const stage = await page.locator(".demo .ss-stage").boundingBox();
  assert.ok(stage && stage.x + stage.width <= 1440, "the hero still overflows the page");
  await context.close();
});

check("menu", "the menu lists every place and works with JavaScript off, at a desk and on a phone", async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const { page, context } = await open("/notes/", { viewport, javaScriptEnabled: false });
    const menu = page.locator("#site-menu");
    assert.ok(!(await menu.isVisible()), "the menu starts closed");
    // On a narrow header the places leave it, so the menu is the only way around.
    if (!isPlace) assert.equal(await page.locator(".places").isVisible(), viewport.width >= 700, `the header's places at ${viewport.width}`);
    await openMenu(page);
    assert.deepEqual(await menu.locator("nav a").allTextContents(), ["Home", "Notes", "Support", "Privacy", "RSS"]);
    assert.equal(await menu.locator('a[aria-current="page"]').textContent(), "Notes", "the menu marks the current place");
    const box = await menu.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `the menu leaves the screen at ${viewport.width}`);
    for (const row of await menu.locator("a").all()) assert.ok(((await row.boundingBox())?.height ?? 0) >= 44, "a menu row is shorter than 44 px");
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await openMenu(page);
    await menu.getByRole("link", { name: "Privacy" }).click();
    await page.waitForURL(/\/privacy\/$/);
    await context.close();
  }
});

check("one-leading-action", "a page has at most one filled button, and it comes first", onPage, async () => {
  const { page, context } = await open("/");
  const kinds = await page.locator("main .button").evaluateAll((buttons) => buttons.map((button) => button.classList.contains("second")));
  assert.ok(kinds.length > 0, "the home page offers no next action");
  assert.deepEqual(kinds, kinds.map((_, index) => index > 0), "only the first action is filled");
  // A chosen tab must not look like the leading action.
  const filled = await page.locator(".button:not(.second)").first().evaluate((button) => getComputedStyle(button).backgroundColor);
  const tab = await page.locator('[data-slot="tabs-tab"][data-selected]').evaluate((button) => getComputedStyle(button).backgroundColor);
  assert.notEqual(tab, filled, "the chosen tab is filled like the leading action");
  await context.close();
});

// A link from a post should paint as soon as the page arrives. In WebKit 27.2, anchor() or
// position-try-fallbacks on the closed menu held the whole page's first paint until every script and
// image still loading had arrived (seen 2026-12-14). Chromium did not, so this starts Safari's engine
// whatever ENGINE says, holds one image back, and checks that the paint comes first.
test("in Safari's engine the first paint does not wait for what is still loading", { skip: ENGINE === "firefox" ? "firefox: this checks Safari's engine" : false }, async (t) => {
  let safari;
  try {
    safari = ENGINE === "webkit" ? browser : await playwright.webkit.launch({ headless: true });
  } catch (error) {
    // GitHub's machine installs WebKit for this test, so there a missing engine is a failure.
    if (process.env.GITHUB_ACTIONS || process.env.AGAIN === "1") throw error;
    return t.skip(`WebKit did not start, so run: npx playwright install webkit (${String(error).split("\n")[0]})`);
  }
  /** @type {import("playwright").BrowserContext | undefined} */
  let context;
  try {
    context = await safari.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const limit = 3000;
    await page.route(BASE + "/", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace("</body>", '<img src="/held.png" alt="" width="1" height="1"></body>') });
    });
    // Leave the request stalled until the page closes. If paint depends on load, it cannot occur.
    await page.route(BASE + "/held.png", () => {});
    await Promise.all([
      page.waitForRequest(BASE + "/held.png", { timeout: limit }),
      page.goto(BASE + "/", { waitUntil: "commit" }),
    ]);
    const paint = await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime, null, { timeout: limit })
      .catch(() => assert.fail("The first paint did not arrive while the image was held. Something on the page makes WebKit wait for loads."));
    const time = await paint.jsonValue();
    assert.ok(time < limit, `the first paint came at ${Math.round(time)} ms, above the ${limit} ms limit.`);
  } finally {
    if (safari === browser) await context?.close();
    else await safari.close();
  }
});

test("every page carries the security policy before anything that runs", async () => {
  for (const file of readdirSync("dist", { recursive: true }).filter((name) => String(name).endsWith(".html"))) {
    const html = readFileSync(`dist/${file}`, "utf8");
    const policy = html.match(/<meta http-equiv="content-security-policy" content="([^"]*)"/i);
    assert.ok(policy, `${file} has no security policy`);
    for (const rule of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
      assert.ok(policy[1].includes(rule), `${file}: the policy lost ${rule}`);
    }
    assert.ok(/script-src[^;]*'self'/.test(policy[1]) && !/script-src[^;]*'unsafe-(inline|eval)'/.test(policy[1]), `${file}: scripts are not held to this site`);
    // A meta policy governs only what follows it. Astro writes it after the layout's own head, so the
    // page router's script can come first. Anything before the policy must be a file of this site:
    // no inline script, and no address on another origin.
    const before = html.slice(0, policy.index);
    assert.equal(inlineScripts(before).length, 0, `${file}: an inline script comes before the policy`);
    for (const [, address] of before.matchAll(/<(?:script|link)[^>]*\s(?:src|href)="([^"]*)"/gi)) {
      assert.ok(/^\/(?!\/)/.test(address), `${file}: ${address} loads before the policy and is not a file of this site`);
    }
  }
});

// The build drops from each page's policy the hashes of scripts the page can never run. With the page router
// on, a page can run every other page's scripts, under its own policy.
test("each page's policy names every script the page can run, and no other", () => {
  const pages = readdirSync("dist", { recursive: true }).filter((name) => String(name).endsWith(".html"));
  const inline = (/** @type {string} */ html) => inlineScripts(html).map(([, , body]) => createHash("sha256").update(body).digest("base64"));
  const anywhere = [...new Set(pages.flatMap((file) => inline(readFileSync(`dist/${file}`, "utf8"))))].sort();
  for (const file of pages) {
    const html = readFileSync(`dist/${file}`, "utf8");
    const directive = /script-src[^;]*/.exec(html)?.[0] ?? "";
    const listed = [...directive.matchAll(/'sha256-([^']+)'/g)].map((match) => match[1]).sort();
    const routed = html.includes('name="astro-view-transitions-enabled"');
    assert.deepEqual(listed, routed ? anywhere : [...new Set(inline(html))].sort(), `${file}: the policy and the scripts the page can run differ`);
  }
});

// Dew is one element that every page shares, so the home page is read with Dew on, and the others as a visitor who turned
// Dew off in the menu sees them. A machine with no graphics processor took 42 seconds to draw Dew on all of them.
// The key is the one src/world/prefs.ts writes for a site at the root.
const withoutDew = { storageState: { cookies: [], origins: [{ origin: BASE, localStorage: [{ name: "/:mascot", value: "off" }] }] } };

// Waits until the page is idle, so its scripts have run, and then until no animation with an end is running, twice in a
// row, so a measurement never reads a color halfway through a fade. A loop that never ends is left running. Under load a
// script can show something after the first wait, which is why it repeats.
const settle = (/** @type {Page} */ page) => page.evaluate(async () => {
  await document.fonts.ready;
  const idle = () => new Promise((done) => ("requestIdleCallback" in window ? requestIdleCallback(() => done(undefined), { timeout: 1000 }) : setTimeout(done, 50)));
  const until = performance.now() + 5000;
  for (let quiet = 0; quiet < 2 && performance.now() < until;) {
    await idle();
    const running = document.getAnimations()
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
    quiet = running.length ? 0 : quiet + 1;
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
  }
});

/** @param {{ id: string, nodes: { target: unknown, failureSummary?: string }[] }[]} violations */
const named = (violations) => violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${String(n.target)} (${n.failureSummary?.replace(/\s+/g, " ")})`).join(", ")}`);

test("axe finds no violations on any place", { concurrency: 3 }, async (t) => {
  await Promise.all(places.flatMap(([path]) =>
    (/** @type {const} */ (["light", "dark"])).map((colorScheme) => t.test(`${path} ${colorScheme}`, async (visit) => {
      const { page, context } = await open(path, { colorScheme, reducedMotion: "reduce", ...(path !== "/" && withoutDew) });
      visit.after(() => context.close());
      if (path !== "/") assert.notEqual(await page.evaluate(() => document.querySelector("#dew")?.getAttribute("data-shown")), "true", "Dew is on after the visitor turned it off");
      await settle(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(named(violations), [], `${path} has axe violations in ${colorScheme} mode`);
      if (path === "/") {
        await openMenu(page);
        await settle(page);
        const open = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(named(open.violations), [], `the open menu has axe violations in ${colorScheme} mode`);
      }
    })),
  ));
});
