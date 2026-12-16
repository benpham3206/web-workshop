// The site's contract in a real browser against the built site (make verify serves dist/).
// The world tests run only when the home page ships the world canvas. The hero and tab tests
// run when the home page is a page; the place test runs when it is a place.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as playwright from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { budgets } from "../scripts/budgets.mjs";
import { writtenTags } from "../scripts/html.mjs";
import { check } from "./check.mjs";

/** @import { Browser, BrowserContextOptions, Page } from "playwright" */
/** @import { Facts } from "../src/lib/facts.ts" */

const BASE = process.env.WORLD_URL ?? "http://localhost:4321";
// The browser engine the suite runs in. `make test-browsers` sets it to webkit and then firefox.
const ENGINE = process.env.ENGINE || "chromium";
if (!["chromium", "webkit", "firefox"].includes(ENGINE)) throw new Error(`ENGINE is ${ENGINE}. Use chromium, webkit, or firefox.`);
// Skips a test in every engine but Chromium, with the reason it cannot run elsewhere.
// WebKit and Firefox gave paint and request times in whole milliseconds on 2026-12-14, so a request made in the
// same millisecond as the paint reads as equal to it there. Chromium's clock is finer, so it stays strict.
const afterPaint = (/** @type {{ paint?: number | null, request?: number | null }} */ { paint, request }) =>
  paint != null && request != null && paint > 0 && (ENGINE === "chromium" ? request > paint : request >= paint);
const chromiumOnly = (/** @type {string} */ reason) => (ENGINE === "chromium" ? false : `${ENGINE}: ${reason}`);
const homeHtml = readFileSync("dist/index.html", "utf8");
const worldOn = /id="world"/.test(homeHtml);
const mascotOn = /id="dew"/.test(homeHtml);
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
// How long Dew gets to draw or change state. A machine with no GPU, such as a hosted CI runner,
// draws WebGL in software and takes several times as long.
let patience = 6500;

before(async () => {
  // Another site's preview may hold the port. Every test below would then pass or fail for that site.
  const served = await fetch(BASE + "/").then((response) => response.text());
  assert.equal(served, homeHtml, `${BASE} is not serving this folder's dist/. Stop the other preview and run make verify again.`);
  // GitHub's runner draws WebGL in software, which is many times slower. SOFTWARE_WEBGL=1 uses the same
  // renderer here. It did not make the tests that failed on GitHub fail on a Mac.
  if (ENGINE === "chromium") {
    const args = process.env.SOFTWARE_WEBGL ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [];
    browser = await playwright.chromium.launch({ channel: "chrome", args }).catch(() => playwright.chromium.launch({ args }));
  } else {
    browser = await (ENGINE === "webkit" ? playwright.webkit : playwright.firefox).launch();
  }
  const probe = await browser.newPage();
  const renderer = await probe.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  });
  await probe.close();
  if (/swiftshader|llvmpipe|software/i.test(renderer)) patience = 26_000;
});
after(async () => browser?.close());

/**
 * A page of the site in a context of its own, with every error it logs.
 * @param {string} path
 * @param {BrowserContextOptions} [options]
 * @param {(page: Page) => Promise<unknown>} [setup] runs before the page is opened
 */
const open = async (path, options = {}, setup) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await setup?.(page);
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

// Lets the browser draw this many frames. A test that expects no change waits on frames, the thing a
// change would be drawn in.
const frames = (/** @type {Page} */ page, /** @type {number} */ count) => page.evaluate((count) => /** @type {Promise<void>} */ (new Promise((done) => {
  const next = (/** @type {number} */ left) => (left ? requestAnimationFrame(() => next(left - 1)) : done());
  next(count);
})), count);

// The one fixed wait in these tests, for a check that nothing happens where no frame or event marks
// the time. The page gets this long to do the wrong thing. RELEASE.md names both uses.
// biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: this is the one place a test waits on purpose.
const nothingHappensFor = (/** @type {Page} */ page, /** @type {number} */ milliseconds) => page.waitForTimeout(milliseconds);

test("the suite runs in the engine ENGINE names", () => {
  assert.equal(browser.browserType().name(), ENGINE);
});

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
  assert.ok((await page.locator("main").textContent())?.includes(facts.product.status_line), "the status line is missing");
  await page.goto(BASE + "/privacy/");
  const text = (await page.locator("main").textContent()) ?? "";
  for (const item of [...facts.privacy.collected, ...facts.privacy.on_device]) assert.ok(text.includes(item.label), `the privacy page leaves out ${item.label}`);
  for (const sensor of facts.sensors) assert.ok(text.includes(sensor.purpose), `the privacy page leaves out why the app reads ${sensor.name}`);
  await context.close();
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

test("the hero still fits a phone with JavaScript off", onPage, async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const stage = await page.locator(".demo .ss-stage").boundingBox();
  assert.ok(stage && stage.width <= 390 && stage.x >= 0, `the still is ${stage?.width}px wide at x ${stage?.x}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, "the page scrolls sideways");
  await context.close();
});

test("the home page logs no errors through hydration", async () => {
  const { page, context, errors } = await open("/", { reducedMotion: "reduce" });
  try {
    if (!isPlace) {
      await page.locator(".demo .ss-stage[data-still='true']").waitFor();
      await page.getByRole("tablist", { name: "About the app" }).scrollIntoViewIfNeeded();
    }
    await page.locator("astro-island[ssr]").first().waitFor({ state: "detached" });
    assert.deepEqual(errors, [], "The home page logged errors during hydration.");
  } finally {
    await context.close();
  }
});

test("the hero demo plays, and holds its still frame under reduced motion", onPage, async () => {
  const { page, context, errors } = await open("/");
  const stage = page.locator(".demo .ss-stage");
  await page.waitForFunction(() => !document.querySelector(".demo astro-island[ssr]"));
  await page.waitForFunction(() => document.querySelector(".demo .ss-stage")?.getAttribute("data-mark") === "result", null, { timeout: 15_000 });
  // Read after the script has run: before the stage's first effect the attribute is absent either way.
  assert.equal(await stage.getAttribute("data-still"), null, "the demo is a still with motion allowed");
  assert.deepEqual(errors, []);
  await context.close();

  const reduced = await open("/", { reducedMotion: "reduce" });
  await reduced.page.waitForFunction(() => !document.querySelector(".demo astro-island[ssr]"));
  // The stage turns still in an effect after it hydrates, so wait for it instead of reading once.
  await reduced.page.waitForFunction(() => document.querySelector(".demo .ss-stage")?.getAttribute("data-still") === "true", null, { timeout: 15_000 });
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

// This has no switch. A site may draw any menu it likes, or none, and a visitor whose scripts fail still gets around.
test("links a visitor can see reach every place with JavaScript off, at a desk and on a phone", async () => {
  const OPENERS = "summary, [popovertarget], [commandfor]";
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, context } = await open("/", { javaScriptEnabled: false, viewport });
    const seen = async () => (await page.locator("a[href]").filter({ visible: true }).evaluateAll((links) =>
      links.map((link) => new URL(/** @type {HTMLAnchorElement} */ (link).href)).filter((to) => to.origin === location.origin).map((to) => to.pathname)));
    const reached = new Set(["/"]);
    // A path found on the way is added to the set, and the loop then visits it too.
    for (const path of reached) {
      if (!path.endsWith("/")) continue;
      await page.goto(BASE + path);
      for (const to of await seen()) reached.add(to);
      for (let opener = 0; opener < await page.locator(OPENERS).filter({ visible: true }).count(); opener++) {
        await page.locator(OPENERS).filter({ visible: true }).nth(opener).click();
        for (const to of await seen()) reached.add(to);
        await page.goto(BASE + path);
      }
    }
    const missed = places.map(([path]) => path).filter((path) => path !== "/nowhere/" && !reached.has(path));
    assert.deepEqual(missed, [], `at ${viewport.width} px wide, no visible link leads to ${missed.join(", ")}`);
    await context.close();
  }
});

check("menu", "a long name leaves the menu button at the end of the header, and the menu on the screen", async () => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
    const { page, context } = await open("/notes/", { viewport });
    await page.locator(".wordmark").evaluate((name) => { name.textContent = "Long example title for my product"; });
    const mark = await page.locator(".mark").boundingBox();
    const button = await page.getByRole("button", { name: "Menu" }).boundingBox();
    // The button's box reaches 10 px past the header's edge, so its lines sit on that edge.
    const gutter = await page.locator(".chrome").evaluate((header) => Number.parseFloat(getComputedStyle(header).paddingInlineEnd));
    assert.ok(mark && button, `the header has no mark or menu button at ${viewport.width}`);
    assert.ok(Math.abs(button.x + button.width - (viewport.width - gutter + 10)) <= 1, `the menu button left the end of the header at ${viewport.width}: ${JSON.stringify(button)}`);
    if (!isPlace) {
      assert.ok(button.y < mark.y + mark.height && mark.y < button.y + button.height, `the menu button dropped to a second row at ${viewport.width}`);
      assert.ok(mark.x + mark.width <= button.x, `the name runs under the menu button at ${viewport.width}`);
    }
    await openMenu(page);
    const box = await page.locator("#site-menu").boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width, `the menu leaves the screen at ${viewport.width}: ${JSON.stringify(box)}`);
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

check("footer-at-bottom", "a short page keeps its footer at the bottom of the window", onPage, async () => {
  const { page, context } = await open("/support/", { viewport: { width: 1440, height: 1200 } });
  const footer = await page.locator(".colophon").boundingBox();
  assert.ok(footer && Math.abs(footer.y + footer.height - 1200) <= 1, "space is left under the footer");
  await context.close();
});

test("the browser's own bar takes the page color from the product's tokens", () => {
  for (const mode of /** @type {const} */ (["light", "dark"])) {
    const meta = new RegExp(`<meta name="theme-color" content="([^"]+)" media="\\(prefers-color-scheme: ${mode}\\)"`).exec(homeHtml);
    // With the world on the page is dark in light mode too, and the bar matches the page.
    const page = facts.tokens[facts.site.world ? "dark" : mode].page;
    assert.equal(meta?.[1], page, `the ${mode} theme color is not the color of the page`);
  }
});

