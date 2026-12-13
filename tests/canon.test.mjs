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

test("dist speaks only canon words", () => {
  const pages = files("dist", [".html"]);
  assert.ok(pages.length > 0, "run `astro build` first");
  const offenders = [];
  for (const f of pages) {
    let text = readFileSync(f, "utf8")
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
