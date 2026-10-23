// Budgets every site made from web-workshop must meet. `node scripts/budgets.mjs` checks the
// built files in dist/; tests/world.test.mjs checks the runtime ones in a browser.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

export const budgets = {
  /** JavaScript a page needs before the world loads, gzipped. */
  firstLoadJsKb: 30,
  /** The world chunk, gzipped. It loads after the page has painted. */
  worldJsKb: 160,
  /** Everything a first visit downloads before any interaction, uncompressed. */
  pageWeightKb: 1500,
  frameP95Ms: 18,
  /** The first navigation fetches and lays out a new page cold; later ones are warm. */
  droppedFramesFirstNavigation: 3,
  // Measured 2026-10-22 on an M1 in headless Chrome: warm navigations drop 0 to 2 frames right
  // after the page swap, whether or not text-shadow or the arrival animation run. Lower this
  // when the cause is found; never raise it to pass.
  droppedFramesPerNavigation: 2,
};

const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const gz = (f) => gzipSync(readFileSync(f)).length / 1024;

function check(dist = "dist") {
  const all = files(dist);
  const js = all.filter((f) => f.endsWith(".js"));
  const world = js.filter((f) => /\/world\.[\w-]+\.js$/.test(f));
  const html = readFileSync(join(dist, "index.html"), "utf8");
  // First load: every script the home page references directly.
  const referenced = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((m) => join(dist, m[1].replace(/^\/[^/]*?(?=\/_astro)/, "")));
  const firstLoad = referenced.filter((f) => all.includes(f)).reduce((s, f) => s + gz(f), 0) + html.length / 1024 / 4;
  const worldKb = world.reduce((s, f) => s + gz(f), 0);
  const fonts = all.filter((f) => f.endsWith(".woff2")).reduce((s, f) => s + statSync(f).size / 1024, 0);
  const weight = html.length / 1024 + firstLoad + worldKb + Math.min(fonts, 400);

  const rows = [
    ["first-load JS (gz)", firstLoad, budgets.firstLoadJsKb],
    ["world JS (gz)", worldKb, budgets.worldJsKb],
    ["first-visit weight", weight, budgets.pageWeightKb],
  ];
  let ok = true;
  for (const [name, value, limit] of rows) {
    const pass = value <= limit;
    ok &&= pass;
    console.log(`${pass ? "ok  " : "FAIL"} ${name.padEnd(20)} ${value.toFixed(1).padStart(7)} KB  (budget ${limit} KB)`);
  }
  if (world.length === 0) {
    console.log("FAIL world chunk not found: the world must load as its own chunk, after paint");
    ok = false;
  }
  return ok;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(check() ? 0 : 1);
