// A site made with no app: which plan fields a site reads, and the plan the site writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import ts from "typescript";
import { buildFacts } from "../../scripts/facts.mjs";
import { checkInputs, readJson, resolveInputs, ROOT, SCHEMAS, SiteError } from "../lib/inputs.mjs";
import { problems } from "../lib/schema.mjs";
import { needsApp, PLATFORM_NAMES, SITE_FIELDS, SITE_WRITER, sitePlanSchema } from "../lib/site-plan.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */
/** @import { SiteProduct } from "../lib/site-plan.mjs" */
/** @import { Schema } from "../lib/schema.mjs" */

const EVERY_FIELD = join(ROOT, "tooling/tests/fixtures/every-field");
const SITE_ONLY = join(ROOT, "tooling/tests/fixtures/site-only");
/** @type {SiteProduct} */
const alone = readJson(join(SITE_ONLY, "product.json"));
/** The smallest product a site can be made from with no app: nothing optional. @type {SiteProduct} */
const smallest = {
  schema_version: 2,
  product: { name: "Small", slug: "small", status: "in-development" },
  identity: "calm-precise",
  platforms: ["ios", "macos"],
  modules: [],
  sensors: {},
  data: [],
};
/** @type {Schema} */
const planSchema = readJson(join(ROOT, SCHEMAS["plan.json"]));

const refuses = (/** @type {() => unknown} */ action, /** @type {string} */ expected) =>
  assert.throws(action, (error) => error instanceof SiteError && error.message.includes(expected));

const listed = (/** @type {string} */ path) => SITE_FIELDS.some((field) => field === path || field.startsWith(`${path}.`) || field.startsWith(`${path}[]`));

/** The paths of a value that are on no listed field, each at the first part that is not.
    @param {unknown} value @param {string} [path] @param {Set<string>} [found] */
function unlisted(value, path = "", found = new Set()) {
  if (SITE_FIELDS.includes(path) || value === null || typeof value !== "object") return [...found];
  if (Array.isArray(value)) value.forEach((item) => unlisted(item, `${path}[]`, found));
  else {
    for (const [key, item] of Object.entries(value)) {
      const next = path ? `${path}.${key}` : key;
      if (listed(next)) unlisted(item, next, found);
      else found.add(next);
    }
  }
  return [...found].sort();
}

/** A value with only its listed fields.
    @param {unknown} value @param {string} [path] @returns {unknown} */
function only(value, path = "") {
  if (SITE_FIELDS.includes(path) || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => only(item, `${path}[]`));
  return Object.fromEntries(Object.entries(value)
    .map(([key, item]) => [key, path ? `${path}.${key}` : key, item])
    .filter(([, next]) => listed(/** @type {string} */ (next)))
    .map(([key, next, item]) => [key, only(item, /** @type {string} */ (next))]));
}

/**
 * The property paths that `work` reads from a value. An array index is written `[]`. A path that
 * another path continues is left out, so what remains is what the code took from the value.
 * @template {object} T
 * @param {T} value
 * @param {(spied: T) => unknown} work
 */
function reads(value, work) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {(target: unknown, path: string) => unknown} */
  const spy = (target, path) => {
    if (target === null || typeof target !== "object") return target;
    return new Proxy(target, {
      get(object, key, receiver) {
        const inner = Reflect.get(object, key, receiver);
        if (typeof key === "symbol" || key in Object.prototype) return inner;
        if (Array.isArray(object)) return /^\d+$/.test(key) ? spy(inner, `${path}[]`) : inner;
        const next = path ? `${path}.${key}` : key;
        seen.add(next);
        return spy(inner, next);
      },
    });
  };
  work(/** @type {T} */ (spy(value, "")));
  return [...seen].filter((path) => ![...seen].some((other) => other.startsWith(`${path}.`) || other.startsWith(`${path}[]`))).sort();
}

