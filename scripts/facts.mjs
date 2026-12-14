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

export const FACTS_VERSION = 2;
export const SPEC = "product.json";
export const PLAN = "plan.json";
export const FACT_FILES = ["src/site.ts", "src/data/facts.json", "src/styles/tokens.css"];

// The workshop's default colors. world.md names the same six in its Palette row.
export const DEFAULT_TOKENS = {
  light: { page: "#FFFFFF", surface: "#F6F3EC", line: "#DCD6C8", quiet: "#52504B", text: "#0E0E0D", accent: "#C83E2B" },
  dark: { page: "#0E0E0D", surface: "#1C1C1A", line: "#3A3936", quiet: "#DCD6C8", text: "#F6F3EC", accent: "#C83E2B" },
};

const STATUS_LINES = {
  "in-development": "In development. Not on the App Store yet.",
  testflight: "In testing on TestFlight. Not on the App Store yet.",
  released: "On the App Store.",
};

// What a person calls the thing each platform runs on.
const DEVICES = { ios: "iPhone", ipados: "iPad", macos: "Mac", watchos: "Apple Watch", visionos: "Apple Vision Pro", tvos: "Apple TV" };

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
  privacy: { collected: [], third_parties: [], tracking: false },
  legal_pages: [],
};

// Sorted keys, no spaces, UTF-8: the same bytes app-workshop hashes in tooling/validate/product.py.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function digest(spec) {
  return createHash("sha256").update(canonical(spec), "utf8").digest("hex");
}

export class FactsError extends Error {}

/** The facts for one product. Throws FactsError when the plan was not resolved from this spec. */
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
    // A sensor the product names is off in the app until the person turns it on. The reason is the one the app shows.
    sensors: plan.sensors.map((sensor) => ({ id: sensor.id, name: sensor.name, purpose: sensor.purpose })),
    tokens: plan.tokens ?? DEFAULT_TOKENS,
    site: { world: plan.site.world, home: plan.site.home, mascot: product.modules.includes("mascot") },
    privacy: {
      collected: plan.privacy.collected.map((item) => ({
        type: item.type,
        label: item.label,
        purposes: item.purposes.map((purpose) => purpose.label),
        linked: item.linked,
        tracking: item.tracking,
      })),
      third_parties: plan.privacy.third_parties.map((party) => ({ name: party.name, url: party.url })),
      tracking: plan.privacy.tracking,
    },
    legal_pages: plan.legal_pages.map((page) => page.page),
  };
}

/** The three fact files, as { path: text }. The same facts give the same bytes. */
export function renderFacts(facts) {
  const { light, dark } = facts.tokens;
  const pair = (role) => `light-dark(${light[role]}, ${dark[role]})`;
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
      "}\n",
  };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/** The facts a site folder should hold: from its product.json and plan.json, or the example's. */
export function factsFor(root) {
  const spec = join(root, SPEC);
  const plan = join(root, PLAN);
  if (!existsSync(spec) && !existsSync(plan)) return EXAMPLE;
  if (!existsSync(spec) || !existsSync(plan)) throw new FactsError(`A site needs both ${SPEC} and ${PLAN}, or neither.`);
  return buildFacts(readJson(spec), readJson(plan));
}

/** Every way the fact files on disk differ from what the spec and the plan say. */
export function check(root) {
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