test("the skip link stays out of sight at any text size until it has focus", async () => {
  for (const size of ["100%", "200%", "320%"]) {
    const { page, context } = await open("/", { viewport: { width: 390, height: 844 } });
    await page.evaluate((value) => { document.documentElement.style.fontSize = value; }, size);
    const skip = page.locator(".skip");
    const hidden = await skip.boundingBox();
    // Text spills out of a 1 px box unless the box also clips it.
    const clipped = await skip.evaluate((link) => getComputedStyle(link).clipPath !== "none" && getComputedStyle(link).overflow === "hidden");
    assert.ok(hidden && (hidden.y + hidden.height <= 0 || (hidden.width <= 1 && hidden.height <= 1 && clipped)), `at ${size} the skip link shows: ${JSON.stringify(hidden)}`);
    // Safari's Tab skips links unless a setting is on, and Option-Tab reaches them ("Keyboard shortcuts
    // and gestures in Safari on Mac", https://support.apple.com/guide/safari/keyboard-and-other-shortcuts-cpsh003/mac,
    // read 2026-12-14). Playwright's WebKit does the same.
    await page.keyboard.press(ENGINE === "webkit" ? "Alt+Tab" : "Tab");
    assert.ok(await skip.evaluate((link) => link === document.activeElement), "the skip link is not the first stop");
    const shown = await skip.boundingBox();
    assert.ok(shown && shown.y >= 0 && shown.height >= 24 && shown.x >= 0 && shown.x + shown.width <= 390, `at ${size} the focused skip link is off the screen: ${JSON.stringify(shown)}`);
    await context.close();
  }
});

check("footer-rule", "the footer's rule starts and ends where the column does", onPage, async () => {
  const { page, context } = await open("/support/", { viewport: { width: 1280, height: 800 } });
  const edges = await page.evaluate(() => {
    const inner = (/** @type {Element} */ element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return [box.left + parseFloat(style.paddingLeft), box.right - parseFloat(style.paddingRight)];
    };
    const footer = document.querySelector(".colophon");
    const main = document.querySelector("main");
    if (!footer || !main) throw new Error("the page has no footer or no main");
    const box = footer.getBoundingClientRect();
    const rule = getComputedStyle(footer, "::before");
    // The rule is the footer's own top border, or a line the footer draws inside itself.
    const drawn = parseFloat(getComputedStyle(footer).borderTopWidth) > 0
      ? [box.left, box.right]
      : [box.left + parseFloat(rule.left), box.right - parseFloat(rule.right)];
    return { column: inner(main), drawn };
  });
  assert.ok(Math.abs(edges.drawn[0] - edges.column[0]) <= 1 && Math.abs(edges.drawn[1] - edges.column[1]) <= 1,
    `the rule runs ${edges.drawn.join(" to ")}, the column ${edges.column.join(" to ")}`);
  await context.close();
});

// The red, green, blue, and alpha of a computed color, which a browser writes as rgb(), rgba(), or color(srgb ...).
const channels = (/** @type {string} */ color) => {
  const srgb = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)/.exec(color);
  if (srgb) return [...srgb.slice(1, 4).map((v) => Number(v) * 255), srgb[4] === undefined ? 1 : Number(srgb[4])];
  const [r, g, b, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
  return [r, g, b, a];
};
// The contrast ratio of two colors, as WCAG 2.2 defines it.
const ratio = (/** @type {string} */ one, /** @type {string} */ two) => {
  const light = (/** @type {string} */ color) => channels(color).slice(0, 3)
    .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [high, low] = [light(one), light(two)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
};

// What the header draws behind itself, on its own box or on the layer under its words.
const bar = (/** @type {Page} */ page) => page.locator(".chrome").evaluate((header) => {
  const layer = getComputedStyle(header, "::before");
  const drawn = layer.content === "none" ? getComputedStyle(header) : layer;
  return {
    floats: ["sticky", "fixed"].includes(getComputedStyle(header).position),
    top: header.getBoundingClientRect().top,
    filter: drawn.getPropertyValue("backdrop-filter") || drawn.getPropertyValue("-webkit-backdrop-filter") || "none",
    background: drawn.backgroundColor,
  };
});

// Two kinds of check follow. A floor holds for every site made from the workshop, whatever its look. The
// rest state the look of the workshop's example, which a builder replaces, so a generated or adopted site
// leaves them out.
const isExample = !existsSync(".web-workshop.json");
const onExample = (/** @type {string | boolean} */ also = false) => ({ skip: isExample ? also : "a site made from the workshop chooses its own look" });

// world.md, Surfaces: the header stays at the top, and what you read scrolls under it.
test("the header stays at the top and is translucent over what scrolls under it", onExample(), async () => {
  const { page, context } = await open("/privacy/", { viewport: { width: 390, height: 400 } });
  await page.evaluate(() => window.scrollTo(0, 300));
  await frames(page, 2);
  const header = await bar(page);
  assert.ok(await page.evaluate(() => window.scrollY > 100), "the page did not scroll");
  assert.ok(Math.abs(header.top) <= 0.5, `the header scrolled away, to ${header.top}`);
  assert.match(header.filter, /blur\(/, "the header does not blur what is under it");
  assert.ok(channels(header.background)[3] < 1, `the header is solid: ${header.background}`);
  await context.close();
});

// A floor: a header that stays over the page and lets it show through has to turn solid when it cannot blur.
test("a floating header is solid where the browser cannot blur", async () => {
  const { page, context } = await open("/privacy/");
  const usual = await bar(page);
  // Drop the rules a browser without backdrop-filter would skip.
  const dropped = await page.evaluate(() => {
    let count = 0;
    for (const sheet of document.styleSheets) {
      for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) {
        const rule = sheet.cssRules[i];
        if (rule instanceof CSSSupportsRule && rule.conditionText.includes("backdrop-filter")) {
          sheet.deleteRule(i);
          count += 1;
        }
      }
    }
    return count;
  });
  if (isExample) assert.ok(dropped > 0, "no rule asks whether the browser can blur");
  if (usual.floats && channels(usual.background)[3] < 1) {
    const header = await bar(page);
    assert.equal(channels(header.background)[3], 1, `the header shows what is under it: ${header.background}`);
  }
  await context.close();
});

test("a floating header is solid when the visitor reduces transparency", { skip: chromiumOnly("only Chromium can be told the visitor reduces transparency") }, async () => {
  const { page, context } = await open("/privacy/");
  const session = await context.newCDPSession(page);
  await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] });
  assert.ok(await page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches), "the setting did not reach the page");
  const header = await bar(page);
  if (header.floats) {
    assert.equal(channels(header.background)[3], 1, `the header shows what is under it: ${header.background}`);
    assert.equal(header.filter, "none");
  }
  await context.close();
});

test("asking for more contrast never weakens quiet text", async () => {
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    const read = async (/** @type {"more" | "no-preference"} */ contrast) => {
      const { page, context } = await open("/privacy/", { colorScheme, contrast });
      const ground = await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor);
      const text = await page.locator("body").evaluate((body) => getComputedStyle(body).color);
      const quiet = await page.locator(".colophon a").first().evaluate((link) => getComputedStyle(link).color);
      const line = await page.locator(".colophon").evaluate((footer) => getComputedStyle(footer, "::before").borderTopColor);
      const header = await bar(page);
      await context.close();
      return { text: ratio(text, ground), quiet: ratio(quiet, ground), line: ratio(line, ground), header };
    };
    const usual = await read("no-preference");
    const more = await read("more");
    assert.ok(more.quiet >= usual.quiet - 0.01, `${colorScheme}: quiet text went from ${usual.quiet.toFixed(2)} down to ${more.quiet.toFixed(2)}`);
    assert.ok(more.quiet >= Math.min(7, more.text) - 0.01, `${colorScheme}: quiet text is ${more.quiet.toFixed(2)} to 1 when more contrast is asked for`);
    if (more.header.floats) assert.equal(channels(more.header.background)[3], 1, `${colorScheme}: the header stays translucent`);
    if (isExample) {
      assert.ok(more.quiet > usual.quiet * 1.3, `${colorScheme}: quiet text barely changed, from ${usual.quiet.toFixed(2)} to ${more.quiet.toFixed(2)}`);
      assert.ok(more.line >= 3, `${colorScheme}: a line is ${more.line.toFixed(2)} to 1 against the page`);
    }
  }
});

