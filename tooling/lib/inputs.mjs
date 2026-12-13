// Read and check the two inputs: the product spec and the app's resolved plan.
// Both are data. They are held to the schemas copied from app-workshop and never executed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { problems } from "./schema.mjs";
import { digest, PLAN, SPEC } from "../../scripts/facts.mjs";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const SCHEMAS = { [SPEC]: "vendor/app-workshop/product.schema.json", [PLAN]: "vendor/app-workshop/plan.schema.json" };

export class SiteError extends Error {}

export const readJson = (path, name = path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new SiteError(`Cannot read ${name}: ${error.message}`);
  }
};

const hold = (value, name) => {
  const found = problems(value, readJson(join(ROOT, SCHEMAS[name])));
  if (found.length) throw new SiteError(`${name}: ${found.join("; ")}`);
};

/** Check a spec and a plan, and that the plan was resolved from this spec. Returns both. */
export function checkInputs(product, plan) {
  hold(product, SPEC);
  hold(plan, PLAN);
  if (digest(product) !== plan.product_digest) {
    throw new SiteError(
      `${PLAN} was resolved from a different ${SPEC}. Run app-workshop's update on the app, then pass its ${SPEC} and resources/plan.json.`,
    );
  }
  return { product, plan };
}

export const loadInputs = (productPath, planPath) => checkInputs(readJson(productPath, SPEC), readJson(planPath, PLAN));
