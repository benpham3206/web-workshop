// A site made with no app: which plan fields a site reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import ts from "typescript";
import { buildFacts } from "../../scripts/facts.mjs";
import { readJson, ROOT } from "../lib/inputs.mjs";
import { SITE_FIELDS } from "../lib/site-plan.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */

const EVERY_FIELD = join(ROOT, "tooling/tests/fixtures/every-field");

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