test("headings follow the type scale world.md names", onExample(), async () => {
  for (const [width, size] of [[1440, 64], [390, 40]]) {
    const { page, context } = await open("/privacy/", { viewport: { width, height: 900 } });
    const title = await page.locator("h1").evaluate((h1) => {
      const { fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(h1);
      return { size: parseFloat(fontSize), weight: fontWeight, line: parseFloat(lineHeight), spacing: parseFloat(letterSpacing) };
    });
    assert.equal(title.size, size, `the page title at ${width}`);
    assert.equal(title.weight, "600", `the page title's weight at ${width}`);
    assert.ok(Math.abs(title.line - (size + 4)) <= 0.5, `the page title's line at ${width} is ${title.line}`);
    assert.ok(Math.abs(title.spacing + size / 100) <= 0.05, `the page title's spacing at ${width} is ${title.spacing}`);
    const body = await page.locator("body").evaluate((b) => [parseFloat(getComputedStyle(b).fontSize), parseFloat(getComputedStyle(b).lineHeight)]);
    assert.ok(body[0] === 17 && Math.abs(body[1] - 25) <= 0.1, `body text is ${body[0]} on ${body[1]}`);
    await context.close();
  }
});

// A floor: with reduced motion nothing on any place is animated across the screen, and a press moves nothing.
test("with reduced motion nothing moves on any place", async () => {
  for (const [path] of places) {
    const { page, context } = await open(path, { reducedMotion: "reduce" });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await frames(page, 2);
    const moving = await page.evaluate(() => document.getAnimations()
      .flatMap((animation) => /** @type {KeyframeEffect} */ (animation.effect).getKeyframes())
      .flatMap((frame) => Object.keys(frame).filter((key) => /^(?:transform|translate|scale|rotate|offsetDistance)$/.test(key))));
    assert.deepEqual(moving, [], `${path} moves with reduced motion on`);
    const button = page.locator("main .button").first();
    if (await button.count()) {
      await button.scrollIntoViewIfNeeded();
      await button.hover();
      await page.mouse.down();
      assert.equal(await button.evaluate((b) => getComputedStyle(b).transform), "none", `${path}: a press moves its button`);
      // Let go away from the button, so nothing is followed.
      await page.mouse.move(0, 0);
      await page.mouse.up();
    }
    await context.close();
  }
});

test("a press and a tile each keep a gentler equal under reduced motion", onExample(onPage.skip), async () => {
  const look = async (/** @type {"reduce" | "no-preference"} */ reducedMotion) => {
    const { page, context } = await open("/", { reducedMotion });
    const tile = await page.locator(".card").evaluate((card) => (CSS.supports("animation-timeline: view()") ? getComputedStyle(card).animationName : null));
    const button = page.locator("main .button").first();
    const rest = await button.evaluate((b) => getComputedStyle(b).backgroundColor);
    await button.hover();
    await page.mouse.down();
    await button.evaluate((b) => Promise.all(b.getAnimations().map((animation) => animation.finished)));
    const pressed = await button.evaluate((b) => ({ fill: getComputedStyle(b).backgroundColor, transform: getComputedStyle(b).transform }));
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await context.close();
    return { tile, rest, ...pressed };
  };
  const moving = await look("no-preference");
  const still = await look("reduce");
  assert.notEqual(moving.fill, moving.rest, "a press leaves the fill as it was");
  assert.match(moving.transform, /^matrix\(0\.97,/, "a press does not shrink the button");
  assert.notEqual(still.fill, still.rest, "with reduced motion a press leaves no sign");
  if (moving.tile !== null) {
    assert.equal(moving.tile, "rise", "a tile does not rise into view");
    assert.equal(still.tile, "surface", "with reduced motion a tile does not fade in");
  }
});

// The six colors, and the three worked out from them, come from the tokens, so another set reaches every part the example draws. The phone's frame
// and the touch pointer are drawings from the kit, in their own colors.
test("a new palette reaches every part the site draws", onExample(onPage.skip), async () => {
  const another = { "--page": "#010A14", "--card": "#13293D", "--line": "#3E5C76", "--quiet": "#9DB4C0", "--text": "#E0FBFC", "--accent": "#FFB703",
    "--accent-text": "#FFC83D", "--on-accent": "#0B0704", "--accent-press": "#FFF3D6" };
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    for (const path of ["/", "/privacy/"]) {
      const { page, context } = await open(path, { colorScheme, reducedMotion: "reduce" });
      await openMenu(page);
      const paints = () => page.evaluate(async () => {
        await Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => null)));
        const drawn = [];
        for (const element of document.querySelectorAll("body, body *")) {
          if (element.closest(".ss-phone__bands, .ss-phone__island, .ss-cursor") || !element.getClientRects().length) continue;
          const name = `${element.tagName.toLowerCase()}.${element.getAttribute("class") ?? ""}`;
          const style = getComputedStyle(element);
          const own = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
          if (own) drawn.push([`${name} color`, style.color]);
          if (element instanceof SVGGeometryElement) {
            drawn.push([`${name} fill`, style.fill], [`${name} stroke`, style.stroke]);
          }
          for (const part of ["", "::before"]) {
            const look = part ? getComputedStyle(element, part) : style;
            if (part && look.content === "none") continue;
            drawn.push([`${name}${part} background`, look.backgroundColor]);
            if (parseFloat(look.borderTopWidth) > 0 && look.borderTopStyle !== "none") drawn.push([`${name}${part} border`, look.borderTopColor]);
          }
        }
        return drawn;
      });
      const before = await paints();
      await page.evaluate((colors) => {
        for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty(name, color);
      }, another);
      const after = await paints();
      assert.equal(after.length, before.length, "the page changed while it was read");
      const stayed = before.filter(([, color], i) => color === after[i][1] && color !== "none" && !/^rgba\(0, 0, 0, 0\)$|\/ 0\)$/.test(color));
      assert.deepEqual([...new Set(stayed.map(([part, color]) => `${part}: ${color}`))], [], `${path} in ${colorScheme}: these kept the old color`);
      await context.close();
    }
  }
});

test("what the page scrolls to lands below the header", async () => {
  const { page, context } = await open("/privacy/", { viewport: { width: 390, height: 500 } });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const gap = await page.locator("main h2").first().evaluate((heading) => {
    heading.scrollIntoView();
    return heading.getBoundingClientRect().top - Math.max(0, document.querySelector(".chrome")?.getBoundingClientRect().bottom ?? 0);
  });
  assert.ok(gap >= -0.5, `the heading is ${-gap}px under the header`);
  await context.close();
});

// world.md, Space: a page's first words start a section's distance below the header, not against it.
test("every page leaves a section's space under the header", onExample(), async () => {
  for (const [path] of places) {
    if (path === "/" && isPlace) continue;
    const { page, context } = await open(path);
    const gap = await page.evaluate(() => {
      const top = Math.min(...[...document.querySelectorAll("main h1, main time")].map((e) => e.getBoundingClientRect().top));
      return top - (document.querySelector(".chrome")?.getBoundingClientRect().bottom ?? 0);
    });
    assert.ok(gap >= 48, `${path} starts ${Math.round(gap)}px under the header`);
    await context.close();
  }
});

test("doubled text keeps every place inside a narrow screen", async () => {
  for (const [path] of places) {
    const { page, context } = await open(path, { viewport: { width: 320, height: 640 } });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await frames(page, 2);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 320, `${path} is ${wide}px wide with doubled text at 320`);
    await context.close();
  }
});

// The checks of the built files read HTML with scripts/html.mjs, and a browser is what decides what a page holds.
test("scripts/html.mjs reads a page's links, scripts, styles, and pictures as the browser does", async () => {
  const hard = `<!doctype html><!-- <link href=no> --><head><title><link href=no></title><LINK REL='stylesheet' href=/a.css Media="print"><meta content='1 > 0' name=x>
    <script data-x="</script" type=Module>"<style>no</style>"; a </b/.exec(c)</script ><style>a::after{content:'<link href=no>'}</style></head>
    <body><textarea><img src=no></textarea><img src=/b.png alt='"' alt="second"><a href='/x?a=1&amp;b=2&#x2F;'>1 < 2</a><!--><img src=c><!-- -- > --!><img src = d />
    <script type=text&sol;javascript>"<!--<script></script><img src=no>-->"</script><svg><a href=/in-svg /><title><a href=/title></a></title><p><textarea><img src=no></textarea></body>`;
  const names = ["a", "img", "link", "meta", "p", "script", "style", "svg", "textarea", "title"];
  const { page, context } = await open("/");
  const pages = [["a page written to be hard to read", hard]];
  for (const [path] of places) pages.push([path, await (await fetch(BASE + path)).text()]);
  for (const [path, html] of pages) {
    const seen = await page.evaluate(([html, names]) => [...new DOMParser().parseFromString(html, "text/html").querySelectorAll(names)]
      .map((e) => ({ name: e.localName, attributes: Object.fromEntries([...e.attributes].map((a) => [a.name.toLowerCase(), a.value])), text: /^(?:script|style)$/.test(e.localName) ? e.textContent : "" })), [html, names.join()]);
    const read = writtenTags(html, ...names).map(({ name, attributes, text }) => ({ name, attributes, text: /^(?:script|style)$/.test(name) ? text : "" }));
    assert.ok(read.length > 3, `${path} has tags to read`);
    assert.deepEqual(read, seen, path);
  }
  await context.close();
});

// A page is painted before its scripts run, and on a slow phone it stays that way for a while.
test("every place fits a narrow screen before any script runs", async () => {
  for (const [path] of places) {
    for (const size of ["100%", "200%"]) {
      const { page, context } = await open(path, { viewport: { width: 320, height: 640 }, javaScriptEnabled: false });
      await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, size);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= 320, `${path} is ${wide}px wide at 320 with text at ${size} and no script`);
      await context.close();
    }
  }
});

