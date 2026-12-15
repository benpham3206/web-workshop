// Read and check the two inputs: the product spec and the app's resolved plan.
// Both are data. They are held to the schemas copied from app-workshop and never executed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { problems } from "./schema.mjs";
import { digest, PLAN, SPEC } from "../../scripts/facts.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */
/** @typedef {{ product: Product, plan: Plan }} Inputs a spec and the plan resolved from it, both held to their schemas */

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** @type {Record<string, string>} */
export const SCHEMAS = { [SPEC]: "vendor/app-workshop/product.schema.json", [PLAN]: "vendor/app-workshop/plan.schema.json" };

export class SiteError extends Error {}

/**
 * @param {string} path
 * @param {string} [name] what to call the file when it cannot be read
 */
export const readJson = (path, name = path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new SiteError(`Cannot read ${name}: ${/** @type {Error} */ (error).message}`);
  }
};

const LOCK = "vendor/app-workshop/LOCK.json";
const parts = (/** @type {string} */ version) => version.split(".").map(Number);
const older = (/** @type {string} */ a, /** @type {string} */ b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};

/**
 * When the plan and the schemas come from different app-workshop versions, say which side to renew.
 * @param {unknown} plan not yet held to its schema
 */
function versionAdvice(plan) {
  const wrote = /** @type {{ template_version?: unknown } | null | undefined} */ (plan)?.template_version;
  const reads = readJson(join(ROOT, LOCK)).template_version;
  if (typeof wrote !== "string" || !/^\d+\.\d+\.\d+$/.test(wrote) || wrote === reads) return "";
  const fix = older(wrote, reads)
    ? `Run app-workshop's update on the app, then pass its ${SPEC} and resources/plan.json.`
    : "Take new copies of its schemas with make vendor APP=path.";
  return ` ${PLAN} was written by app-workshop ${wrote}, and this workshop reads ${reads}. ${fix}`;
}

const hold = (/** @type {unknown} */ value, /** @type {string} */ name, /** @type {string} */ advice) => {
  const found = problems(value, readJson(join(ROOT, SCHEMAS[name])));
  if (found.length) throw new SiteError(`${name}: ${found.join("; ")}.${advice}`);
};

/**
 * Check a spec and a plan, and that the plan was resolved from this spec. Returns both.
 * @param {unknown} product
 * @param {unknown} plan
 * @returns {Inputs}
 */
export function checkInputs(product, plan) {
  const advice = versionAdvice(plan);
  hold(product, SPEC, advice);
  hold(plan, PLAN, advice);
  // Both hold their schema now, so each has the shape the workshop reads.
  const held = /** @type {Inputs} */ ({ product, plan });
  if (digest(held.product) !== held.plan.product_digest) {
    throw new SiteError(
      `${PLAN} was resolved from a different ${SPEC}. Run app-workshop's update on the app, then pass its ${SPEC} and resources/plan.json.`,
    );
  }
  return held;
}

export const loadInputs = (/** @type {string} */ productPath, /** @type {string} */ planPath) => checkInputs(readJson(productPath, SPEC), readJson(planPath, PLAN));
