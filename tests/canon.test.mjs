// Static canon check, part of `make verify`: every color and every visible word
// traces to a line in world.md. Reads the canon itself; it never hardcodes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { unreadableAs } from "../scripts/unreadable.mjs";
import { check } from "./check.mjs";

/** @import { Facts } from "../src/lib/facts.ts" */

const world = readFileSync("world.md", "utf8");

// Read the site's palette and the optional modules' palettes from the canon.
const palette = new Set();
for (const line of world.split("\n")) {
  if (/^\|\s*(Mascot palette|World palette|Starter palette|Palette)\s*\|/.test(line)) {
    for (const m of line.matchAll(/#([0-9a-fA-F]{3,8})/g)) palette.add(m[0].toUpperCase());
  }
}
assert.ok(palette.size >= 6, "world.md must name a palette");

// Banned words: the "Words it never uses:" line.
const bannedLine = world.split("\n").find((l) => l.startsWith("Words it never uses:"));
assert.ok(bannedLine, "world.md must name the banned words");
const banned = bannedLine.split(":")[1].trim().replace(/\.$/, "").split(/\s*,\s*/);
assert.ok(banned.length >= 3, "world.md must list banned words");

/**
 * The files under a folder with one of the endings. A folder that is absent holds none.
 * @param {string} dir
 * @param {string[]} exts
 * @param {string[]} [out]
 * @returns {string[]}
 */
const files = (dir, exts, out = []) =>
  unreadableAs(out, () => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) files(p, exts, out);
      else if (exts.some((e) => f.endsWith(e))) out.push(p);
    }
    return out;
  });

// #RGB or #RRGGBBAA normalize to #RRGGBB for the palette check.
const norm = (/** @type {string} */ h) => {
  const v = h.slice(1);
  if (v.length === 3) return "#" + v.split("").map((c) => c + c).join("");
  if (v.length === 8) return "#" + v.slice(0, 6);
  return "#" + v;
};

check("canon-colors", "every color in src and public is canon", () => {
  const switches = readFileSync("src/site.ts", "utf8");
  const sources = [...files("src", [".css", ".astro", ".ts", ".mjs", ".svg"]), ...files("public", [".svg"])]
    .filter((f) => /world:\s*true/.test(switches) || !f.startsWith("src/world/"))
    .filter((f) => /mascot:\s*true/.test(switches) || !f.startsWith("src/mascot/"));
  const offenders = [];
  for (const f of sources) {
    for (const m of readFileSync(f, "utf8").matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      if (!palette.has(norm(m[0]).toUpperCase()) && !palette.has(m[0].toUpperCase())) offenders.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(offenders, [], "non-canon colors");
});

// The canon governs the words the site writes. A fact is the product's own: its name, its one line,
// a sensor's reason, and Apple's names for kinds of data ("Other User Content") are stated as given.
function factWords() {
  /** @type {Facts} */
  const facts = JSON.parse(readFileSync("src/data/facts.json", "utf8"));
  const given = [
    facts.product.name, facts.product.one_line, facts.product.publisher,
    ...facts.sensors.flatMap((sensor) => [sensor.name, sensor.purpose]),
    ...[...facts.privacy.collected, ...facts.privacy.on_device].flatMap((item) => [item.label, item.label.toLowerCase(), ...item.purposes]),
    ...facts.privacy.third_parties.map((party) => party.name),
  ].filter(Boolean);
  const escaped = (/** @type {string} */ text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  // Longest first, so a name inside a longer fact does not leave the rest of that fact behind.
  return [...new Set(given.flatMap((text) => [text, escaped(text)]))].sort((a, b) => b.length - a.length);
}

function wordProblems(/** @type {string} */ text, /** @type {string} */ where) {
  const offenders = banned.filter((word) => new RegExp(`\\b${word}\\b`, "i").test(text));
  if (text.includes("!")) offenders.push("exclamation mark");
  if (/\p{Extended_Pictographic}/u.test(text)) offenders.push("emoji");
  if (text.includes("\u2014")) offenders.push("em dash");
  return offenders.map((offender) => `${where}: ${offender}`);
}

check("banned-words", "dist speaks only canon words", () => {
  const pages = files("dist", [".html"]);
  assert.ok(pages.length > 0, "run `astro build` first");
  const given = factWords();
  const offenders = [];
  for (const f of pages) {
    const html = given.reduce((html, fact) => html.replaceAll(fact, " "), readFileSync(f, "utf8"));
    const text = html
      .replace(/<(script|style|pre|code)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z]+;/gi, " ");
    offenders.push(...wordProblems(text, f));
    for (const [, line] of html.matchAll(/\sdata-dew-says="([^"]*)"/g)) offenders.push(...wordProblems(line, f));
  }
  assert.deepEqual(offenders, [], "non-canon words");
});

check("banned-words", "Dew's interaction lines follow the canon", async () => {
  const { lines } = await import("../src/mascot/lines.ts");
  assert.deepEqual(Object.values(lines).flatMap((group) => group.flatMap((line) => wordProblems(line, line))), []);
});

// Site rule 10: a page never names the tools that built it. The header and footer are on every page.
check("no-tool-names", "no header or footer names what built the site", () => {
  const given = factWords();
  const offenders = [];
  for (const f of files("dist", [".html"])) {
    // The product's own name is a fact. A product may be called Astro Notes.
    const html = given.reduce((html, fact) => html.replaceAll(fact, " "), readFileSync(f, "utf8"));
    for (const [, part] of html.matchAll(/<(header|footer)\b[\s\S]*?<\/\1>/gi).map((m) => [m[1], m[0]])) {
      const text = part.replace(/<[^>]+>/g, " ");
      if (/\b(?:made|built|powered) (?:with|by)\b|web-workshop|\bAstro\b/i.test(text)) offenders.push(f);
    }
  }
  assert.deepEqual([...new Set(offenders)], []);
});

// The layout takes every color from the tokens, so a new palette reaches every part it draws.
test("the shared layout writes no color of its own", () => {
  const offenders = files("src/layouts", [".astro"]).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => `${f}: ${m[0]}`));
  assert.deepEqual(offenders, []);
});