// The stage's script works out its scale. The stylesheet has to reach the same size first, or the demo shrinks and
// everything under it jumps when the script starts.
test("the hero's demo has its final size before its script runs", onExample(onPage.skip), async () => {
  const boxOf = (/** @type {Page} */ page) => page.locator(".demo").evaluate((demo) => {
    const drawn = demo.querySelector(".ss-stage")?.getBoundingClientRect();
    return [demo.getBoundingClientRect().height, drawn?.width ?? 0, drawn?.height ?? 0].map((size) => Math.round(size * 2) / 2);
  });
  for (const width of [320, 375, 390, 1440]) {
    const viewport = { width, height: 844 };
    const early = await open("/", { viewport, javaScriptEnabled: false });
    const before = await boxOf(early.page);
    await early.context.close();
    const { page, context } = await open("/", { viewport });
    await page.waitForFunction(() => document.querySelector(".demo astro-island:not([ssr])"));
    await frames(page, 2);
    const after = await boxOf(page);
    await context.close();
    assert.ok(after[0] > 0 && after[1] > 0, "the demo is drawn");
    assert.deepEqual(before, after, `at ${width}px the demo is ${before.join(" by ")} before its script runs and ${after.join(" by ")} after (its place's height, then the stage)`);
  }
});

// A fill under the row shows as a thin colored line around its rounded corner, so Delete is drawn only for a swipe.
test("the hero's Delete is drawn only while a swipe uncovers it", onExample(onPage.skip), async () => {
  const still = await open("/", { reducedMotion: "reduce" });
  const atRest = await still.page.locator(".ad-delete").evaluate((button) => getComputedStyle(button).visibility);
  await still.context.close();
  assert.equal(atRest, "hidden");
  const { page, context } = await open("/");
  await page.waitForFunction(() => {
    const button = document.querySelector(".ad-delete");
    return button && getComputedStyle(button).visibility === "visible";
  }, null, { timeout: 30_000 });
  await context.close();
});

// A link from a post should paint as soon as the page arrives. In WebKit 27.2, anchor() or
// position-try-fallbacks on the closed menu held the whole page's first paint until every script and
// image still loading had arrived (seen 2026-12-14). Chromium did not, so this starts Safari's engine
// whatever ENGINE says, holds one image back, and checks that the paint comes first.
test("in Safari's engine the first paint does not wait for what is still loading", { skip: ENGINE === "firefox" ? "firefox: this checks Safari's engine" : false }, async (t) => {
  let safari;
  try {
    safari = await playwright.webkit.launch();
  } catch (error) {
    // GitHub's machine installs WebKit for this test, so there a missing engine is a failure.
    if (process.env.GITHUB_ACTIONS) throw error;
    return t.skip(`WebKit did not start, so run: npx playwright install webkit (${String(error).split("\n")[0]})`);
  }
  try {
    const held = 3000;
    const page = await safari.newPage({ viewport: { width: 390, height: 844 } });
    await page.route(BASE + "/", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace("</body>", '<img src="/held.png" alt="" width="1" height="1"></body>') });
    });
    await page.route(BASE + "/held.png", async (route) => {
      await new Promise((done) => setTimeout(done, held));
      await route.fulfill({ status: 404 });
    });
    await page.goto(BASE + "/", { waitUntil: "commit" });
    const paint = await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint")[0]?.startTime, null, { timeout: 15_000 });
    const time = await paint.jsonValue();
    assert.ok(time < held, `the first paint came at ${Math.round(time)} ms, after the image that was held for ${held} ms. Something on the page makes WebKit wait for loads; anchor() on a closed popover does.`);
    // The held image is still waiting, and its answer has nowhere to go once the browser closes.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  } finally {
    await safari.close();
  }
});

