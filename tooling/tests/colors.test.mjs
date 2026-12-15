// The colors the site works out from a builder's six (accentUse in scripts/facts.mjs). app-workshop accepts an
// accent that stands out without reading as small text, so the site has to make any of them readable.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { accentUse, contrast, DEFAULT_TOKENS, EXAMPLE, renderFacts, TEXT_CONTRAST } from "../../scripts/facts.mjs";
import { readJson, ROOT } from "../lib/inputs.mjs";

/** @import { Facts } from "../../src/lib/facts.ts" */

const fixture = /** @type {{ tokens: Facts["tokens"] }} */ (readJson(join(ROOT, "tooling/tests/fixtures/every-field/product.json"))).tokens;
const modes = [DEFAULT_TOKENS.light, DEFAULT_TOKENS.dark, fixture.light, fixture.dark];
const rgb = (/** @type {string} */ hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
/** @type {Record<string, number[]>} */
const named = { white: [255, 255, 255], black: [0, 0, 0] };
const mix = (/** @type {number[]} */ one, /** @type {number[]} */ two, /** @type {number} */ part) => one.map((v, i) => v * part + two[i] * (1 - part));
// Every accent on a grid of 1,000 colors, a step of 28 or 29 apart in red, green, and blue.
const steps = Array.from({ length: 10 }, (_, i) => Math.round((i * 255) / 9).toString(16).padStart(2, "0"));
const accents = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));

test("any accent has a label that reads on it, at rest, under a pointer, pressed, and with more contrast", () => {
  for (const accent of accents) {
    const { label, press } = accentUse({ ...DEFAULT_TOKENS.light, accent });
    // The shares site.css keeps of the accent in each of those states.
    const ratios = [1, 0.92, 0.84, 0.75].map((part) => contrast(named[label], mix(rgb(accent), named[press], part)));
    assert.ok(ratios[0] >= TEXT_CONTRAST, `${accent}: its label reads ${ratios[0].toFixed(2)} to 1`);
    assert.deepEqual(ratios, [...ratios].sort((a, b) => a - b), `${accent}: a label reads worse in a later state`);
  }
});

test("any accent read as text passes on the page and on a surface, and moves no further than it must", () => {
  for (const mode of modes) {
    for (const accent of accents) {
      const { kept, text } = accentUse({ ...mode, accent });
      const worst = (/** @type {number[]} */ color) => Math.min(contrast(color, rgb(mode.page)), contrast(color, rgb(mode.surface)));
      assert.ok(worst(text) >= TEXT_CONTRAST, `${accent} on ${mode.page} reads ${worst(text).toFixed(2)} to 1`);
      if (kept < 100) assert.ok(worst(mix(rgb(accent), rgb(mode.text), (kept + 1) / 100)) < TEXT_CONTRAST, `${accent} on ${mode.page} moved further than it had to`);
    }
  }
});

test("an accent that already reads as text is used as it is", () => {
  assert.equal(accentUse(DEFAULT_TOKENS.light).kept, 100);
  assert.equal(accentUse(DEFAULT_TOKENS.dark).kept, 100);
});

test("the tokens name what was worked out, in the builder's own colors", () => {
  const css = renderFacts({ ...EXAMPLE, tokens: fixture })["src/styles/tokens.css"];
  const { kept } = accentUse(fixture.dark);
  assert.ok(kept < 100, "the fixture's dark accent should need help, or this test shows nothing");
  assert.ok(css.includes(`--accent-text: light-dark(${fixture.light.accent}, color-mix(in srgb, ${fixture.dark.accent} ${kept}%, ${fixture.dark.text}));`), css);
  assert.ok(css.includes("--on-accent: light-dark(white, "), css);
});
