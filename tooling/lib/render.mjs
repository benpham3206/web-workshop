// Every file of one site, built in memory from the workshop's own files, the templates, and the facts.
// Returns Map<path, { data: Buffer, mode: number, once: boolean }>. `once` marks a file the site
// owns after generation. The same inputs give the same map.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { buildFacts, EXAMPLE, PLAN, renderFacts, SPEC } from "../../scripts/facts.mjs";
import { PLACEHOLDERS } from "../../scripts/publish.mjs";
import { readJson, ROOT, SiteError } from "./inputs.mjs";

/** @import { Facts } from "../../src/lib/facts.ts" */
/** @import { Inputs } from "./inputs.mjs" */
/** @typedef {{ data: Buffer, mode: number, once: boolean }} SiteFile one file of a site; the site owns a `once` file after generation */
/** @typedef {{ paths: string[] }} OwnerList */
/**
 * tooling/site-files.json.
 * @typedef {object} Owners
 * @property {OwnerList} workshop
 * @property {OwnerList} site
 * @property {OwnerList} facts
 * @property {OwnerList} internal
 * @property {OwnerList} placeholders
 * @property {OwnerList} inputs
 * @property {{ paths: Record<string, { template: string, once: boolean, page?: string }> }} rendered
 */

/** @type {Owners} */
export const OWNERS = readJson(join(ROOT, "tooling/site-files.json"));
const SKIP = new Set(["node_modules", "dist", ".astro", "test-results", "shots", ".git", ".DS_Store"]);

const under = (/** @type {string[]} */ paths, /** @type {string} */ path) => paths.some((owned) => (owned.endsWith("/") ? path.startsWith(owned) : path === owned));

/**
 * Which list in site-files.json owns a path of this repository, or null.
 * @param {string} path
 */
export function ownerOf(path) {
  const owners = /** @type {const} */ (["workshop", "site", "facts", "internal"]).filter((name) => under(OWNERS[name].paths, path));
  return owners.length === 1 ? owners[0] : null;
}

/**
 * @param {string} relative
 * @param {string[]} [out]
 * @returns {string[]}
 */
function walk(relative, out = []) {
  const full = join(ROOT, relative);
  if (statSync(full).isFile()) return out.push(relative.replace(/\/$/, "")), out;
  for (const name of readdirSync(full).sort()) {
    if (SKIP.has(name)) continue;
    const child = `${relative.replace(/\/$/, "")}/${name}`;
    if (statSync(join(ROOT, child)).isDirectory()) walk(child, out);
    else out.push(child);
  }
  return out;
}

/**
 * @param {string} text
 * @param {Record<string, string>} fields
 * @param {string} where
 */
export function fill(text, fields, where) {
  const filled = text.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => {
    if (!Object.hasOwn(fields, key)) throw new SiteError(`${where} uses an unknown field: ${match}`);
    return fields[key];
  });
  return filled;
}

const paletteCell = (/** @type {Facts["tokens"]} */ tokens) => {
  const row = (/** @type {Facts["tokens"]["light"]} */ mode) => /** @type {const} */ (["page", "surface", "line", "quiet", "text", "accent"]).map((role) => `${role} \`${mode[role]}\``).join(", ");
  return `${row(tokens.light)}; in dark mode ${row(tokens.dark)}`;
};

/**
 * The fields each template may use. `example` is true only for the workshop's own example site.
 * @param {Facts} facts
 * @param {boolean} example
 * @returns {Record<string, string>}
 */
