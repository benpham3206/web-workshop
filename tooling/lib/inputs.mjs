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

const LOCK = "vendor/app-workshop/LOCK.json";
const parts = (version) => version.split(".").map(Number);
const older = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};

/** When the plan and the schemas come from different app-workshop versions, say which side to renew. */
function versionAdvice(plan) {
  const wrote = plan?.template_version;
  const reads = readJson(join(ROOT, LOCK)).template_version;
  if (typeof wrote !== "string" || !/^\d+\.\d+\.\d+$/.test(wrote) || wrote === reads) return "";
  const fix = older(wrote, reads)
    ? `Run app-workshop's update on the app, then pass its ${SPEC} and resources/plan.json.`
    : "Take new copies of its schemas with make vendor APP=path.";
  return ` ${PLAN} was written by app-workshop ${wrote}, and this workshop reads ${reads}. ${fix}`;
}

const hold = (value, name, advice) => {
  const found = problems(value, readJson(join(ROOT, SCHEMAS[name])));
  if (found.length) throw new SiteError(`${name}: ${found.join("; ")}.${advice}`);
};

/** Check a spec and a plan, and that the plan was resolved from this spec. Returns both. */
export function checkInputs(product, plan) {
  const advice = versionAdvice(plan);
  hold(product, SPEC, advice);
  hold(plan, PLAN, advice);
  if (digest(product) !== plan.product_digest) {
    throw new SiteError(
      `${PLAN} was resolved from a different ${SPEC}. Run app-workshop's update on the app, then pass its ${SPEC} and resources/plan.json.`,
    );
  }
  return { product, plan };
}

export const loadInputs = (productPath, planPath) => checkInputs(readJson(productPath, SPEC), readJson(planPath, PLAN));
