// Every file of one site, built in memory from the workshop's own files, the templates, and the facts.
// Returns Map<path, { data: Buffer, mode: number, once: boolean }>. `once` marks a file the site
// owns after generation. The same inputs give the same map.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { buildFacts, DEFAULT_TOKENS, EXAMPLE, PLAN, renderFacts, SPEC } from "../../scripts/facts.mjs";
import { PLACEHOLDERS } from "../../scripts/publish.mjs";
import { readJson, ROOT, SiteError } from "./inputs.mjs";

export const OWNERS = readJson(join(ROOT, "tooling/site-files.json"));
const SKIP = new Set(["node_modules", "dist", ".astro", "test-results", "shots", ".git", ".DS_Store"]);

const under = (paths, path) => paths.some((owned) => (owned.endsWith("/") ? path.startsWith(owned) : path === owned));

/** Which list in site-files.json owns a path of this repository, or null. */
export function ownerOf(path) {
  const owners = ["workshop", "site", "facts", "internal"].filter((name) => under(OWNERS[name].paths, path));
  return owners.length === 1 ? owners[0] : null;
}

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

export function fill(text, fields, where) {
  const filled = text.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => {
    if (!Object.hasOwn(fields, key)) throw new SiteError(`${where} uses an unknown field: ${match}`);
    return fields[key];
  });
  return filled;
}

const paletteCell = (tokens) => {
  const row = (mode) => ["page", "surface", "line", "quiet", "text", "accent"].map((role) => `${role} \`${mode[role]}\``).join(", ");
  return `${row(tokens.light)}; in dark mode ${row(tokens.dark)}`;
};

/** The fields each template may use. `example` is true only for the workshop's own example site. */
export function fields(facts, example) {
  const { name, one_line: oneLine, status_line: statusLine, publisher } = facts.product;
  const ownColors = JSON.stringify(facts.tokens) !== JSON.stringify(DEFAULT_TOKENS);
  const email = facts.contact.support_email;
  const collected = facts.privacy.collected;
  const yes = (flag) => (flag ? "yes" : "no");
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
    STARTER_PALETTE_ROW: ownColors
      ? `| Starter palette | ${paletteCell(DEFAULT_TOKENS)} | the starter's hero demo, mark, favicon and theme color are still in the workshop's colors. Redraw them in this site's palette, then delete this row |\n`
      : "",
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
        "\n\n[For each item, say whether it stays on the device.]"
      : `${name} collects no data. [This is what product.json declares. Confirm it against the app. If the app collects anything, declare it under data in product.json first.]`,
    PURPOSES: collected.length
      ? collected.map((item) => `- ${item.label}: ${item.purposes.join(", ").toLowerCase()}.`).join("\n") +
        "\n\n[Say each purpose in your own words. Do not list a purpose you do not have.]"
      : "[Nothing is collected, so there is no purpose to list. Remove this section, or say so plainly.]",
    RECIPIENTS: facts.privacy.third_parties.map((party) => `- ${party.name} (${party.url}): [what data it gets, why, and a link to its policy].\n`).join(""),
  };
}

/** Build every file. `inputs` is { product, plan }, or null for the workshop's own example. */
export function build(inputs) {
  const facts = inputs ? buildFacts(inputs.product, inputs.plan) : EXAMPLE;
  const values = fields(facts, !inputs);
  const files = new Map();
  const put = (path, data, once, mode = 0o644) => files.set(path, { data: Buffer.from(data), mode, once });

  for (const [owner, once] of [["workshop", false], ["site", true]]) {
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
    const example = Object.fromEntries(OWNERS.placeholders.paths.map((path) => [path, createHash("sha256").update(files.get(path).data).digest("hex")]));
    put(PLACEHOLDERS, JSON.stringify(example, null, 2) + "\n", true);
    put(SPEC, JSON.stringify(inputs.product, null, 2) + "\n", false);
    put(PLAN, JSON.stringify(inputs.plan, null, 2) + "\n", false);
  }
  return files;
}
