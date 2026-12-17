// Budgets every site made from web-workshop must meet. `node scripts/budgets.mjs` checks the
// built files in dist/; tests/site.test.mjs checks the runtime ones in a browser.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { init, parse } from "es-module-lexer";
import postcss from "postcss";
import { pageTags, scriptKind, words } from "./html.mjs";
import { unreadableAs } from "./unreadable.mjs";

// Defaults for a small product site: each is the smallest round number at or above 1.25x
// what the first site made from web-workshop measured (four screenshots and a hero demo).
// A new site keeps these or lowers them; it never raises one to pass.
// `make budgets` prints what this site measures today, so no measurement is written here to go stale.
// First-load JS is the gzipped scripts the home page names, plus a quarter of the page's own bytes,
// stylesheets left out, to stand for its inline scripts. The hero demo's still frame is most of what
// is left (19.6 KB of 26.4 KB on 2026-12-13), so first-load JS follows the size of the still more than
// the size of any script.
export const budgets = {
  // The first paint, which decides how fast a link from a post shows anything. The home page should
  // arrive as one document. `make first-paint` in the workshop times it on a modelled phone network.
  /** Files the home page names that hold its first paint: stylesheets, and scripts that block the parser. */
  paintBlockingFiles: 0,
  /** What has to arrive before the first paint, gzipped: the home page and any file that holds it. */
  firstPaintKb: 20,
  /** The goal for it. A new connection sends about 14.6 KB before it waits to hear back, so a page under this
      arrives in one go. The workshop's example has to meet it. A site made from the workshop is told when
      its page passes it, since a longer page can be worth one more trip. */
  firstPaintGoalKb: 14,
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

/** The path an address names, without what follows a "?" or a "#". @param {string} address */
const pathOf = (address) => {
  const path = address.split(/[?#]/)[0];
  return unreadableAs(path, () => decodeURI(path));
};
// /_astro/x.js inside HTML may be prefixed by BASE; resolve against dist either way. A file of public/ sits at
// the top of dist/ and is named under BASE, so that prefix comes off too.
const resolve = (/** @type {string} */ dist, /** @type {string} */ address) => {
  const u = pathOf(address);
  const rel = u.replace(/^\/+/, "");
  const stripped = rel.includes("/_astro/") ? rel.slice(rel.indexOf("/_astro/") + 1) : rel;
  const base = (process.env.BASE ?? "/").replace(/\/?$/, "/");
  const unbased = base !== "/" && u.startsWith(base) ? u.slice(base.length) : rel;
  for (const c of [join(dist, stripped), join(dist, rel), join(dist, unbased)]) if (isFile(c)) return c;
  return null;
};
const isFile = (/** @type {string} */ f) => unreadableAs(false, () => statSync(f).isFile());

const chunk = (/** @type {string} */ name, /** @type {string} */ f) => new RegExp(`^${name}\\.[\\w-]+\\.js$`).test(basename(f));
await init;
/** The files and packages a module names in an import that runs before it does. @param {string} code */
const staticImports = (code) => parse(code)[0].flatMap((found) => (found.type === "static" || found.type === "reexport-star" ? [found.specifier] : []));

/**
 * These scripts, and every file of the site they import before they run.
 * @param {string} dist
 * @param {(string | null)[]} entries
 */
export function dependencies(dist, entries) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {string | null} f */
  function follow(f) {
    if (!f || seen.has(f)) return;
    seen.add(f);
    if (!/\.m?js$/.test(f)) return;
    for (const named of staticImports(readFileSync(f, "utf8"))) {
      if (!/^\.{0,2}\//.test(named)) continue;
      const beside = join(dirname(f), pathOf(named));
      follow(named.startsWith("/") ? resolve(dist, named) : isFile(beside) ? beside : null);
    }
  }
  entries.forEach(follow);
  return seen;
}

const forPrint = (/** @type {string | undefined} */ media) => (media ?? "").trim().toLowerCase() === "print";

// What a browser must have before it can paint a page: the HTML, and every file the HTML makes it
// wait for. A stylesheet link holds the paint. So does a classic script with a src that is neither deferred
// nor async, and any script that asks to with blocking="render". A module written in the page that asks to holds it
// for each file it imports. `tooling/first-paint.mjs` lists these with their timing in a browser.
/** @type {(html: string) => string[]} */
export function renderBlocking(html) {
  return pageTags(html, "link", "script").flatMap((tag) => {
    const { rel, media, href, src, blocking, defer, async, nomodule } = tag.attributes;
    if (tag.name === "link") return words(rel).includes("stylesheet") && !forPrint(media) && href ? [href] : [];
    const kind = scriptKind(tag);
    const asks = words(blocking).includes("render");
    if (src === undefined) return kind === "module" && asks ? staticImports(tag.text) : [];
    const holds = asks || (kind === "classic" && defer === undefined && async === undefined);
    return src && kind !== "data" && nomodule === undefined && holds ? [src] : [];
  });
}

/**
 * Each import rule in a stylesheet that applies on a screen, as the address it names.
 * @param {string} css
 * @returns {string[]}
 */
function importsOf(css) {
  /** @type {string[]} */
  const found = [];
  postcss.parse(css).walkAtRules(/^import$/i, (rule) => {
    const named = /^\s*(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')\s*([\s\S]*)$/i.exec(rule.params);
    if (!named) return;
    const media = named[6].replace(/supports\((?:[^()]|\([^()]*\))*\)/gi, "").replace(/layer(?:\([^)]*\))?/gi, "").trim();
    if (!/^print$/i.test(media)) found.push(named[1] ?? named[2] ?? named[3] ?? named[4] ?? named[5] ?? "");
  });
  return found;
}

/**
 * What an import rule adds to the first paint. A browser cannot paint until each stylesheet it holds the paint on is
 * read, and each import rule in one holds it for one more file, and that file's own for another. The CSS the
 * page holds is its style elements and each file in `blocking`. A file in dist/ is followed. An address outside
 * the site, or one dist/ does not hold, is named, because its size is not known.
 * @param {string} dist
 * @param {string} html the home page
 * @param {string[]} blocking the addresses renderBlocking found in it
 * @returns {{ files: string[], outside: string[], missing: string[], unreadable: string[] }} files are paths in dist/
 */
export function paintImports(dist, html, blocking) {
  const inline = pageTags(html, "style").filter((tag) => !forPrint(tag.attributes.media)).map((tag) => tag.text);
  /** @type {{ css: string, folder: string, from: string }[]} */
  const queue = inline.map((css) => ({ css, folder: dist, from: "the home page" }));
  for (const address of blocking) {
    const file = /\.css(?:[?#]|$)/i.test(address) ? resolve(dist, address) : null;
    if (file) queue.push({ css: readFileSync(file, "utf8"), folder: dirname(file), from: `/${relative(dist, file)}` });
  }
  /** @type {Set<string>} */
  const files = new Set();
  const outside = new Set();
  const missing = new Set();
  const unreadable = [];
  const held = new Set(blocking.map((address) => resolve(dist, address)));
  while (queue.length) {
    const { css, folder, from } = /** @type {{ css: string, folder: string, from: string }} */ (queue.pop());
    /** @type {string[]} */
    let addresses;
    try {
      addresses = importsOf(css);
    } catch (error) {
      unreadable.push(`${from}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const address of addresses) {
      if (/^data:/i.test(address)) continue;
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(address)) {
        outside.add(address);
        continue;
      }
      const path = pathOf(address);
      const target = path.startsWith("/") ? join(dist, path.replace(/^\/+/, "")) : join(folder, path);
      const file = path.startsWith("/") ? resolve(dist, path) : isFile(target) ? target : null;
      if (relative(dist, target).startsWith("..")) outside.add(address);
      else if (!file) missing.add(address);
      else if (!files.has(file) && !held.has(file)) {
        files.add(file);
        queue.push({ css: readFileSync(file, "utf8"), folder: dirname(file), from: `/${relative(dist, file)}` });
      }
    }
  }
  return { files: [...files], outside: [...outside], missing: [...missing], unreadable };
}

/**
 * @param {string} dist
 * @param {string[]} all every file in dist/
 * @param {string} html the home page
 * @param {string} switches the text of src/site.ts
 */
export function checkOptional(dist, all, html, switches) {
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
    const size = [...dependencies(dist, entries)].reduce((sum, f) => sum + gz(f), 0);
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
  const isExample = !existsSync(".web-workshop.json");
  const all = files(dist);
  const html = readFileSync(join(dist, "index.html"), "utf8");
  let ok = checkOptional(dist, all, html, readFileSync("src/site.ts", "utf8"));

  const blocking = renderBlocking(html);
  const imports = paintImports(dist, html, blocking);
  // A module that holds the paint holds it for what it imports too.
  const held = [...dependencies(dist, blocking.map((u) => resolve(dist, u))), ...imports.files];
  const firstPaint = gzipSync(html).length / 1024 + held.reduce((s, f) => s + gz(f), 0);
  // Every file the page holds its paint on, as the address the browser asks for.
  const waits = [...blocking, ...imports.files.map((f) => `/${relative(dist, f)}`), ...imports.outside, ...imports.missing];
  for (const address of imports.outside) {
    console.log(`FAIL the first paint waits for ${address}, which is outside this site, so its size and its speed are not known. Copy what you need into this site.`);
    ok = false;
  }
  for (const address of imports.missing) {
    console.log(`FAIL the first paint waits for ${address}, which is not in dist/, so the browser asks for a file this site does not serve.`);
    ok = false;
  }
  for (const problem of imports.unreadable) {
    console.log(`FAIL the first paint could not be counted, because ${problem}`);
    ok = false;
  }

  const read = pageTags(html);
  /** The files that these attributes of these tags name, as paths in dist/. */
  const filesOf = (/** @type {string[]} */ attributes, /** @type {RegExp} */ ending, name = "") => read
    .filter((tag) => !name || tag.name === name)
    .flatMap((tag) => attributes.map((attribute) => tag.attributes[attribute] ?? "").filter((address) => ending.test(pathOf(address))))
    .map((address) => resolve(dist, address)).filter((file) => file !== null);
  const scriptRefs = filesOf(["src", "href"], /\.js$/);
  const styleText = read.filter((tag) => tag.name === "style").reduce((sum, tag) => sum + tag.text.length, 0);
  const firstLoad = scriptRefs.reduce((s, f) => s + gz(f), 0) + (html.length - styleText) / 1024 / 4;
  const imageRefs = [...new Set(filesOf(["src"], /./, "img"))];
  const images = imageRefs.reduce((s, f) => s + kb(f), 0);
  const cssRefs = filesOf(["href"], /\.css$/);
  const weight = html.length / 1024 + firstLoad + images + cssRefs.reduce((s, f) => s + kb(f), 0);

  // Islands: each astro-island names its component and renderer; follow their static imports.
  const islandSet = dependencies(dist, filesOf(["component-url", "renderer-url"], /\.js$/));
  const islands = [...islandSet].reduce((s, f) => s + gz(f), 0);

  /** @type {[name: string, value: number, limit: number, unit?: string][]} */
  const rows = [
    ["paint-blocking files", waits.length, budgets.paintBlockingFiles, ""],
    ["first paint (gz)", firstPaint, isExample ? budgets.firstPaintGoalKb : budgets.firstPaintKb],
    ["first-load JS (gz)", firstLoad, budgets.firstLoadJsKb],
    ["island JS (gz)", islands, budgets.islandJsKb],
    ["home images", images, budgets.homeImagesKb],
    ["first-visit weight", weight, budgets.pageWeightKb],
  ];
  for (const [name, value, limit, unit = " KB"] of rows) {
    const pass = value <= limit;
    ok &&= pass;
    console.log(`${pass ? "ok  " : "FAIL"} ${name.padEnd(20)} ${(unit ? value.toFixed(1) : String(value)).padStart(7)}${unit || "   "}  (budget ${limit}${unit})`);
  }
  if (!isExample && firstPaint > budgets.firstPaintGoalKb && firstPaint <= budgets.firstPaintKb) {
    console.log(`note the home page is over ${budgets.firstPaintGoalKb} KB, so its end waits for a second trip to the server.`);
  }
  if (waits.length > budgets.paintBlockingFiles) console.log(`     the home page waits for: ${waits.join(", ")}`);
  return ok;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(check() ? 0 : 1);
