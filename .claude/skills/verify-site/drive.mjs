#!/usr/bin/env node
// Drive one page of the served site the way a visitor does, and save the proof.
//
//   node .claude/skills/verify-site/drive.mjs <path> --out <dir> [options] [--step <step>]...
//
// Options:
//   --name <label>        file prefix for the artifacts (default: the path)
//   --width <px> --height <px>   viewport (default 1440 x 900)
//   --no-js               JavaScript off
//   --reduced-motion      prefers-reduced-motion: reduce
//   --dark                prefers-color-scheme: dark
// Steps run in order, after the page loads:
//   wait:<js expression>        wait until the expression is truthy (15 s)
//   click:<role>:<name>         click the first element of that ARIA role whose name contains <name>
//   focus:<role>:<name>         focus it the same way
//   press:<key>                 press a key on the focused element, e.g. press:ArrowRight
//   shot:<label>                take an extra screenshot mid-journey
//
// Writes <name>.png, <name>.aria.txt and <name>.json into --out. The JSON holds the URL,
// HTTP status, body data-view at load and after the steps, page title, console and page errors, and each step's result.
// Exits 1 when navigation or a step fails. Errors on the page are reported, not judged.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const args = process.argv.slice(2);
const path = args.shift();
if (!path || path.startsWith("--")) {
  console.error(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 20).join("\n").replace(/^\/\/ ?/gm, ""));
  process.exit(2);
}
const opt = { steps: [] };
while (args.length) {
  const a = args.shift();
  if (a === "--step") opt.steps.push(args.shift());
  else if (["--no-js", "--reduced-motion", "--dark"].includes(a)) opt[a.slice(2)] = true;
  else opt[a.slice(2)] = args.shift();
}
if (!opt.out) { console.error("--out <dir> is required (control.sh evidence prints one)"); process.exit(2); }

const port = process.env.VERIFY_PORT ?? "4399";
const base = process.env.VERIFY_URL ?? `http://127.0.0.1:${port}`;
const name = opt.name ?? (path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home");
mkdirSync(opt.out, { recursive: true });

// Local runs use installed Chrome, as the repo's tests do; CI or VERIFY_BROWSER=bundled uses Playwright's.
const bundled = process.env.CI || process.env.VERIFY_BROWSER === "bundled";
const browser = await chromium.launch(bundled ? {} : { channel: "chrome" });
const context = await browser.newContext({
  viewport: { width: Number(opt.width ?? 1440), height: Number(opt.height ?? 900) },
  javaScriptEnabled: !opt["no-js"],
  reducedMotion: opt["reduced-motion"] ? "reduce" : "no-preference",
  colorScheme: opt.dark ? "dark" : "light",
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

const result = { url: base + path, options: { ...opt, out: undefined }, steps: [] };
let failed = false;
try {
  const response = await page.goto(base + path, { waitUntil: "load" });
  result.status = response?.status();
  result.view = await page.evaluate(() => document.body?.dataset.view ?? null);
  result.title = await page.title();
  for (const step of opt.steps) {
    const [kind, ...rest] = step.split(":");
    // The first element with this role whose accessible name contains the text, as a visitor scans.
    const target = () => page.getByRole(rest[0], { name: rest.slice(1).join(":") }).first();
    try {
      if (kind === "wait") await page.waitForFunction(rest.join(":"), null, { timeout: 15_000 });
      else if (kind === "click") await target().click();
      else if (kind === "focus") { await target().scrollIntoViewIfNeeded(); await target().focus(); }
      else if (kind === "press") await page.keyboard.press(rest.join(":"));
      else if (kind === "shot") await page.screenshot({ path: join(opt.out, `${name}.${rest.join("-")}.png`) });
      else throw new Error(`unknown step kind "${kind}"`);
      result.steps.push({ step, ok: true });
    } catch (e) {
      result.steps.push({ step, ok: false, error: e.message.split("\n")[0] });
      failed = true;
      break;
    }
  }
  result.finalView = await page.evaluate(() => document.body?.dataset.view ?? null);
  await page.screenshot({ path: join(opt.out, `${name}.png`), fullPage: true });
  writeFileSync(join(opt.out, `${name}.aria.txt`), await page.locator("body").ariaSnapshot());
} catch (e) {
  result.navigationError = e.message.split("\n")[0];
  failed = true;
}
result.errors = errors;
try { result.commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch {}
writeFileSync(join(opt.out, `${name}.json`), JSON.stringify(result, null, 2) + "\n");
await browser.close();
console.log(JSON.stringify({ name, status: result.status, view: result.view, finalView: result.finalView, errors: errors.length, failed, out: opt.out }));
process.exit(failed ? 1 : 0);
