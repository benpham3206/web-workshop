// Read and check the two inputs: the product spec and a plan. The plan is the app's resolved plan,
// or, where there is none, the plan the site writes from the spec (site-plan.mjs). Both are data.
// They are held to the schemas copied from app-workshop and never executed.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { problems } from "./schema.mjs";
import { digest, PLAN, SPEC } from "../../scripts/facts.mjs";
import { isSitePlan, needsApp, sitePlan, sitePlanSchema } from "./site-plan.mjs";

/** @import { Plan, Product } from "../../scripts/facts.mjs" */
/** @import { Schema } from "./schema.mjs" */
/** @import { SiteProduct } from "./site-plan.mjs" */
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

const schemaOf = (/** @type {string} */ name) => /** @type {Schema} */ (readJson(join(ROOT, SCHEMAS[name])));
const hold = (/** @type {unknown} */ value, /** @type {string} */ name, /** @type {string} */ advice, schema = schemaOf(name)) => {
  const found = problems(value, schema);
  if (found.length) throw new SiteError(`${name}: ${found.join("; ")}.${advice}`);
};

/**
 * Check a spec and a plan, and that the plan was resolved from this spec. Returns both.
 * A plan the site wrote is held to the listed fields of the same schema.
 * @param {unknown} product
 * @param {unknown} plan
 * @returns {Inputs}
 */
export function checkInputs(product, plan) {
  const site = isSitePlan(plan);
  // The advice says which side to renew, and a plan the site wrote has no app to renew.
  const advice = site ? "" : versionAdvice(plan);
  hold(product, SPEC, advice);
  hold(plan, PLAN, advice, site ? sitePlanSchema(schemaOf(PLAN)) : undefined);
  // Both hold their schema now, so each has the shape the workshop reads.
  const held = /** @type {Inputs} */ ({ product, plan });
  if (digest(held.product) !== held.plan.product_digest) {
    throw new SiteError(
      site
        ? `${PLAN} was written from another ${SPEC}. Run update on the site with no --plan, and it is written again.`
        : `${PLAN} was resolved from a different ${SPEC}. Run app-workshop's update on the app, then pass its ${SPEC} and resources/plan.json.`,
    );
  }
  return held;
}

/**
 * The inputs of a site with no app-workshop plan: the spec, and the plan the site writes from it.
 * A spec that leaves out a fact every page states is refused with what to do.
 * @param {unknown} product
 * @returns {Inputs}
 */
export function resolveInputs(product) {
  hold(product, SPEC, "");
  const held = /** @type {SiteProduct} */ (product);
  const reasons = needsApp(held);
  if (reasons.length) {
    throw new SiteError(
      `There is no app-workshop plan, and ${SPEC} does not give a site everything its pages state.\n` +
        reasons.map((reason) => `- ${reason}`).join("\n") +
        "\nOr resolve the app's plan with app-workshop and pass it with --plan.",
    );
  }
  return checkInputs(product, sitePlan(held, readJson(join(ROOT, LOCK)).template_version));
}

/**
 * app-workshop's plan in a folder, where there is one: resources/plan.json in an app, or plan.json
 * beside product.json. A plan a site wrote is not one.
 * @param {string} folder
 * @returns {string | undefined}
 */
export const appPlanIn = (folder) =>
  [join(folder, "resources", PLAN), join(folder, PLAN)].find((path) => existsSync(path) && !isSitePlan(readJson(path, PLAN)));

/**
 * The inputs for a product.json: with the plan named, or else with app-workshop's plan beside it,
 * or else with the plan the site writes.
 * @param {string} productPath
 * @param {string} [planPath]
 */
export function loadInputs(productPath, planPath = appPlanIn(dirname(productPath))) {
  const product = readJson(productPath, SPEC);
  return planPath ? checkInputs(product, readJson(planPath, PLAN)) : resolveInputs(product);
}