/** The fields of the `Plan` type in scripts/facts.mjs, which `make types` holds every read to. */
function declaredFields() {
  const file = join(ROOT, "scripts/facts.mjs");
  const program = ts.createProgram([file], {
    allowJs: true, checkJs: true, noEmit: true, strict: true,
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  const plan = module && checker.getExportsOfModule(module).find((symbol) => symbol.name === "Plan");
  assert.ok(plan, "scripts/facts.mjs declares no Plan type");
  /** @type {string[]} */
  const found = [];
  /** @type {(type: ts.Type, path: string) => void} */
  const walk = (type, path) => {
    if (SITE_FIELDS.includes(path)) return void found.push(path);
    const real = checker.getNonNullableType(type);
    if (checker.isArrayType(real)) return walk(checker.getTypeArguments(/** @type {ts.TypeReference} */ (real))[0], `${path}[]`);
    if (!(real.flags & ts.TypeFlags.Object)) return void found.push(path);
    for (const property of checker.getPropertiesOfType(real)) walk(checker.getTypeOfSymbol(property), path ? `${path}.${property.name}` : property.name);
  };
  walk(checker.getDeclaredTypeOfSymbol(plan), "");
  return found.sort();
}

test("the plan fields a site reads are the listed ones", () => {
  /** @type {Product} */
  const product = readJson(join(EVERY_FIELD, "product.json"));
  /** @type {Plan} */
  const plan = readJson(join(EVERY_FIELD, "plan.json"));
  // A plan with no palette, and a platform the workshop has no device name for, take the other branches.
  const other = { ...plan, tokens: null, platforms: [...plan.platforms, { id: "other-os", name: "Other OS" }] };
  const read = new Set([plan, other].flatMap((given) => reads(given, (spied) => buildFacts(product, spied))));
  const list = [...SITE_FIELDS].sort();
  assert.deepEqual([...read].sort(), list, "the code that builds the facts reads another set of fields");
  assert.deepEqual(declaredFields(), list, "the Plan type in scripts/facts.mjs names another set of fields");
});

test("the plan a site writes holds only listed fields and its mark, each under the app plan's own rule", () => {
  const { plan } = resolveInputs(alone);
  assert.deepEqual(unlisted(plan), ["written_by"]);
  assert.deepEqual(problems(plan, sitePlanSchema(planSchema)), []);
  // It is not an app's plan, and the app plan's schema says so.
  assert.ok(problems(plan, planSchema).some((line) => line.includes("unknown key: written_by")));
  const refused = (/** @type {object} */ change, /** @type {string} */ expected) =>
    refuses(() => checkInputs(alone, { ...plan, ...change }), expected);
  refused({ product: { ...plan.product, status: "soon" } }, "product.status must be one of");
  refused({ platforms: [{ id: "IOS", name: "iOS" }] }, "platforms[0].id does not match");
  refused({ template_version: "next" }, "template_version does not match");
  refused({ identity: { id: "calm-precise" } }, "unknown key: identity");
  refused({ product_digest: "0".repeat(64) }, "plan.json was written from another product.json");
  // The same rules accept the listed fields of a plan app-workshop wrote.
  const app = readJson(join(EVERY_FIELD, "plan.json"));
  assert.deepEqual(problems({ .../** @type {object} */ (only(app)), written_by: SITE_WRITER }, sitePlanSchema(planSchema)), []);
  // Each platform the product schema allows has its name.
  const allowed = readJson(join(ROOT, SCHEMAS["product.json"])).properties.platforms.items.enum;
  assert.deepEqual(Object.keys(PLATFORM_NAMES).sort(), [...allowed].sort());
});

test("a fact the pages always state is never guessed: the product is refused with what to do", () => {
  const without = (/** @type {keyof SiteProduct} */ key) => Object.fromEntries(Object.entries(smallest).filter(([name]) => name !== key));
  /** @type {[object, string][]} */
  const cases = [
    [{ ...smallest, product: { name: "Small", slug: "small" } }, "Add product.status"],
    [without("data"), 'Add "data": []'],
    [{ ...smallest, data: [{ type: "email-address", purposes: ["app-functionality"], linked: true, tracking: false }] }, "data lists what the app collects"],
    [without("sensors"), 'Add "sensors": {}'],
    [{ ...smallest, sensors: { camera: "Takes the photo you attach." } }, "sensors turns sensors on"],
    [{ ...smallest, modules: ["commerce"] }, "modules names parts of an app (commerce)"],
    [{ ...smallest, options: { commerce: "revenuecat" } }, "options picks a provider"],
    [{ ...smallest, design: readJson(join(EVERY_FIELD, "product.json")).design }, "design picks a color and tokens is absent"],
    [{ ...smallest, site: { home: "place" } }, "Set site.world to true"],
  ];
  assert.deepEqual(needsApp(smallest), []);
  for (const [product, reason] of cases) {
    refuses(() => resolveInputs(product), reason);
  }
  // The product schema still comes first, so a wrong product is named as one.
  refuses(() => resolveInputs({ ...smallest, platforms: [] }), "platforms needs at least 1 item");
  // The mascot is part of the site.
  assert.deepEqual(needsApp({ ...smallest, modules: ["mascot"] }), []);
});
