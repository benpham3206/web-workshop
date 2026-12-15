// Photograph a running site at the three widths people see it: a Mac window, an iPad, an iPhone.
// usage: node tooling/shots.mjs <folder> [url] [name] [path]
// Writes <name>-<device>-<light|dark>.png for each. `make verify` does not run this; it is for looking.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { settled } from "./lib/settled.mjs";

const DEVICES = {
  mac: { width: 1440, height: 900 },
  ipad: { width: 820, height: 1180 },
  iphone: { width: 390, height: 844 },
};
const [folder, url = "http://localhost:4321", name = "site", path = "/"] = process.argv.slice(2);
if (!folder) {
  console.error("usage: node tooling/shots.mjs <folder> [url] [name] [path]");
  process.exit(2);
}
mkdirSync(folder, { recursive: true });

// The installed Chrome when there is one; the bundled browser otherwise (CI).
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
for (const [device, viewport] of Object.entries(DEVICES)) {
  for (const scheme of /** @type {const} */ (["light", "dark"])) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme: scheme, reducedMotion: "reduce" });
    await page.goto(new URL(path, url).href, { waitUntil: "networkidle" });
    await settled(page);
    const file = join(folder, `${name}-${device}-${scheme}.png`);
    await page.screenshot({ path: file });
    await page.close();
    console.log(file);
  }
}
await browser.close();
