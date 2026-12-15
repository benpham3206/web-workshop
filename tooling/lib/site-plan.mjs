// A site with no app: the plan the site writes from product.json when app-workshop wrote none.
//
// A site reads a few fields of a plan. SITE_FIELDS lists them, and tooling/tests/site-only.test.mjs
// holds the list to the code that reads them. A plan written here holds those fields and the mark
// `written_by`. Each field is held to the rule a plan from app-workshop is held to, because
// sitePlanSchema takes its rules from vendor/app-workshop/plan.schema.json.
//
// A site alone knows only what product.json says. Where a page would have to guess a fact, needsApp
// names the fact, and the caller refuses the product. The pages always say what the app collects,
// which sensors it reads, and its status, so product.json has to state all three.
import { digest } from "../../scripts/facts.mjs";

/** @import { Plan } from "../../scripts/facts.mjs" */
/** @import { Facts } from "../../src/lib/facts.ts" */
/** @import { Schema } from "./schema.mjs" */

/** Every field of a plan the site reads. A path ending at an object takes the whole object. */
export const SITE_FIELDS = [
  "template_version",
  "product_digest",
  "product.name",
  "product.slug",
  "product.one_line",
  "product.status",
  "product.publisher",
  "links",
  "contact",
  "platforms[].id",
  "platforms[].name",
  "sensors[].id",
  "sensors[].name",
  "sensors[].purpose",
  "tokens",
  "site.world",
  "site.home",
  "privacy.collected[].type",
  "privacy.collected[].label",
  "privacy.collected[].purposes[].label",
  "privacy.collected[].linked",
  "privacy.collected[].tracking",
  "privacy.collected[].device_only",
  "privacy.third_parties[].name",
  "privacy.third_parties[].url",
  "privacy.tracking",
  "legal_pages[].page",
];

/** The mark on a plan the site wrote. A plan from app-workshop has no `written_by`. */
export const SITE_WRITER = "web-workshop";

/** @param {unknown} plan */
export const isSitePlan = (plan) => /** @type {{ written_by?: unknown } | null | undefined} */ (plan)?.written_by === SITE_WRITER;

/** A field of the list and the fields under it. A field with no field under it is taken whole.
    @typedef {Map<string, Tree>} Tree */

/**
 * The rules of a plan the site wrote: for each listed field the vendored plan schema's own rule,
 * and the mark. Any other key is refused.
 * @param {Schema} schema vendor/app-workshop/plan.schema.json
 * @returns {Schema}
 */
export function sitePlanSchema(schema) {
  /** @type {Tree} */
  const tree = new Map();
  for (const path of SITE_FIELDS) {
    let node = tree;
    for (const key of path.replaceAll("[]", ".[]").split(".")) {
      const next = node.get(key) ?? new Map();
      node.set(key, next);
      node = next;
    }
  }
  /** @type {(rule: Schema, node: Tree, path: string) => Schema} */
  const pick = (rule, node, path) => {
    if (!node.size) return rule;
    const items = node.get("[]");
    if (items) {
      if (!rule.items) throw new Error(`${path} is listed as a list, and the plan schema has no items for it`);
      return { ...rule, items: pick(rule.items, items, `${path}[]`) };
    }
    const properties = Object.fromEntries([...node].map(([key, child]) => {
      const inner = rule.properties?.[key];
      if (!inner) throw new Error(`${path}${path ? "." : ""}${key} is listed, and the plan schema has no such field`);
      return [key, pick(inner, child, `${path}${path ? "." : ""}${key}`)];
    }));
    return { ...rule, properties, required: (rule.required ?? []).filter((key) => node.has(key)), additionalProperties: false };
  };
  const site = pick(schema, tree, "");
  return { ...site, required: [...(site.required ?? []), "written_by"], properties: { ...site.properties, written_by: { const: SITE_WRITER } } };
}

/**
 * What a site alone reads from product.json. vendor/app-workshop/product.schema.json holds the whole shape.
 * @typedef {object} SiteProduct
 * @property {number} schema_version
 * @property {string} identity
 * @property {{ name: string, slug: string, one_line?: string, status?: Plan["product"]["status"], publisher?: string }} product
 * @property {string[]} platforms
 * @property {string[]} modules
 * @property {Record<string, string>} [options]
 * @property {Record<string, string>} [sensors]
 * @property {unknown[]} [data]
 * @property {object} [design]
 * @property {Facts["tokens"]} [tokens]
 * @property {Facts["links"]} [links]
 * @property {Facts["contact"]} [contact]
 * @property {{ world?: boolean, home?: "page" | "place" }} [site]
 */

