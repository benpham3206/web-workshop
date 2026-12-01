// Budgets every site made from web-workshop must meet. `node scripts/budgets.mjs` checks the
// built files in dist/; tests/site.test.mjs checks the runtime ones in a browser.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

// Defaults for a small product site: each is the smallest round number at or above 1.25x
// what the first site made from web-workshop measured (four screenshots and a hero demo).
// A new site keeps these or lowers them; it never raises one to pass.
// The example site measures 3.2 KB first-load JS, 101.8 KB island JS, no images and
// 40 KB first-visit weight (2026-12-01).
export const budgets = {
  /** JavaScript a page needs before anything loads, gzipped. 8.6 KB with the world on. */
  firstLoadJsKb: 15,
  /** JavaScript the islands load after the page paints (React, the hero demo, the tabs), gzipped. */
  islandJsKb: 130,
  /** The default-src images index.html references, uncompressed. */
  homeImagesKb: 550,
  /** HTML + first-load JS + CSS + home images of a first visit, uncompressed. */
  pageWeightKb: 600,
  /** World-on budgets, applied only when the world ships. */
  worldJsKb: 160,
  frameP95Ms: 18,
  droppedFramesFirstNavigation: 3,
  // Measured 2026-10-22 on an M1 in headless Chrome: warm navigations drop 0 to 2 frames.
  droppedFramesPerNavigation: 2,
};

const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const gz = (f) => gzipSync(readFileSync(f)).length / 1024;
const kb = (f) => statSync(f).size / 1024;

// /_astro/x.js inside HTML may be prefixed by BASE; resolve against dist either way.
const resolve = (dist, u) => {
  const rel = u.replace(/^\/+/, "");
  const stripped = rel.includes("/_astro/") ? rel.slice(rel.indexOf("/_astro/") + 1) : rel;
  for (const c of [join(dist, stripped), join(dist, rel)]) if (filesSafe(c)) return c;
  return null;
};
const filesSafe = (f) => { try { return statSync(f).isFile(); } catch { return false; } };

function check(dist = "dist") {
  const all = files(dist);
  const js = all.filter((f) => f.endsWith(".js"));
  const html = readFileSync(join(dist, "index.html"), "utf8");
  let ok = true;

  const worldOn = /world:\s*true/.test(readFileSync("src/site.ts", "utf8"));
  const worldChunks = js.filter((f) => /\/world\.[\w-]+\.js$/.test(f));
  if (worldOn) {
    if (worldChunks.length === 0) {
      console.log("FAIL world is on but no world chunk shipped");
      ok = false;
    } else {
      const worldKb = worldChunks.reduce((s, f) => s + gz(f), 0);
      const pass = worldKb <= budgets.worldJsKb;
      ok &&= pass;
      console.log(`${pass ? "ok  " : "FAIL"} ${"world JS (gz)".padEnd(20)} ${worldKb.toFixed(1).padStart(7)} KB  (budget ${budgets.worldJsKb} KB)`);
    }
  } else {
    // With the world off, nothing from the world may ship.
    const leaked = js.filter((f) => /world|three/.test(f) || /world|three/.test(readFileSync(f, "utf8").slice(0, 200)));
    const leakedAll = [...new Set([...worldChunks, ...leaked])];
    if (leakedAll.length > 0) {
      console.log(`FAIL world code in dist with world off: ${leakedAll.map((f) => f.replace(dist + "/", "")).join(", ")}`);
      ok = false;
    }
  }

  const worldSet = new Set(worldChunks.map((f) => f.replace(/^\.\//, "")));
  const scriptRefs = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => resolve(dist, m[1])).filter(Boolean)
    .filter((f) => !worldSet.has(f));
  const firstLoad = scriptRefs.reduce((s, f) => s + gz(f), 0) + html.length / 1024 / 4;
  const imageRefs = [...new Set([...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => resolve(dist, m[1])).filter(Boolean))];
  const images = imageRefs.reduce((s, f) => s + kb(f), 0);
  const cssRefs = [...html.matchAll(/href="([^"]+\.css)"/g)].map((m) => resolve(dist, m[1])).filter(Boolean);
  const weight = html.length / 1024 + firstLoad + images + cssRefs.reduce((s, f) => s + kb(f), 0);

  // Islands: each astro-island names its component and renderer; follow their static imports.
  const islandSet = new Set();
  const follow = (f) => {
    if (!f || islandSet.has(f)) return;
    islandSet.add(f);
    for (const m of readFileSync(f, "utf8").matchAll(/(?:from|import)\s*"(\.\/[^"]+\.js)"/g)) follow(join(dist, "_astro", m[1].slice(2)));
  };
  for (const m of html.matchAll(/(?:component-url|renderer-url)="([^"]+\.js)"/g)) follow(resolve(dist, m[1]));
  const islands = [...islandSet].reduce((s, f) => s + gz(f), 0);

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