// A tap on a link should open a page the browser already has. This stands between Safari's engine and the
// site, keeps each page for ten minutes as GitHub Pages does, and writes down what the site is asked for.
// The profile is on disk, because a private window in WebKit keeps nothing it loaded ahead.
test("in Safari's engine the pages this one links to load after the paint, and a tap asks for nothing more", { timeout: 60_000, skip: ENGINE === "firefox" ? "firefox: this checks Safari's engine" : isPlace && "the home page is a place" }, async (t) => {
  const links = ["/ahead-a/", "/ahead-a/#part", ...Array.from({ length: 9 }, (_, index) => `/ahead-${index}/`)];
  const left = ['href="/left.xml"', 'href="/left.pdf"', 'href="/left-action"', 'href="/left-query/?token=1"', 'href="/left-file/" download', 'href="/left-window/" target="_blank"', 'href="/left-out/" data-astro-prefetch="false"', 'href="https://example.com/left-site/"'];
  /** @type {string[]} */
  const asked = [];
  const between = createServer(async (request, response) => {
    const path = request.url ?? "/";
    asked.push(path);
    const answer = await fetch(new URL(path, BASE));
    const body = Buffer.from(await answer.arrayBuffer());
    const type = answer.headers.get("content-type") ?? "";
    response.writeHead(answer.status, { "content-type": type, "cache-control": "max-age=600" });
    // The links to leave out come first, where the limit of eight cannot hide them.
    const more = [`href="http://${request.headers.host}/left-full/"`, 'href="left-relative/"', 'href="/\\left-host/"', ...left, ...links.map((link) => `href="${link}"`)].map((attributes) => `<a ${attributes}>x</a>`).join(" ");
    const based = body.toString().replace("<head>", '<head><base target="_blank">').replace("</main>", '<a href="/left-based/">x</a><a href="/ahead-self/" target="_self">x</a></main>');
    response.end(path === "/?many" ? body.toString().replace("</main>", `<svg><a href="/left-drawing/"><text>x</text></a></svg><p>${more}</p></main>`) : path === "/?based" ? based : body);
  });
  await new Promise((done) => between.listen(0, "127.0.0.1", () => done(undefined)));
  const site = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (between.address()).port}`;
  const profile = mkdtempSync(join(tmpdir(), "pages-ahead-"));
  let safari;
  try {
    safari = await playwright.webkit.launchPersistentContext(profile, { viewport: { width: 390, height: 844 } });
  } catch (error) {
    between.close();
    rmSync(profile, { recursive: true, force: true });
    if (process.env.GITHUB_ACTIONS) throw error;
    return t.skip(`WebKit did not start, so run: npx playwright install webkit (${String(error).split("\n")[0]})`);
  }
  try {
    const page = await safari.newPage();
    /** The pages loaded ahead: what the browser asked for that is neither the page itself nor a file. */
    const ahead = () => asked.slice(1).filter((path) => !/^\/_astro\/|\.svg$/.test(path));
    const loaded = async (/** @type {number} */ count) => {
      const late = AbortSignal.timeout(10_000);
      while (ahead().length < count) await once(between, "request", { signal: late }).catch(() => assert.fail(`${count} pages should load ahead, and these did: ${ahead().join(" ") || "none"}`));
      await nothingHappensFor(page, 500);
      return ahead();
    };
    await page.goto(`${site}/`);
    const places = await loaded(3);
    assert.deepEqual([...places].sort(), ["/notes/", "/privacy/", "/support/"], "each place in the menu once, and not the feed");
    const times = await page.evaluate(() => ({
      paint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
      request: performance.getEntriesByType("resource").find((entry) => entry.name.endsWith("/support/"))?.startTime,
    }));
    assert.ok(times.paint !== undefined && times.request !== undefined && times.request >= times.paint, JSON.stringify(times));
    await page.locator('footer a[href="/support/"]').click();
    await page.waitForURL(`${site}/support/`);
    assert.equal(asked.filter((path) => path === "/support/").length, 1, "the tap asked the host for a page the browser had");

    asked.length = 0;
    await page.goto(`${site}/?many`);
    // The menu's three places come first and are still in the cache, so five of the eight are asked for.
    assert.deepEqual(await loaded(5), ["/ahead-a/", "/ahead-0/", "/ahead-1/", "/ahead-2/", "/ahead-3/"], "eight pages at most, and no feed, file, query, download, new window, drawing, full or relative address, or link that opts out");

    asked.length = 0;
    await page.goto(`${site}/?based`);
    assert.deepEqual(await loaded(1), ["/ahead-self/"], "the page's own <base> opens every other link in a new window");
  } finally {
    await safari.close();
    between.close();
    rmSync(profile, { recursive: true, force: true });
  }
});

// The build cuts from each page the CSS that can never apply to it (scripts/prune-page.mjs). Nothing it cut
// may ever match, in either appearance, with the menu open, or at any point of the demo's loop.
test("nothing the build cut from a page would have matched it", async () => {
  /** @type {Record<string, string[]>} */
  const report = JSON.parse(readFileSync(".astro/pruned-css.json", "utf8"));
  if (isExample) assert.ok((report["index.html"]?.length ?? 0) > 0, "the build cut nothing from the home page");
  // querySelector cannot wait for a pointer or the keyboard, and finds no pseudo-element, so each selector
  // is asked for the element those states and parts would belong to.
  const state = ":(?:hover|active|focus|focus-visible|focus-within)(?![\\w-])";
  const part = "::[\\w-]+(?:\\([^)]*\\))?|:(?:before|after)(?![\\w-])";
  const bare = (/** @type {string} */ selector) => selector
    .replace(new RegExp(`:not\\((?:\\s*${state}\\s*,?)+\\)`, "g"), "")
    // A state or a part that stands alone styles some element, so ask for any.
    .replace(new RegExp(`(^|[\\s>+~(,])(?=${state}|${part})`, "g"), "$1*")
    .replace(new RegExp(`${state}|${part}`, "g"), "");
  const pages = [["/", "index.html"], ["/notes/", "notes/index.html"], ["/notes/start-here/", "notes/start-here/index.html"],
    ["/support/", "support/index.html"], ["/privacy/", "privacy/index.html"], ["/nowhere/", "404.html"]];
  for (const [path, file] of pages) {
    for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
      const { page, context } = await open(path, { colorScheme });
      await page.evaluate((selectors) => {
        const seen = /** @type {Window & { matched?: Set<string>, rows?: string[] }} */ (window);
        const matched = (seen.matched = new Set());
        const rows = (seen.rows = [""]);
        const look = () => {
          for (const [cut, asked] of selectors) if (document.querySelector(asked)) matched.add(cut);
          const row = document.querySelector('.ad-row[data-target="row"]')?.getAttribute("data-state");
          if (row && row !== rows.at(-1)) rows.push(row);
        };
        new MutationObserver(look).observe(document.documentElement, { subtree: true, childList: true, attributes: true });
        look();
      }, (report[file] ?? []).map((selector) => [selector, bare(selector)]));
      await openMenu(page);
      await page.keyboard.press("Escape");
      if (path === "/" && !isPlace) {
        // One whole loop in one appearance: the example's demo works a second time. A builder's own demo
        // marks no such moment, so it gets about as long as a loop.
        if (colorScheme === "light") {
          if (await page.locator('.ad-row[data-target="row"]').count()) {
            await page.waitForFunction(() => (/** @type {Window & { rows?: string[] }} */ (window).rows ?? []).filter((row) => row === "working").length >= 2, null, { timeout: 45_000 });
          } else {
            await nothingHappensFor(page, 15_000);
          }
        }
        for (const tab of await page.locator('[data-slot="tabs-tab"]').all()) await tab.click();
      }
      const matched = await page.evaluate(() => [.../** @type {Window & { matched?: Set<string> }} */ (window).matched ?? []]);
      assert.deepEqual(matched, [], `${path} in ${colorScheme}: these were cut and would have applied`);
      await context.close();
    }
  }
});

// A script element whose type is not JavaScript is a data block. The browser parses it and never runs it, so
// the policy's script-src does not govern it. The test below, "the structured data is data", checks that in
// each engine. Every other inline script is code, and the policy has to name it.
const DATA_BLOCK = /\stype="application\/ld\+json"/i;
const inlineScripts = (/** @type {string} */ html) => [...html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g)].filter((match) => !DATA_BLOCK.test(match[1]));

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

test("the structured data is data: the browser parses it, and the policy blocks nothing", async () => {
  for (const [path] of places) {
    const html = readFileSync(path === "/nowhere/" ? "dist/404.html" : `dist${path}index.html`, "utf8");
    const blocks = [...html.matchAll(/<script[^>]*\stype="application\/ld\+json"[^>]*>/gi)].length;
    const { page, context, errors } = await open(path, {}, (page) => page.addInitScript(() => {
      const seen = /** @type {Window & { blocked?: string[] }} */ (window);
      seen.blocked = [];
      document.addEventListener("securitypolicyviolation", (event) => seen.blocked?.push(`${event.violatedDirective} ${event.blockedURI}`));
    }));
    const read = await page.evaluate(() => ({
      parsed: [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) => JSON.parse(script.textContent ?? "")),
      blocked: /** @type {Window & { blocked?: string[] }} */ (window).blocked ?? [],
    }));
    assert.equal(read.parsed.length, blocks, `${path}: the browser found ${read.parsed.length} structured data blocks and the page holds ${blocks}`);
    for (const data of read.parsed) assert.equal(data["@type"], "SoftwareApplication", path);
    assert.deepEqual(read.blocked, [], `${path} had something blocked by the policy`);
    assert.deepEqual(errors.filter((e) => !/status of 404/.test(e)), [], `${path} logged errors`);
    await context.close();
  }
  assert.ok(/application\/ld\+json/.test(homeHtml), "the home page holds the product's structured data");
});

test("axe finds no violations on any place", async () => {
  for (const [path] of places) {
    for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
      const { page, context } = await open(path, { colorScheme, reducedMotion: "reduce" });
      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(violations.map((v) => v.id), [], `${path} has axe violations in ${colorScheme} mode`);
      if (path === "/") {
        await openMenu(page);
        const open = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(open.violations.map((v) => v.id), [], `the open menu has axe violations in ${colorScheme} mode`);
      }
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
const worldTest = (/** @type {string} */ name, /** @type {() => Promise<void>} */ run) => test(name, { skip: worldOn ? false : "world is off" }, run);

worldTest("the world survives 10 navigations within its frame budget", async () => {
  const { page, context } = await open("/");
  await page.waitForFunction(() => document.getElementById("world"), null, { timeout: 10_000 });
  const frames = await page.evaluate(async () => {
    /** @type {number[]} */
    const gaps = [];
    let last = performance.now();
    const tick = (/** @type {number} */ t) => { gaps.push(t - last); last = t; requestAnimationFrame(tick); };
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

worldTest("the sound switch in the menu works on the first page and after a page change", async () => {
  const { page, context, errors } = await open("/");
  const sound = page.getByRole("switch", { name: "Sound" });
  try {
    await openMenu(page);
    assert.equal(await sound.getAttribute("aria-checked"), "false", "sound starts on");
    await sound.click();
    assert.equal(await sound.getAttribute("aria-checked"), "true");
    await page.locator("#site-menu").getByRole("link", { name: "Notes" }).click();
    await page.waitForURL(/\/notes\/$/);
    await openMenu(page);
    assert.equal(await sound.getAttribute("aria-checked"), "true", "the switch forgot its state after a page change");
    await sound.click();
    assert.equal(await sound.getAttribute("aria-checked"), "false", "the switch stopped working after a page change");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

worldTest("sound a visitor turned off stays off, however the first gesture arrives", async () => {
  const { page, context } = await open("/");
  // The menu is closed for some of these reads, so the switch is found by its id.
  const sound = page.locator("#sound-toggle");
  try {
    await openMenu(page);
    await sound.click();
    assert.equal(await sound.getAttribute("aria-checked"), "true");
    // The next visit: sound is wanted, and no gesture has happened yet.
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => window.__world);
    assert.equal(await sound.getAttribute("aria-checked"), "true", "the switch says off while sound is about to start");
    // Open the menu and use the switch from the keyboard alone.
    await page.getByRole("button", { name: "Menu" }).focus();
    await page.keyboard.press("Enter");
    await sound.focus();
    await page.keyboard.press("Space");
    assert.equal(await sound.getAttribute("aria-checked"), "false");
    await page.keyboard.press("Escape");
    // A press anywhere else must not bring sound back.
    await page.mouse.click(700, 500);
    await openMenu(page);
    assert.equal(await sound.getAttribute("aria-checked"), "false", "a later press turned sound back on");
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => window.__world);
    assert.equal(await sound.getAttribute("aria-checked"), "false", "the next visit forgot that sound is off");
  } finally { await context.close(); }
});

worldTest("the world names each place for a screen reader, after a page change too", async () => {
  const { page, context } = await open("/support/");
  try {
    await page.waitForFunction(() => document.getElementById("world-live")?.textContent);
    assert.equal(await page.locator("#world-live").textContent(), "The sky turns.");
    await page.locator(".colophon").getByRole("link", { name: "Notes" }).click();
    await page.waitForURL(/\/notes\/$/);
    await page.locator("main").getByRole("link").first().click();
    await page.waitForURL(/\/notes\/.+\/$/);
    // The header was drawn again twice. The line has to reach the one on the page now.
    await page.waitForFunction(() => document.getElementById("world-live")?.textContent === "The sky holds while you read.", null, { timeout: 5000 });
  } finally { await context.close(); }
});

worldTest("the world sits behind the page, and the page stays readable over it", async () => {
  const { page, context } = await open("/", { colorScheme: "light" });
  const world = await page.locator("#world").evaluate((canvas) => ({ position: getComputedStyle(canvas).position, top: canvas.getBoundingClientRect().top }));
  assert.deepEqual(world, { position: "fixed", top: 0 }, "the canvas is in the page's flow");
  const title = await page.locator("h1").boundingBox();
  assert.ok(title && title.y < 900, "the canvas pushed the page below the first screen");
  // The sky is night, so the page takes its dark colors whatever the visitor's setting.
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
  await context.close();
});

worldTest("reduced motion stops the world's motion", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" });
  await page.waitForFunction(() => document.getElementById("world"), null, { timeout: 10_000 });
  await context.close();
});

// `skip` names why a test cannot run in this engine, or is false.
const dewTest = (/** @type {string} */ name, /** @type {() => Promise<void>} */ run, /** @type {string | false} */ skip = false) => test(name, { skip: mascotOn ? skip : "mascot is off" }, run);
const ready = (/** @type {Page} */ page) =>
  page.waitForFunction(() => document.querySelector("#dew")?.getAttribute("data-ready") === "true", null, { timeout: patience });
const dewState = (/** @type {Page} */ page, /** @type {string} */ state) => page.waitForFunction(
  (state) => document.querySelector("#dew")?.getAttribute("data-state") === state, state, { timeout: patience },
);
const dewCenter = (/** @type {Page} */ page) => page.locator("#dew").evaluate((element) => {
  const root = /** @type {HTMLElement} */ (element);
  return {
    x: Number.parseFloat(root.style.getPropertyValue("--dew-x")),
    y: Number.parseFloat(root.style.getPropertyValue("--dew-y")),
  };
});

// Dew writes its caption, its state and its place only inside a draw, and the next draw can change
// them before a test reads them. This keeps what each draw left on screen in window.dewFrames, so a
// test reads the draw that answered an action, on a fast machine or a slow one.
const watchDew = (/** @type {Page} */ page) => page.addInitScript(() => {
  window.dewFrames = [];
  // Every draw writes data-ready, and nothing else does.
  new MutationObserver(() => {
    const root = /** @type {HTMLElement} */ (document.querySelector("#dew"));
    const caption = /** @type {HTMLElement} */ (root.querySelector("[data-dew-caption]"));
    const px = (/** @type {string} */ name) => Number.parseFloat(root.style.getPropertyValue(name));
    window.dewFrames.push({
      line: caption.textContent, shown: caption.checkVisibility(), ready: root.dataset.ready, state: root.dataset.state,
      frost: root.dataset.frost, mood: root.dataset.mood, party: root.dataset.party,
      x: px("--dew-x"), y: px("--dew-y"), radius: px("--dew-radius"),
    });
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-ready"] });
});
const drawCount = (/** @type {Page} */ page) => page.evaluate(() => window.dewFrames.length);
/**
 * The first draw after `since` whose fields equal `want`.
 * @param {Page} page
 * @param {number} since
 * @param {Partial<DewFrame>} want
 * @param {string} message
 * @returns {Promise<DewFrame>}
 */
const dewFrame = (page, since, want, message) => page.waitForFunction(
  ({ since, want }) => window.dewFrames.slice(since)
    .find((frame) => Object.entries(want).every(([key, value]) => frame[/** @type {keyof DewFrame} */ (key)] === value)),
  { since, want }, { timeout: patience },
).then((found) => /** @type {Promise<DewFrame>} */ (found.jsonValue()), () => assert.fail(message));
// Waits for a draw after `since` that shows a line matching `pattern`.
const dewSays = (/** @type {Page} */ page, /** @type {number} */ since, /** @type {RegExp} */ pattern, /** @type {string} */ message) => page.waitForFunction(
  ({ since, source }) => window.dewFrames.slice(since).some((frame) => frame.shown && new RegExp(source).test(frame.line ?? "")),
  { since, source: pattern.source }, { timeout: patience },
).catch(() => assert.fail(message));
// Waits until a page that was going to fetch Dew's code has done so. The loader asks for the code from a
// paint observer it registers at the load event, before this one. One task calls every observer that
// holds an entry, in the order they registered (Performance Timeline, "Queue the PerformanceObserver
// task", https://w3c.github.io/performance-timeline/, read 2026-12-14). So once this observer sees the
// first contentful paint, the loader's request has started, and an idle network means it has finished.
const pastPaint = async (/** @type {Page} */ page) => {
  await page.evaluate(() => /** @type {Promise<void>} */ (new Promise((done) => new PerformanceObserver((list, observer) => {
    if (!list.getEntriesByName("first-contentful-paint").length) return;
    observer.disconnect();
    done();
  }).observe({ type: "paint", buffered: true }))));
  await page.waitForLoadState("networkidle");
};
const mascotFetches = (/** @type {Page} */ page) => page.evaluate(() => performance.getEntriesByType("resource")
  .filter((entry) => /\/mascot\.[\w-]+\.js$/.test(entry.name)).map((entry) => entry.startTime));
// Dew draws only when something changes, so a test that proves nothing changed asks for one draw and
// reads it. A pointer move far from Dew asks for a draw and changes nothing a test reads.
const nextDraw = async (/** @type {Page} */ page) => {
  const since = await drawCount(page);
  await page.evaluate(() => dispatchEvent(new PointerEvent("pointermove", { clientX: 1, clientY: 1, pointerId: 1, pointerType: "mouse" })));
  return dewFrame(page, since, {}, "Dew did not draw after a pointer move");
};

dewTest("Dew draws after the page paints and logs no errors", async () => {
  const { page, context, errors } = await open("/", {}, watchDew);
  try {
    await ready(page);
    const timing = await page.evaluate(() => ({
      paint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
      request: performance.getEntriesByType("resource").find((entry) => /\/mascot\.[\w-]+\.js$/.test(entry.name))?.startTime,
    }));
    assert.ok(afterPaint(timing), JSON.stringify(timing));
    const formed = await dewFrame(page, 0, { ready: "true" }, "Dew never read as ready");
    assert.deepEqual([formed.line, formed.shown], ["hi, i'm dew. boop me", true], "the draw that formed Dew did not show its greeting");
    const canvas = page.locator("#dew canvas");
    assert.ok(await canvas.isVisible());
    assert.equal(await canvas.evaluate((el) => /** @type {HTMLCanvasElement} */ (el).getContext("webgl2")?.isContextLost()), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

// Keeps the page from painting any content until the test lets it.
const holdPaint = (/** @type {Page} */ page) => page.addInitScript(() => {
  const hide = () => { document.documentElement.style.visibility = "hidden"; };
  if (document.documentElement) return hide();
  new MutationObserver((_, watch) => {
    if (!document.documentElement) return;
    hide();
    watch.disconnect();
  }).observe(document, { childList: true });
});

worldTest("the world's code is not requested while the page has yet to paint", async () => {
  const { page, context } = await open("/", {}, holdPaint);
  const seen = () => page.evaluate(() => ({
    paint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    request: performance.getEntriesByType("resource").find((entry) => /\/world\.[\w-]+\.js$/.test(entry.name))?.startTime ?? null,
  }));
  try {
    await frames(page, 24);
    assert.deepEqual(await seen(), { paint: null, request: null });
    await page.evaluate(() => { document.documentElement.style.visibility = ""; });
    await page.waitForFunction(() => performance.getEntriesByType("resource").some((entry) => /\/world\.[\w-]+\.js$/.test(entry.name)), null, { timeout: 6000 });
    const after = await seen();
    assert.ok(afterPaint(after), JSON.stringify(after));
  } finally { await context.close(); }
});

dewTest("Dew's code is not requested while the page has yet to paint", async () => {
  const { page, context } = await open("/", {}, holdPaint);
  const seen = () => page.evaluate(() => ({
    paint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    request: performance.getEntriesByType("resource").find((entry) => /\/mascot\.[\w-]+\.js$/.test(entry.name))?.startTime ?? null,
  }));
  try {
    // The page has loaded and two dozen frames pass here, and none of them painted content.
    await frames(page, 24);
    assert.deepEqual(await seen(), { paint: null, request: null });
    await page.evaluate(() => { document.documentElement.style.visibility = ""; });
    await ready(page);
    const after = await seen();
    assert.ok(afterPaint(after), JSON.stringify(after));
  } finally { await context.close(); }
});

dewTest("Dew loads after a wait when the page never reports a paint", async () => {
  const { page, context } = await open("/", {}, holdPaint);
  const seen = () => page.evaluate(() => ({
    paint: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
    request: performance.getEntriesByType("resource").find((entry) => /\/mascot\.[\w-]+\.js$/.test(entry.name))?.startTime ?? null,
  }));
  try {
    await frames(page, 24);
    assert.deepEqual(await seen(), { paint: null, request: null });
    // src/lib/after-paint.ts waits three seconds for a paint, then stops waiting.
    await page.waitForFunction(() => performance.getEntriesByType("resource").some((entry) => /\/mascot\.[\w-]+\.js$/.test(entry.name)), null, { timeout: 6000 });
    const after = await seen();
    assert.equal(after.paint, null, "the page painted, so this run did not test the wait");
    assert.ok(after.request !== null && after.request >= 2900, JSON.stringify(after));
  } finally { await context.close(); }
});

dewTest("a browser that reports no paints gets Dew after two frames", async () => {
  const { page, context, errors } = await open("/", {}, (page) => page.addInitScript(() => {
    Object.defineProperty(PerformanceObserver, "supportedEntryTypes", { get: () => ["resource"] });
  }));
  try {
    assert.equal(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes("paint")), false, "this run did not take paints away");
    await ready(page);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

dewTest("the menu's switch turns Dew off, stops its input, and holds on the next page and the next visit", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" }, watchDew);
  const dewSwitch = page.getByRole("switch", { name: "Dew" });
  // The menu is closed for some of these reads, so the switch is found by its id. WebKit and Firefox
  // took a closed menu out of the accessibility tree at once on 2026-12-14, and Chromium only after it faded.
  const switchState = () => page.locator("#dew-toggle").getAttribute("aria-checked");
  const flip = async () => {
    await openMenu(page);
    await dewSwitch.click();
    await page.keyboard.press("Escape");
  };
  try {
    await ready(page);
    const { x, y } = await dewCenter(page);
    await flip();
    assert.equal(await switchState(), "false");
    assert.ok(!(await page.locator("#dew canvas").isVisible()), "Dew still shows after it was turned off");
    // A click where Dew was must reach the page untouched, and typing must not reach Dew. Dew paints
    // nothing while it is off, so the proof is what the page sees and what Dew shows once it is back.
    await page.evaluate(() => addEventListener("pointerdown", (event) => { window.dewTookIt = event.defaultPrevented; }));
    await page.mouse.click(x, y);
    assert.equal(await page.evaluate(() => window.dewTookIt), false, "Dew took a click while it was off");
    await page.keyboard.type("party");
    const off = await drawCount(page);
    await flip();
    assert.equal(await switchState(), "true");
    await page.waitForFunction(() => document.querySelector("#dew canvas")?.checkVisibility());
    // The first draw after Dew is back writes the party state that the typing would have changed.
    const back = await dewFrame(page, off, {}, "Dew did not draw after it was turned back on");
    assert.equal(back.party, "false", "Dew heard typing while it was off");
    await flip();
    // The next page and the next visit keep the choice, and a visit that starts off never fetches Dew.
    await page.locator(".colophon").getByRole("link", { name: "Notes" }).click();
    await page.waitForURL(/\/notes\/$/);
    await openMenu(page);
    assert.equal(await dewSwitch.getAttribute("aria-checked"), "false", "the switch forgot its state on the next page");
    const again = await context.newPage();
    await again.goto(BASE + "/", { waitUntil: "load" });
    await pastPaint(again);
    assert.deepEqual(await mascotFetches(again), [], "Dew's code was fetched for a visitor who turned Dew off");
    // Turning Dew back on brings it back, and only then is Dew's code fetched.
    await openMenu(again);
    const turnedOn = await again.evaluate(() => performance.now());
    await again.getByRole("switch", { name: "Dew" }).click();
    await again.keyboard.press("Escape");
    await ready(again);
    assert.ok(await again.locator("#dew canvas").isVisible(), "Dew did not come back");
    const fetched = await mascotFetches(again);
    assert.ok(fetched.length > 0 && fetched.every((at) => at > turnedOn), `Dew's code was fetched before the visitor turned Dew on: ${JSON.stringify({ turnedOn, fetched })}`);
  } finally { await context.close(); }
});

