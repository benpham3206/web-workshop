// Static canon check, part of `make verify`: every color and every visible word
// traces to a line in world.md. Reads the canon itself; it never hardcodes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const world = readFileSync("world.md", "utf8");

// Canon colors: every hex in the Palette, Starter palette and World palette rows.
const palette = new Set();
for (const line of world.split("\n")) {
  if (/^\|\s*(World palette|Starter palette|Palette)\s*\|/.test(line)) {
    for (const m of line.matchAll(/#([0-9a-fA-F]{3,8})/g)) palette.add(m[0]);
  }
}
assert.ok(palette.size >= 6, "world.md must name a palette");

// Banned words: the "Words it never uses:" line.
const bannedLine = world.split("\n").find((l) => l.startsWith("Words it never uses:"));
assert.ok(bannedLine, "world.md must name the banned words");
const banned = bannedLine.split(":")[1].trim().replace(/\.$/, "").split(/\s*,\s*/);
assert.ok(banned.length >= 3, "world.md must list banned words");

const files = (dir, exts, out = []) => {
  try {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) files(p, exts, out);
      else if (exts.some((e) => f.endsWith(e))) out.push(p);
    }
  } catch { /* absent */ }
  return out;
};

// #RGB or #RRGGBBAA normalize to #RRGGBB for the palette check.
const norm = (h) => {
  const v = h.slice(1);
  if (v.length === 3) return "#" + v.split("").map((c) => c + c).join("");
  if (v.length === 8) return "#" + v.slice(0, 6);
  return "#" + v;
};

test("every color in src and public is canon", () => {
  // World code is checked only when the world ships; site.ts is the switch.
  const worldOn = /world:\s*true/.test(readFileSync("src/site.ts", "utf8"));
  const sources = [...files("src", [".css", ".astro", ".ts", ".mjs", ".svg"]), ...files("public", [".svg"])]
    .filter((f) => worldOn || !f.startsWith("src/world/"));
  const offenders = [];
  for (const f of sources) {
    for (const m of readFileSync(f, "utf8").matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      if (!palette.has(norm(m[0])) && !palette.has(m[0])) offenders.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(offenders, [], "non-canon colors");
});

// The canon governs the words the site writes. A fact is the product's own: its name, its one line,
// a sensor's reason, and Apple's names for kinds of data ("Other User Content") are stated as given.
function factWords() {
  const facts = JSON.parse(readFileSync("src/data/facts.json", "utf8"));
  const given = [
    facts.product.name, facts.product.one_line, facts.product.publisher,
    ...facts.sensors.flatMap((sensor) => [sensor.name, sensor.purpose]),
    ...facts.privacy.collected.flatMap((item) => [item.label, item.label.toLowerCase(), ...item.purposes]),
    ...facts.privacy.third_parties.map((party) => party.name),
  ].filter(Boolean);
  const escaped = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  // Longest first, so a name inside a longer fact does not leave the rest of that fact behind.
  return [...new Set(given.flatMap((text) => [text, escaped(text)]))].sort((a, b) => b.length - a.length);
}

test("dist speaks only canon words", () => {
  const pages = files("dist", [".html"]);
  assert.ok(pages.length > 0, "run `astro build` first");
  const given = factWords();
  const offenders = [];
  for (const f of pages) {
    let text = given.reduce((html, fact) => html.replaceAll(fact, " "), readFileSync(f, "utf8"))
      .replace(/<(script|style|pre|code)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z]+;/gi, " ");
    for (const w of banned) {
      if (new RegExp(`\\b${w}\\b`, "i").test(text)) offenders.push(`${f}: "${w}"`);
    }
    if (text.includes("!")) offenders.push(`${f}: "!"`);
    if (/\p{Extended_Pictographic}/u.test(text)) offenders.push(`${f}: emoji`);
    if (text.includes("—")) offenders.push(`${f}: em dash`);
  }
  assert.deepEqual(offenders, [], "non-canon words");
});
