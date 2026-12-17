// The site's facts, built from the product spec and the app's resolved plan.
//
// product.json is the selection app-workshop generates the app from. plan.json is the app's
// resources/plan.json: what that selection needs, privacy answers included. This file turns
// the two into the three files the site reads its facts from, and `--check` (part of
// `make verify`) fails when one of them no longer matches. To change a fact, change
// product.json in the app, resolve the plan again, and run web-workshop's update.
//
// A site with no product.json is the workshop's own example and uses EXAMPLE below.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** @import { Facts } from "../src/lib/facts.ts" */

/**
 * What the workshop reads and edits in product.json. vendor/app-workshop/product.schema.json holds the whole shape.
 * @typedef {object} Product
 * @property {{ name: string, slug: string, one_line?: string }} product
 * @property {string[]} modules
 * @property {Facts["tokens"]} [tokens]
 * @property {{ world?: boolean, home?: string, checks_off?: { id: string, why: string }[] }} [site]
 */

/**
 * What the workshop reads from plan.json. vendor/app-workshop/plan.schema.json holds the whole shape.
 * @typedef {object} Plan
 * @property {string} template_version
 * @property {string} product_digest
 * @property {{ name: string, slug: string, one_line: string, status: "in-development" | "testflight" | "released", publisher: string }} product
 * @property {Facts["links"]} links
 * @property {Facts["contact"]} contact
 * @property {{ id: string, name: string }[]} platforms
 * @property {Facts["sensors"]} sensors
 * @property {Facts["tokens"] | null} tokens
 * @property {{ world: boolean, home: string }} site
 * @property {{ collected: { type: string, label: string, purposes: { label: string }[], linked: boolean, tracking: boolean, device_only?: true }[],
 *   third_parties: Facts["privacy"]["third_parties"], tracking: boolean }} privacy
 * @property {{ page: string }[]} legal_pages
 */

export const FACTS_VERSION = 3;
export const SPEC = "product.json";
export const PLAN = "plan.json";
export const FACT_FILES = ["src/site.ts", "src/data/facts.json", "src/styles/tokens.css"];

// The workshop's default colors. world.md names the same six in its Palette row.
/** @type {Facts["tokens"]} */
export const DEFAULT_TOKENS = {
  light: { page: "#FFFFFF", surface: "#F5F5F6", line: "#D9D9DE", quiet: "#515157", text: "#1C1C1F", accent: "#C83E2B" },
  dark: { page: "#000000", surface: "#18181A", line: "#3A3A3F", quiet: "#A9A9B0", text: "#F4F4F6", accent: "#FF705C" },
};

/** @type {Record<Plan["product"]["status"], string>} */
const STATUS_LINES = {
  "in-development": "In development. Not on the App Store yet.",
  testflight: "In testing on TestFlight. Not on the App Store yet.",
  released: "On the App Store.",
};

// What a person calls the thing each platform runs on.
/** @type {Record<string, string>} */
const DEVICES = { ios: "iPhone", ipados: "iPad", macos: "Mac", watchos: "Apple Watch", visionos: "Apple Vision Pro", tvos: "Apple TV" };

/** @type {Facts} */
export const EXAMPLE = {
  facts_version: FACTS_VERSION,
  product_digest: null,
  plan_template_version: null,
  product: {
    name: "Example",
    slug: "example",
    one_line: "A starting point for small, quiet sites.",
    status: null,
    status_line: "This is the example. Replace it with your own.",
    publisher: "",
  },
  links: {},
  contact: {},
  platforms: [],
  sensors: [],
  tokens: DEFAULT_TOKENS,
  site: { world: false, home: "page", mascot: false },
  privacy: { collected: [], on_device: [], third_parties: [], tracking: false },
  legal_pages: [],
};

// Sorted keys, no spaces, UTF-8: the same bytes app-workshop hashes in tooling/validate/product.py.
/**
 * @param {unknown} value
 * @returns {string}
 */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const record = /** @type {Record<string, unknown>} */ (value);
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** @param {unknown} spec */
export function digest(spec) {
  return createHash("sha256").update(canonical(spec), "utf8").digest("hex");
}