dewTest("Dew answers a boop and shows love on the fifth boop", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" });
  try {
    await ready(page);
    const { x, y } = await dewCenter(page);
    await page.mouse.click(x + 8, y - 7);
    await page.getByText("boop received.", { exact: true }).waitFor({ timeout: patience });
    for (const offset of [-19, 19, -19, 19]) await page.mouse.click(x + offset, y);
    await page.waitForFunction(() => document.querySelector("#dew")?.getAttribute("data-mood") === "love", null, { timeout: patience });
  } finally { await context.close(); }
});

dewTest("Dew frosts and melts on double-click", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" }, watchDew);
  try {
    await ready(page);
    const { x, y } = await dewCenter(page);
    // The draw that frosts Dew is the one that shows what Dew says about it.
    let since = await drawCount(page);
    await page.mouse.dblclick(x, y);
    const frosted = await dewFrame(page, since, { frost: "1.000" }, "Dew did not frost");
    assert.ok(frosted.shown, "Dew's caption was hidden when it frosted");
    assert.match(frosted.line ?? "", /frosted mode|brr\. frosty\.|going matte/);
    since = await drawCount(page);
    await page.mouse.dblclick(x, y);
    const melted = await dewFrame(page, since, { frost: "0.000" }, "Dew did not melt");
    assert.ok(melted.shown, "Dew's caption was hidden when it melted");
    assert.match(melted.line ?? "", /liquid again|ahh, clear|melty/);
  } finally { await context.close(); }
});