// The shared stylesheet takes every color from tokens.css, so a builder's six colors reach all it draws.
test("the shared stylesheet writes no color of its own", () => {
  const written = [...readFileSync("src/styles/site.css", "utf8").matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/g)];
  assert.deepEqual(written.map((match) => match[0]), []);
});

// Apple licenses its fonts for making apps, not for serving to a site's visitors. A visitor on an Apple
// device gets them from the system face. A builder's own font is theirs to add.
test("the site serves no Apple font", () => {
  const apple = /SF[ -]?(?:Pro|Compact|Mono)|San ?Francisco|\bSFNS|New ?York (?:Small|Medium|Large)/i;
  const faces = files("dist", [".html", ".css"]).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/@font-face\s*{[^}]*}/g)].filter(([face]) => apple.test(face)).map(() => f));
  const fonts = files("dist", [".woff", ".woff2", ".ttf", ".otf", ".eot"]).filter((f) => apple.test(f));
  assert.deepEqual([...faces, ...fonts], []);
});

// The facts carry a sensor's name and the reason the app gives. They say nothing about a switch,
// and on iPhone a permission is turned off in Settings, so a page makes no claim about one.
test("a page says about a sensor only what the facts carry", () => {
  const given = factWords();
  const offenders = [];
  for (const f of files("dist", [".html"])) {
    const html = readFileSync(f, "utf8");
    // The privacy page's Sensors section, up to the end of its list. The home page's sensors tab, up to
    // the end of its list, or the end of the tab when the app reads no sensor.
    const sections = [...html.matchAll(/<h2[^>]*>\s*Sensors\s*<\/h2>[\s\S]*?<\/dl>/gi), ...html.matchAll(/<[^>]+data-view="sensors"[^>]*>[\s\S]*?<\/(?:dl|div)>/gi)];
    for (const [section] of sections) {
      // A reason is the app's own words, so it may name a switch.
      const text = given.reduce((text, fact) => text.replaceAll(fact, " "), section).replace(/<[^>]+>/g, " ");
      if (/turn (?:it|them|each) (?:on|off)|\bo(?:ff|n) until\b/i.test(text)) offenders.push(f);
    }
  }
  assert.deepEqual([...new Set(offenders)], [], "A sensor section says a sensor is off until someone turns it on, and the facts carry no switch. "
    + "In src/pages/privacy.astro and on the home page, replace that sentence with: The app reads each of these for the reason given with it.");
});

// Code blocks stay in the site's text color. A highlighter's theme brings colors world.md does not name.
check("plain-code", "code in a page takes no color from a highlighter's theme", () => {
  assert.match(readFileSync("astro.config.mjs", "utf8"), /syntaxHighlight:\s*false/, "astro.config.mjs turns the highlighter on");
  const offenders = files("dist", [".html"]).filter((f) => /class="[^"]*\b(?:astro-code|shiki)\b|<pre[^>]*\sstyle="[^"]*color/i.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});