export function fields(facts, example) {
  const { name, one_line: oneLine, status_line: statusLine, publisher } = facts.product;
  const email = facts.contact.support_email;
  // Data the app keeps on the device and never sends is not collected, so the draft names it apart.
  const collected = facts.privacy.collected.filter((item) => !item.device_only);
  const onDevice = facts.privacy.collected.filter((item) => item.device_only);
  const stays = onDevice.length
    ? `\n\nStays on the device, is never sent to us or anyone else, and so is not collected: ${onDevice.map((item) => item.label).join(", ")}.`
    : "";
  const yes = (/** @type {boolean} */ flag) => (flag ? "yes" : "no");
  return {
    NAME: name,
    APP_NAME: name,
    TITLE: example ? "the example site" : `the site for ${name}`,
    INTRO: example
      ? 'The example is a placeholder. It describes web-workshop itself, so every fact on it is true. Replace each section with your own site\'s answer, and keep the section headings: the canon test reads the Palette row and the "Words it never uses" line.'
      : 'This canon starts with the workshop\'s defaults, and the pages start as the workshop\'s example. Replace each section with this site\'s answer, and keep the section headings: the canon test reads the Palette row and the "Words it never uses" line.',
    WHAT: example
      ? "The example site for web-workshop, a starting point for small, quiet sites. It shows the parts a site made from it gets: a canon, a hero demo, tabs, notes, a support page, a privacy page and a not-found page. Its look is monochrome, the system face, bold titles, generous space, and one object at a time."
      : `The site for ${name}.${oneLine ? ` ${oneLine}` : ""} Its look starts as the workshop's: the system face, bold titles, generous space, and one object at a time.`,
    PALETTE: paletteCell(facts.tokens),
    ONE_LINE: oneLine || "[one sentence that says what the product is]",
    STATUS_LINE: statusLine,
    WORLD_STATE: facts.site.world ? "It is on here, so its rules and budgets apply." : "It is off here, so nothing from it ships.",
    MASCOT_STATE: facts.site.mascot ? "Dew is on here." : "Dew is off here, so its code does not ship.",
    TERMS_NOTE: facts.legal_pages.includes("terms") ? ", and of the terms of use, which a subscription app needs" : "",
    PUBLISHER: publisher || "[legal name of the individual or organization shown as seller]",
    STORE_PUBLISHER: publisher || "[Publisher name as shown in the App Store]",
    CONTACT: email || "[privacy email or form]",
    SUPPORT_CONTACT: email || "[email address or web form that you read]",
    COLLECTED: collected.length
      ? collected.map((item) => `- **${item.label}.** Linked to you: ${yes(item.linked)}. Used to track you: ${yes(item.tracking)}.`).join("\n") +
        "\n\n[For each item, say whether it stays on the device.]" + stays
      : `${name} collects no data. [This is what product.json declares. Confirm it against the app. If the app collects anything, declare it under data in product.json first.]` + stays,
    PURPOSES: collected.length
      ? collected.map((item) => `- ${item.label}: ${item.purposes.join(", ").toLowerCase()}.`).join("\n") +
        "\n\n[Say each purpose in your own words. Do not list a purpose you do not have.]"
      : "[Nothing is collected, so there is no purpose to list. Remove this section, or say so plainly.]",
    RECIPIENTS: facts.privacy.third_parties.map((party) => `- ${party.name} (${party.url}): [what data it gets, why, and a link to its policy].\n`).join(""),
  };
}

/**
 * Build every file. `inputs` is { product, plan }, or null for the workshop's own example.
 * @param {Inputs | null} inputs
 */
export function build(inputs) {
  const facts = inputs ? buildFacts(inputs.product, inputs.plan) : EXAMPLE;
  const values = fields(facts, !inputs);
  /** @type {Map<string, SiteFile>} */
  const files = new Map();
  const put = (/** @type {string} */ path, /** @type {string | Buffer} */ data, /** @type {boolean} */ once, mode = 0o644) =>
    files.set(path, { data: Buffer.from(data), mode, once });

  for (const [owner, once] of /** @type {const} */ ([["workshop", false], ["site", true]])) {
    for (const owned of OWNERS[owner].paths) {
      for (const path of walk(owned)) {
        if (OWNERS.facts.paths.includes(path)) continue;
        put(path, readFileSync(join(ROOT, path)), once, statSync(join(ROOT, path)).mode & 0o777);
      }
    }
  }
  for (const [path, text] of Object.entries(renderFacts(facts))) put(path, text, false);
  for (const [path, rule] of Object.entries(OWNERS.rendered.paths)) {
    if (rule.page && !facts.legal_pages.includes(rule.page)) continue;
    put(path, fill(readFileSync(join(ROOT, rule.template), "utf8"), values, rule.template), rule.once);
  }
  if (inputs) {
    const example = Object.fromEntries(OWNERS.placeholders.paths.map((path) => [path, createHash("sha256").update(/** @type {SiteFile} */ (files.get(path)).data).digest("hex")]));
    put(PLACEHOLDERS, JSON.stringify(example, null, 2) + "\n", true);
    put(SPEC, JSON.stringify(inputs.product, null, 2) + "\n", false);
    put(PLAN, JSON.stringify(inputs.plan, null, 2) + "\n", false);
  }
  return files;
}