/** The top-level fields of product.json a site alone understands. data, sensors, modules, design, and site
    also have rules of their own in needsApp. Any other field that is present and not empty is refused, so a
    field the product schema gains later is refused until someone decides here what a site alone does with it. */
export const SITE_SPEC_FIELDS = [
  "schema_version", "identity", "product", "platforms", "modules", "data", "sensors", "design", "tokens", "links", "contact", "site",
];

/** What to do about a field a site alone does not understand, where more than the general words help. */
export const REFUSED_WITH = /** @type {Record<string, string>} */ ({
  options: "options picks a provider for a module, and only app-workshop's plan reads it.",
  first_run: "first_run asks questions in the app, and only app-workshop's plan says where an answer goes. Remove first_run to make a site alone.",
  philosophy: "philosophy is read by app-workshop, which quotes it in each design choice. A site alone does not use it. Remove it from product.json.",
  checks_off: "checks_off is read by app-workshop, which holds the app's code to Apple's rules. A site alone has no app code. Remove it, and turn a site check off under site.checks_off.",
  sketch: "sketch is read by app-workshop's Sketch reader, which writes it. A site alone takes its colors from tokens. Remove it from product.json.",
});

/** The modules that are part of the site itself. Every other module is a part of an app. */
export const SITE_MODULES = ["mascot"];

/** Apple's name for each platform the product schema allows. */
export const PLATFORM_NAMES = /** @type {Record<string, string>} */ ({ ios: "iOS", ipados: "iPadOS", macos: "macOS", watchos: "watchOS", visionos: "visionOS" });

/** A field with nothing in it: absent, null, an empty string, list, or object.
    @param {unknown} value */
const isEmpty = (value) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) ? value.length === 0 : typeof value === "object" && Object.keys(value).length === 0);

/**
 * Every reason a site alone cannot be made from this product, each with what to do. The product
 * already holds its schema.
 *
 * A field of product.json that SITE_SPEC_FIELDS does not list and that holds something is refused. The
 * reverse, a list of the fields to refuse, would let a field the schema gains later through unseen.
 * @param {SiteProduct} product
 */
export function needsApp(product) {
  const parts = product.modules.filter((module) => !SITE_MODULES.includes(module));
  const unknown = Object.entries(product)
    .filter(([key, value]) => !SITE_SPEC_FIELDS.includes(key) && !isEmpty(value))
    .map(([key]) => REFUSED_WITH[key] ?? `${key} is read by app-workshop and not by a site alone, so a page could not say what it does. Remove it from product.json.`);
  const reasons = [
    !product.product.status && "Add product.status: in-development, testflight, or released. Each page states it.",
    !product.data && 'Add "data": [] if the app collects nothing. The privacy page states what the app collects.',
    product.data?.length && "data lists what the app collects, and only app-workshop's plan has the name of each type.",
    !product.sensors && 'Add "sensors": {} if the app reads no sensor. The pages state which sensors the app reads.',
    Object.keys(product.sensors ?? {}).length && "sensors turns sensors on, and only app-workshop's plan has the name of each.",
    parts.length && `modules names parts of an app (${parts.join(", ")}), and only app-workshop's plan says what each collects and which pages it owes. A site alone takes ${SITE_MODULES.join(", ")}.`,
    product.design && !product.tokens && "design picks a color and tokens is absent, and only app-workshop makes a palette from a design. Add tokens.",
    product.site?.home === "place" && !product.site.world && "site.home is place, and a place is drawn by the world. Set site.world to true.",
    ...unknown,
  ];
  return reasons.filter((reason) => typeof reason === "string");
}

/**
 * The plan for a product that needsApp passed. A fact product.json does not state is left empty.
 * @param {SiteProduct} product
 * @param {string} contract the app-workshop version whose plan schema this plan follows
 * @returns {Plan & { written_by: string }}
 */
export function sitePlan(product, contract) {
  const { name, slug, one_line = "", status, publisher = "" } = product.product;
  return {
    written_by: SITE_WRITER,
    template_version: contract,
    product_digest: digest(product),
    product: { name: name.trim(), slug, one_line, status: /** @type {Plan["product"]["status"]} */ (status), publisher },
    links: product.links ?? {},
    contact: product.contact ?? {},
    platforms: product.platforms.map((id) => ({ id, name: PLATFORM_NAMES[id] })),
    sensors: [],
    tokens: product.tokens ?? null,
    site: { world: product.site?.world ?? false, home: product.site?.home ?? "page" },
    privacy: { collected: [], third_parties: [], tracking: false },
    legal_pages: [{ page: "privacy" }, { page: "support" }],
  };
}