export class FactsError extends Error {}

/**
 * The facts for one product. Throws FactsError when the plan was not resolved from this spec.
 * @param {Product} product
 * @param {Plan} plan
 * @returns {Facts}
 */
export function buildFacts(product, plan) {
  if (digest(product) !== plan.product_digest) {
    throw new FactsError(
      `${PLAN} was resolved from a different ${SPEC}. Run app-workshop's update on the app, then copy its ${SPEC} and resources/plan.json here.`,
    );
  }
  return {
    facts_version: FACTS_VERSION,
    product_digest: plan.product_digest,
    plan_template_version: plan.template_version,
    product: {
      name: plan.product.name,
      slug: plan.product.slug,
      one_line: plan.product.one_line,
      status: plan.product.status,
      status_line: STATUS_LINES[plan.product.status],
      publisher: plan.product.publisher,
    },
    links: plan.links,
    contact: plan.contact,
    platforms: plan.platforms.map((platform) => ({ id: platform.id, device: DEVICES[platform.id] ?? platform.name })),
    // A sensor's name and the reason the app shows for it. The plan says nothing about a switch, so no page does.
    sensors: plan.sensors.map((sensor) => ({ id: sensor.id, name: sensor.name, purpose: sensor.purpose })),
    tokens: plan.tokens ?? DEFAULT_TOKENS,
    site: { world: plan.site.world, home: plan.site.home, mascot: product.modules.includes("mascot") },
    privacy: {
      // `collected` holds only what leaves the device. A page that still reads it as everything the app
      // keeps, as the pages of v0.2.1 do, then says nothing false. What stays has its own field.
      collected: plan.privacy.collected.filter((item) => !item.device_only).map((item) => ({
        type: item.type,
        label: item.label,
        purposes: item.purposes.map((purpose) => purpose.label),
        linked: item.linked,
        tracking: item.tracking,
      })),
      on_device: plan.privacy.collected.filter((item) => item.device_only).map((item) => ({
        type: item.type,
        label: item.label,
        purposes: item.purposes.map((purpose) => purpose.label),
      })),
      third_parties: plan.privacy.third_parties.map((party) => ({ name: party.name, url: party.url })),
      tracking: plan.privacy.tracking,
    },
    legal_pages: plan.legal_pages.map((page) => page.page),
  };
}

/** The least contrast for ordinary text, in WCAG 2.2 and on Apple's Accessibility page. */
export const TEXT_CONTRAST = 4.5;

