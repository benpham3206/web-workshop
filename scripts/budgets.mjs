// Budgets every site made from web-workshop must meet. `node scripts/budgets.mjs` checks the
// built files in dist/; tests/site.test.mjs checks the runtime ones in a browser.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { unreadableAs } from "./unreadable.mjs";

// Defaults for a small product site: each is the smallest round number at or above 1.25x
// what the first site made from web-workshop measured (four screenshots and a hero demo).
// A new site keeps these or lowers them; it never raises one to pass.
// `make budgets` prints what this site measures today, so no measurement is written here to go stale.
// First-load JS is the gzipped scripts the home page names, plus a quarter of the page's own bytes
// to stand for its inline scripts. The hero demo's still frame is most of the home page (19.6 KB
// of 26.4 KB on 2026-12-13), so first-load JS follows the size of the still more than the size of any script.
export const budgets = {
  /** JavaScript a page needs before anything loads, gzipped. */
  firstLoadJsKb: 15,
  /** JavaScript the islands load after the page paints (React, the hero demo, the tabs), gzipped. */
  islandJsKb: 130,
  /** The default-src images index.html references, uncompressed. */
  homeImagesKb: 550,
  /** HTML + first-load JS + CSS + home images of a first visit, uncompressed. */
  pageWeightKb: 600,
  /** World-on budgets, applied only when the world ships. */
  worldJsKb: 160,
  // Dew and its dependencies measured 141.1 KB alone and 142.7 KB with the world on 2026-12-13.
  mascotJsKb: 155,
  frameP95Ms: 18,
  droppedFramesFirstNavigation: 3,
  // Measured 2026-10-22 on an M1 in headless Chrome: warm navigations drop 0 to 2 frames.
  droppedFramesPerNavigation: 2,
};

/** @type {(dir: string) => string[]} */
const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const gz = (/** @type {string} */ f) => gzipSync(readFileSync(f)).length / 1024;
const kb = (/** @type {string} */ f) => statSync(f).size / 1024;

// /_astro/x.js inside HTML may be prefixed by BASE; resolve against dist either way.
const resolve = (/** @type {string} */ dist, /** @type {string} */ u) => {
  const rel = u.replace(/^\/+/, "");
  const stripped = rel.includes("/_astro/") ? rel.slice(rel.indexOf("/_astro/") + 1) : rel;
  for (const c of [join(dist, stripped), join(dist, rel)]) if (isFile(c)) return c;
  return null;
};
const isFile = (/** @type {string} */ f) => unreadableAs(false, () => statSync(f).isFile());

const chunk = (/** @type {string} */ name, /** @type {string} */ f) => new RegExp(`^${name}\\.[\\w-]+\\.js$`).test(basename(f));
const staticJs = /(?:from|import)\s*["'](\.\/[^"']+\.js)["']/g;

/** @param {(string | null)[]} entries */
function dependencies(entries) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string | null} f */
  function follow(f) {
    if (!f || seen.has(f)) return;
    seen.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(staticJs)) follow(join(dirname(f), m[1]));
  }
  entries.forEach(follow);
  return seen;
}

/**
 * @param {string[]} all every file in dist/
 * @param {string} html the home page
 * @param {string} switches the text of src/site.ts
 */
export function checkOptional(all, html, switches) {
  const js = all.filter((f) => f.endsWith(".js"));
  const worldOn = /world:\s*true/.test(switches);
  const mascotOn = /mascot:\s*true/.test(switches);
  const world = js.filter((f) => chunk("world", f));
  const mascot = js.filter((f) => chunk("mascot", f));
  let ok = true;
  for (const [name, on, entries, limit] of /** @type {const} */ ([
    ["world", worldOn, world, budgets.worldJsKb],
    ["mascot", mascotOn, mascot, budgets.mascotJsKb],
  ])) {
    if (!on) continue;
    if (!entries.length) {
      console.log(`FAIL ${name} is on but no ${name} chunk shipped`);
      ok = false;
      continue;
    }
    const size = [...dependencies(entries)].reduce((sum, f) => sum + gz(f), 0);
    const pass = size <= limit;
    ok &&= pass;
    console.log(`${pass ? "ok  " : "FAIL"} ${(name + " JS (gz)").padEnd(20)} ${size.toFixed(1).padStart(7)} KB  (budget ${limit} KB)`);
  }

  const leaks = [];
  for (const f of all.filter((path) => /\.(js|css|html)$/.test(path))) {
    const source = readFileSync(f, "utf8");
    if (!worldOn && (/^WorldLoader\./.test(basename(f)) || world.includes(f) || /<canvas[^>]+id="world"/.test(source))) leaks.push(f);
    if (!mascotOn && (/^MascotLoader\./.test(basename(f)) || mascot.includes(f) || /data-dew-caption|dewFrostMask|boop received\.|id="dew"|#dew(?=[\s{]|\[)/.test(source))) leaks.push(f);
    if (!worldOn && !mascotOn && (/^three(?:\.(?:module|core))?\.[\w-]+\.js$/.test(basename(f)) || /THREE\.WebGLRenderer[.:]/.test(source))) leaks.push(f);
  }
  if (leaks.length) {
    console.log(`FAIL disabled optional code in dist: ${[...new Set(leaks)].join(", ")}`);
    ok = false;
  }
  const early = [...world, ...mascot].filter((f) => html.includes(`/${basename(f)}"`));
  if (early.length) {
    console.log(`FAIL optional JS loads from HTML: ${early.join(", ")}`);
    ok = false;
  }
  return ok;
}

function check(dist = "dist") {
  const all = files(dist);
  const html = readFileSync(join(dist, "index.html"), "utf8");
  let ok = checkOptional(all, html, readFileSync("src/site.ts", "utf8"));

  const scriptRefs = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => resolve(dist, m[1])).filter((f) => f !== null);
  const firstLoad = scriptRefs.reduce((s, f) => s + gz(f), 0) + html.length / 1024 / 4;
  const imageRefs = [...new Set([...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => resolve(dist, m[1])).filter((f) => f !== null))];
  const images = imageRefs.reduce((s, f) => s + kb(f), 0);
  const cssRefs = [...html.matchAll(/href="([^"]+\.css)"/g)].map((m) => resolve(dist, m[1])).filter((f) => f !== null);
  const weight = html.length / 1024 + firstLoad + images + cssRefs.reduce((s, f) => s + kb(f), 0);

  // Islands: each astro-island names its component and renderer; follow their static imports.
  const islandSet = dependencies([...html.matchAll(/(?:component-url|renderer-url)="([^"]+\.js)"/g)].map((m) => resolve(dist, m[1])));
  const islands = [...islandSet].reduce((s, f) => s + gz(f), 0);

  /** @type {[name: string, value: number, limit: number][]} */
  const rows = [
    ["first-load JS (gz)", firstLoad, budgets.firstLoadJsKb],
    ["island JS (gz)", islands, budgets.islandJsKb],
    ["home images", images, budgets.homeImagesKb],
    ["first-visit weight", weight, budgets.pageWeightKb],
  ];
  for (const [name, value, limit] of rows) {
    const pass = value <= limit;
    ok &&= pass;
    console.log(`${pass ? "ok  " : "FAIL"} ${name.padEnd(20)} ${value.toFixed(1).padStart(7)} KB  (budget ${limit} KB)`);
  }
  return ok;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(check() ? 0 : 1);