dewTest("Dew splashes after a hard throw and returns home", async () => {
  const { page, context } = await open("/");
  try {
    await ready(page);
    const home = await dewCenter(page);
    // Dew follows only the pointer that grabbed it. The mouse's pointer id is 1 in Chromium and WebKit
    // and 0 in Firefox (run 2026-12-14), so the throw below reuses the id the real press had.
    await page.evaluate(() => addEventListener("pointerdown", (event) => { window.grabbedBy = event.pointerId; }, { once: true }));
    await page.mouse.move(home.x - 12, home.y);
    await page.mouse.down();
    await page.mouse.move(home.x - 330, home.y - 400);
    await page.mouse.move(home.x - 362, home.y - 445);
    await dewState(page, "drag");
    await page.evaluate(({ x, y }) => {
      const pointerId = window.grabbedBy;
      for (const d of [70, 95, 125]) {
        dispatchEvent(new PointerEvent("pointermove", {
          clientX: x - 362 - d, clientY: y - 445 - d, pointerId, pointerType: "mouse",
        }));
      }
      dispatchEvent(new PointerEvent("pointerup", {
        clientX: x - 487, clientY: y - 570, pointerId, pointerType: "mouse",
      }));
    }, home);
    await dewState(page, "gather");
    await dewState(page, "idle");
    assert.deepEqual(await dewCenter(page), home);
  } finally { await context.close(); }
});

dewTest("Dew stays in place and still answers with reduced motion", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" }, watchDew);
  try {
    await ready(page);
    const home = await dewCenter(page);
    await page.mouse.move(home.x, home.y);
    await page.mouse.down();
    const since = await drawCount(page);
    await page.mouse.move(home.x - 220, home.y - 260, { steps: 5 });
    await dewSays(page, since, /wheee|where are we going|up up up|gently, i slosh/, "Dew showed no line for a drag");
    assert.deepEqual(await dewCenter(page), home);
    await page.mouse.up();
    await page.keyboard.type("summon");
    await page.waitForFunction(() => /you rang|reporting for duty|incoming/.test(document.querySelector("[data-dew-caption]")?.textContent ?? ""), null, { timeout: patience });
    assert.deepEqual(await dewCenter(page), home);
  } finally { await context.close(); }
});

dewTest("Dew ignores typing in fields and with a modifier key held", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" });
  const caption = page.locator("[data-dew-caption]");
  try {
    await ready(page);
    await page.locator("main").evaluate((main) => { main.append(document.createElement("input")); });
    // The greeting lasts 3.2 seconds, and a slow machine can take longer than that to get here. So the
    // caption is the greeting or nothing, and never a reply.
    const unanswered = ["hi, i'm dew. boop me", ""];
    await page.locator("input").last().focus();
    await page.keyboard.type("hello");
    assert.equal(await page.locator("input").last().inputValue(), "hello");
    assert.ok(unanswered.includes((await caption.textContent()) ?? "?"), "Dew answered typing in a field");
    await page.locator("input").last().blur();
    await page.keyboard.down("Shift");
    await page.keyboard.press("y");
    await page.keyboard.press("o");
    await page.keyboard.up("Shift");
    assert.ok(unanswered.includes((await caption.textContent()) ?? "?"), "Dew answered keys typed with Shift held");
    await page.keyboard.type("hello");
    await page.waitForFunction(() => /^(hi|hello hello|oh hi there|hey i'm dew)$/.test(document.querySelector("[data-dew-caption]")?.textContent ?? ""), null, { timeout: patience });
    await page.keyboard.type("dew");
    await page.getByText("that's me", { exact: true }).waitFor({ timeout: patience });
    await page.keyboard.type("party");
    await page.getByText("PARTY MODE", { exact: true }).waitFor({ timeout: patience });
    for (const key of ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]) {
      await page.keyboard.press(key);
    }
    await page.getByText("ok, back to work.", { exact: true }).waitFor({ timeout: patience });
  } finally { await context.close(); }
});

dewTest("Dew sleeps after 25 seconds and wakes on touch", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce", hasTouch: true }, async (page) => {
    await page.clock.install();
    await watchDew(page);
  });
  try {
    await ready(page);
    let since = await drawCount(page);
    await page.clock.fastForward(25_500);
    const asleep = await dewFrame(page, since, { state: "sleep" }, "Dew did not fall asleep");
    assert.deepEqual([asleep.line, asleep.shown, asleep.frost], ["zz… frosting over for a nap", true, "1.000"]);
    const { x, y } = await dewCenter(page);
    since = await drawCount(page);
    await page.touchscreen.tap(x, y);
    const awake = await dewFrame(page, since, { state: "idle" }, "Dew did not wake on a touch");
    assert.ok(awake.shown, "Dew's caption was hidden when it woke");
    assert.match(awake.line ?? "", /i'm up|was condensing|huh\? oh hi/);
  } finally { await context.close(); }
});

dewTest("Dew keeps its canvas through navigation and pauses its renderer", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" }, (page) => page.addInitScript(() => {
    window.dewDraws = 0;
    WebGL2RenderingContext.prototype.drawElements = new Proxy(WebGL2RenderingContext.prototype.drawElements, {
      apply(draw, gl, args) {
        if (/** @type {HTMLCanvasElement} */ (/** @type {WebGL2RenderingContext} */ (gl).canvas).closest("#dew")) window.dewDraws++;
        return Reflect.apply(draw, gl, args);
      },
    });
  }));
  try {
    await ready(page);
    const draws = () => page.evaluate(() => window.dewDraws);
    assert.ok(await draws() > 0);
    // With reduced motion, Dew's only frame after it reads as ready is the one that clears the greeting,
    // 3.2 seconds after it starts. On a slow machine that frame lands just after ready, so wait for it first.
    await page.waitForFunction(() => document.querySelector("[data-dew-caption]")?.textContent === "", null, { timeout: patience });
    const initial = await draws();
    await frames(page, 13);
    assert.equal(await draws(), initial, "Dew kept rendering at rest");
    const canvas = await page.locator("#dew canvas").elementHandle();
    await page.locator(".places").getByRole("link", { name: "Notes" }).click();
    await page.waitForURL("**/notes/");
    assert.ok(await page.locator("#dew canvas").evaluate((current, original) => current === original, canvas), "navigation replaced Dew's canvas");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.keyboard.type("party");
    await page.waitForFunction(() => document.querySelector("#dew")?.getAttribute("data-party") === "true");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const hidden = await draws();
    await nothingHappensFor(page, 220);
    assert.equal(await draws(), hidden, "Dew kept rendering in a hidden tab");
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction((hidden) => window.dewDraws > hidden, hidden);
  } finally { await context.close(); }
});

dewTest("Dew says a page caption once when its section comes into view", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" }, (page) => page.route(new URL("/", BASE).href, async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace("</main>",
      '<section id="caption-fixture" data-dew-says="The kettle is ready." style="margin-top:160vh"><h2>Caption fixture</h2></section></main>');
    await route.fulfill({ response, body: html });
  }));
  try {
    await ready(page);
    assert.equal(await page.getByText("The kettle is ready.", { exact: true }).count(), 0);
    await page.locator("#caption-fixture").scrollIntoViewIfNeeded();
    const line = page.getByText("The kettle is ready.", { exact: true });
    await line.waitFor({ timeout: patience });
    await line.waitFor({ state: "hidden", timeout: patience });
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator("#caption-fixture").scrollIntoViewIfNeeded();
    await nothingHappensFor(page, 620);
    assert.equal(await line.count(), 0, "Dew repeated the section caption");
  } finally { await context.close(); }
});