const channels = (/** @type {string} */ hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** The contrast of two colors, each as its red, green, and blue from 0 to 255, as WCAG 2.2 defines it. */
export function contrast(/** @type {number[]} */ one, /** @type {number[]} */ two) {
  const [high, low] = [one, two].map((color) => color
    .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)).sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

/**
 * What the site can read of one appearance's accent. app-workshop asks an accent to stand out, not to be
 * read as small text, so any accent it accepts has to work here.
 *
 * label: black or white, whichever reads better on a fill of the accent. One of them always passes 4.5 to 1.
 * kept: how much of the accent stays, in percent, when it is read as text on the page or on a surface. The
 * rest is the text color, and it is the least that reaches 4.5 to 1.
 * @param {Facts["tokens"]["light"]} mode
 */
export function accentUse(mode) {
  const [accent, text, page, surface] = [mode.accent, mode.text, mode.page, mode.surface].map(channels);
  const mixed = (/** @type {number} */ kept) => accent.map((v, i) => (v * kept + text[i] * (100 - kept)) / 100);
  const reads = (/** @type {number} */ kept) => [page, surface].every((ground) => contrast(mixed(kept), ground) >= TEXT_CONTRAST);
  let kept = 100;
  while (kept > 0 && !reads(kept)) kept -= 1;
  const white = contrast([255, 255, 255], accent) >= contrast([0, 0, 0], accent);
  return { label: white ? "white" : "black", press: white ? "black" : "white", kept, text: mixed(kept) };
}

/**
 * The three fact files, as { path: text }. The same facts give the same bytes.
 * @param {Facts} facts
 * @returns {Record<string, string>}
 */
export function renderFacts(facts) {
  const { light, dark } = facts.tokens;
  const pair = (/** @type {keyof typeof light} */ role) => `light-dark(${light[role]}, ${dark[role]})`;
  const use = { light: accentUse(light), dark: accentUse(dark) };
  const read = (/** @type {"light" | "dark"} */ mode) => (use[mode].kept === 100 ? facts.tokens[mode].accent
    : `color-mix(in srgb, ${facts.tokens[mode].accent} ${use[mode].kept}%, ${facts.tokens[mode].text})`);
  return {
    "src/site.ts":
      "// Written by web-workshop from product.json. Do not edit: change product.json and run the workshop's update.\n" +
      "// The world and Dew each have their own switch. A home set to place needs the world.\n" +
      'export const site: { name: string; world: boolean; home: "page" | "place"; mascot: boolean } = ' +
      `{ name: ${JSON.stringify(facts.product.name)}, world: ${facts.site.world}, home: ${JSON.stringify(facts.site.home)}, mascot: ${facts.site.mascot} };\n`,
    "src/data/facts.json": JSON.stringify(facts, null, 2) + "\n",
    "src/styles/tokens.css":
      "/* Written by web-workshop from the tokens in product.json. Do not edit: change product.json and run\n" +
      "   the workshop's update. world.md names the same colors in its Palette row; the canon check compares them. */\n" +
      ":root {\n" +
      `  --page: ${pair("page")};\n` +
      `  --card: ${pair("surface")};\n` +
      `  --line: ${pair("line")};\n` +
      `  --quiet: ${pair("quiet")};\n` +
      `  --text: ${pair("text")};\n` +
      `  --accent: ${pair("accent")};\n` +
      "  /* Worked out from the six, so any accent can be read. The accent as text, moved toward the text color only\n" +
      "     as far as 4.5 to 1 needs; the label on a fill of the accent; and what a pressed fill moves toward. */\n" +
      `  --accent-text: light-dark(${read("light")}, ${read("dark")});\n` +
      `  --on-accent: light-dark(${use.light.label}, ${use.dark.label});\n` +
      `  --accent-press: light-dark(${use.light.press}, ${use.dark.press});\n` +
      "}\n",
  };
}

const readJson = (/** @type {string} */ path) => JSON.parse(readFileSync(path, "utf8"));

/**
 * The facts a site folder should hold: from its product.json and plan.json, or the example's.
 * @param {string} root
 */
export function factsFor(root) {
  const spec = join(root, SPEC);
  const plan = join(root, PLAN);
  if (!existsSync(spec) && !existsSync(plan)) return EXAMPLE;
  if (!existsSync(spec) || !existsSync(plan)) throw new FactsError(`A site needs both ${SPEC} and ${PLAN}, or neither.`);
  return buildFacts(readJson(spec), readJson(plan));
}

/**
 * Every way the fact files on disk differ from what the spec and the plan say.
 * @param {string} root
 */
export function check(root) {
  /** @type {string[]} */
  const problems = [];
  let expected;
  try {
    expected = renderFacts(factsFor(root));
  } catch (error) {
    if (error instanceof FactsError || error instanceof SyntaxError) return [error.message];
    throw error;
  }
  for (const [path, text] of Object.entries(expected)) {
    const file = join(root, path);
    if (!existsSync(file)) problems.push(`${path} is missing.`);
    else if (readFileSync(file, "utf8") !== text) {
      problems.push(`${path} does not match ${SPEC} and ${PLAN}. Do not edit it: change ${SPEC} and run web-workshop's update.`);
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--write")) {
    // For the workshop's own example and for trying a product here. A generated site is written by the workshop's update.
    for (const [path, text] of Object.entries(renderFacts(factsFor(process.cwd())))) writeFileSync(path, text);
  }
  const problems = check(process.cwd());
  for (const problem of problems) console.error(`facts: ${problem}`);
  if (problems.length) process.exit(1);
  console.log("facts: the site's fact files match the product spec and the plan.");
}
