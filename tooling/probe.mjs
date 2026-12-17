// Look for what leaves the screen. Opens every place of a running site at four widths, at twice
// the text size, and without JavaScript, and reports each element that runs past the viewport's
// edge or is cut by its own box. It finds layout breaks, not ugly ones: look at the shots too.
// usage: node tooling/probe.mjs [url] [shots folder]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { settled } from "./lib/settled.mjs";

const [url = "http://localhost:4321", shots] = process.argv.slice(2);
const PLACES = ["/", "/privacy/", "/notes/"];
const WIDTHS = [320, 390, 820, 1440];
/** @type {{ name: string, options: import("playwright").BrowserContextOptions, textScale?: number }[]} */
const CASES = [
  { name: "plain", options: {} },
  { name: "text x2", options: {}, textScale: 2 },
  { name: "no JavaScript", options: { javaScriptEnabled: false } },
  { name: "forced colors", options: { forcedColors: "active" } },
];
if (shots) mkdirSync(shots, { recursive: true });

/** Runs in the page: every visible element that passes the viewport's edge or clips its own text. */
function findBreaks() {
  const wide = document.documentElement.clientWidth;
  const found = [];
  for (const element of document.querySelectorAll("body *")) {
    if (element.closest(".ss-stage, #world, .visually-hidden, .skip")) continue; // a drawn stage crops on purpose
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    const name = `${element.tagName.toLowerCase()}${element.className && typeof element.className === "string" ? "." + element.className.split(" ")[0] : ""}`;
    if (box.right > wide + 1 || box.left < -1) found.push(`${name} runs ${Math.round(Math.max(box.right - wide, -box.left))}px past the edge`);
    // An ellipsis is a choice, and the full text is in the element's title or its link's label.
    else if (element.children.length === 0 && element.scrollWidth > element.clientWidth + 1
      && getComputedStyle(element).overflow !== "visible" && getComputedStyle(element).textOverflow !== "ellipsis") {
      found.push(`${name} cuts its text`);
    }
  }
  if (document.documentElement.scrollWidth > wide) found.push(`the page scrolls sideways by ${document.documentElement.scrollWidth - wide}px`);
  return [...new Set(found)].slice(0, 6);
}

const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
let breaks = 0;
for (const { name, options, textScale } of CASES) {
  for (const width of WIDTHS) {
    for (const place of PLACES) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce", ...options });
      await page.goto(new URL(place, url).href, { waitUntil: "load" });
      if (textScale) await page.addStyleTag({ content: `html { font-size: ${textScale * 100}%; }` });
      await settled(page);
      const found = await page.evaluate(findBreaks);
      for (const line of found) console.log(`${name}, ${width}px, ${place}: ${line}`);
      breaks += found.length;
      if (shots && place === "/" && (width === 320 || found.length)) {
        await page.screenshot({ path: join(shots, `${name.replaceAll(" ", "-")}-${width}.png`) });
      }
      await page.close();
    }
  }
}
await browser.close();
console.log(breaks ? `${breaks} breaks.` : "Nothing leaves the screen.");
process.exit(breaks ? 1 : 0);