// The phone and desk widths, in both themes, that Dew's touch tests run at.
const touchScreens = [390, 1280].flatMap((width) => /** @type {const} */ (["light", "dark"]).map((colorScheme) => ({ width, colorScheme })));
const openTouch = (/** @type {typeof touchScreens[number]} */ { width, colorScheme }) => open("/", {
  viewport: { width, height: width === 390 ? 844 : 900 }, hasTouch: true, reducedMotion: "reduce", colorScheme,
}, watchDew);

dewTest("Dew lets controls over its body take a tap", async () => {
  for (const screen of touchScreens) {
    const { page, context } = await openTouch(screen);
    try {
      await ready(page);
      const { x, y } = await dewCenter(page);
      await page.evaluate(({ x, y }) => {
        for (const [tag, label, dx] of /** @type {const} */ ([["button", "Test button", 0], ["a", "Test link", -78]])) {
          const control = document.createElement(tag);
          if (control instanceof HTMLAnchorElement) control.href = "#main";
          control.textContent = label;
          control.style.cssText = `position:fixed;left:${x + dx - 42}px;top:${y - 15}px;margin:0;z-index:2`;
          control.addEventListener("click", () => { control.dataset.clicked = "yes"; });
          document.body.append(control);
        }
      }, { x, y });
      for (const [role, label] of /** @type {const} */ ([["button", "Test button"], ["link", "Test link"]])) {
        const control = page.getByRole(role, { name: label });
        await control.tap({ timeout: patience });
        assert.equal(await control.getAttribute("data-clicked"), "yes", `${screen.width} ${screen.colorScheme}: ${label} took no tap`);
      }
    } finally { await context.close(); }
  }
});

// Takes focus from whatever holds it.
const blurFocus = (/** @type {Page} */ page) => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());

// Playwright 1.64.1's Touchscreen has only tap(), so a touch drag goes through Chrome's DevTools protocol.
// In WebKit and Firefox, context.newCDPSession throws "CDP session is only available in Chromium" (run 2026-12-14).
dewTest("Dew cancels only touches that start on its body", async () => {
  for (const screen of touchScreens) {
    const { page, context } = await openTouch(screen);
    try {
      await ready(page);
      const { x, y } = await dewCenter(page);
      const cdp = await context.newCDPSession(page);
      const swipe = async (/** @type {number} */ x, /** @type {number} */ y) => {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        for (let step = 1; step <= 8; step++) {
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 24 * step }] });
        }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      const since = await drawCount(page);
      await swipe(x, y);
      await dewSays(page, since, /wheee|where are we going|up up up|gently, i slosh/, `${screen.width} ${screen.colorScheme}: Dew showed no line for a drag`);
      assert.equal(await page.evaluate(() => scrollY), 0, `${screen.width} ${screen.colorScheme} scrolled during a Dew drag`);
      if (!isPlace) {
        await swipe(12, y);
        await page.waitForFunction(() => scrollY > 20, null, { timeout: patience });
      }
    } finally { await context.close(); }
  }
}, chromiumOnly("Playwright drags a touch only through Chrome's DevTools protocol"));

dewTest("Dew hears nothing typed into a field inside a component, and drops a word when focus moves", async () => {
  const { page, context } = await open("/", { reducedMotion: "reduce" }, watchDew);
  try {
    await ready(page);
    // A password field in a shadow root: the page sees the component, not the field.
    await page.locator("main").evaluate((main) => {
      const host = document.createElement("div");
      host.id = "component";
      host.attachShadow({ mode: "open" }).innerHTML = '<input type="password" aria-label="Password">';
      main.append(host);
      const button = document.createElement("button");
      button.id = "elsewhere";
      button.textContent = "Elsewhere";
      main.append(button);
    });
    await page.locator("#component input").focus();
    await page.keyboard.type("party");
    assert.equal(await page.locator("#component input").inputValue(), "party");
    assert.equal((await nextDraw(page)).party, "false", "Dew heard a password");
    // A word begun on the page is dropped when focus moves, so it cannot finish later.
    await blurFocus(page);
    await page.keyboard.type("par");
    await page.locator("#elsewhere").focus();
    await blurFocus(page);
    await page.keyboard.type("ty");
    assert.equal((await nextDraw(page)).party, "false", "Dew joined two halves of a word across a focus change");
    await page.locator("#elsewhere").focus();
    await blurFocus(page);
    await page.keyboard.type("party");
    await page.getByText("PARTY MODE", { exact: true }).waitFor({ timeout: patience });
  } finally { await context.close(); }
});

dewTest("Dew stays off in a browser that cannot show the menu", async () => {
  const { page, context } = await open("/", {}, (page) => page.addInitScript(() => {
    CSS.supports = new Proxy(CSS.supports, {
      apply: (supports, _, query) => (query[0] === "selector(:popover-open)" ? false : Reflect.apply(supports, CSS, query)),
    });
  }));
  try {
    await pastPaint(page);
    assert.deepEqual(await mascotFetches(page), [], "Dew's code was fetched with no way to turn Dew off");
    assert.equal(await page.locator("#dew").isVisible(), false);
  } finally { await context.close(); }
});

dewTest("a switch is left out when its module cannot draw, on this page and the next", async () => {
  const { page, context, errors } = await open("/", {}, (page) => page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply: (getContext, canvas, args) => (/webgl/.test(args[0]) ? null : Reflect.apply(getContext, canvas, args)),
    });
  }));
  try {
    await page.waitForFunction(() => document.querySelector("#dew")?.getAttribute("data-unavailable") === "true", null, { timeout: patience });
    for (const path of ["/", "/notes/"]) {
      if (path !== "/") {
        await page.locator(isPlace ? ".place-ways" : ".colophon").getByRole("link", { name: "Notes" }).click();
        await page.waitForURL(/\/notes\/$/);
      }
      await openMenu(page);
      assert.equal(await page.getByRole("switch").count(), 0, `a switch that does nothing is offered on ${path}`);
      assert.equal(await page.locator(".menu-settings").isVisible(), false, `an empty settings group shows on ${path}`);
      assert.deepEqual(await page.locator("#site-menu nav a").allTextContents(), ["Home", "Notes", "Support", "Privacy", "RSS"]);
      await page.keyboard.press("Escape");
    }
    assert.equal(await page.locator("#dew canvas").isVisible(), false);
    assert.deepEqual(errors.filter((line) => !/WebGL/i.test(line)), []);
  } finally { await context.close(); }
});

dewTest("the word for a switch that is on is in the text color, in light and in dark", async () => {
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    const { page, context } = await open("/", { colorScheme, reducedMotion: "reduce" });
    try {
      await ready(page);
      await openMenu(page);
      const colors = await page.getByRole("switch", { name: "Dew" }).evaluate((toggle) => ({
        word: getComputedStyle(toggle, "::after").color,
        text: getComputedStyle(toggle).color,
        on: toggle.getAttribute("aria-checked"),
      }));
      assert.equal(colors.on, "true");
      assert.equal(colors.word, colors.text, `${colorScheme}: the word "on" is not in the text color`);
    } finally { await context.close(); }
  }
});

dewTest("Dew rests clear of the footer's links at the end of a page, at every width", async () => {
  for (const viewport of [320, 390, 520, 700, 767, 768, 900, 1024, 1180, 1280, 1440, 1920].map((width) => ({ width, height: width < 768 ? 768 : 900 }))) {
    const { page, context } = await open("/support/", { viewport, reducedMotion: "reduce" }, watchDew);
    try {
      await ready(page);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      // Where Dew rests is read from a draw made after the page reached its end.
      const { x, y, radius } = await nextDraw(page);
      const dew = { x, y, radius };
      assert.ok(dew.radius > 0, `Dew has no size at ${viewport.width}`);
      for (const link of await page.locator(".colophon a").all()) {
        const box = await link.boundingBox();
        assert.ok(box, `a footer link has no box at ${viewport.width}`);
        const apart = box.x + box.width <= dew.x - dew.radius || box.x >= dew.x + dew.radius || box.y + box.height <= dew.y - dew.radius || box.y >= dew.y + dew.radius;
        assert.ok(apart, `Dew rests on "${await link.textContent()}" at ${viewport.width}: ${JSON.stringify({ dew, box })}`);
      }
    } finally { await context.close(); }
  }
});

dewTest("Dew leaves the page accessible in both themes", async () => {
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    const { page, context } = await open("/", { colorScheme, reducedMotion: "reduce" });
    try {
      await ready(page);
      const root = page.locator("#dew");
      assert.equal(await root.getAttribute("aria-hidden"), "true");
      assert.equal(await root.locator("a,button,input,[tabindex],[contenteditable]").count(), 0);
      const { violations } = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(violations.map(({ id }) => id), [], colorScheme);
    } finally { await context.close(); }
  }
});

dewTest("the mascot-enabled page navigates and reads with JavaScript off", async () => {
  const { page, context } = await open("/", { javaScriptEnabled: false });
  try {
    assert.equal(await page.locator("h1").textContent(), facts.product.name);
    assert.equal(await page.locator("#dew").isVisible(), false, "Dew changed the static layout");
    await page.locator(isPlace ? ".place-ways" : ".places").getByRole("link", { name: "Notes" }).click();
    await page.waitForURL("**/notes/");
    assert.equal(await page.locator("h1").textContent(), "Notes");
  } finally { await context.close(); }
});
