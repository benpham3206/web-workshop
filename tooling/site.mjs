#!/usr/bin/env node
// web-workshop's command line: check a product spec and its plan, generate a site from them,
// adopt an existing site, and update a site without touching its edits.
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { appPlanIn, loadInputs, SiteError } from "./lib/inputs.mjs";
import { adopt, generate, update } from "./lib/manifest.mjs";
import { isSitePlan } from "./lib/site-plan.mjs";
import { FactsError } from "../scripts/facts.mjs";

const USAGE = `Usage:
  site.mjs validate --product product.json [--plan plan.json]
  site.mjs generate --product product.json [--plan plan.json] --output folder
  site.mjs adopt    --product product.json [--plan plan.json] --project folder
  site.mjs update   --project folder [--product product.json [--plan plan.json]] [--apply]

product.json says what the product is. app-workshop generates the app from the same file.
plan.json is the app's resources/plan.json, or the output of app-workshop's \`scaffold.py plan\`.
With no --plan, app-workshop's plan beside product.json or in the site is used. Where there is
none, the site writes its own from product.json.`;

/**
 * The inputs for a command: with the plan named, or else app-workshop's plan beside product.json or
 * in the site, or else the plan the site writes. Says which one was used.
 * @param {string} productPath
 * @param {string | undefined} planPath
 * @param {string} [project] the site the command reads
 */
function inputsFor(productPath, planPath, project) {
  const found = planPath ?? appPlanIn(dirname(productPath)) ?? (project === undefined ? undefined : appPlanIn(project));
  const inputs = loadInputs(productPath, found);
  if (!isSitePlan(inputs.plan)) console.log(`Plan: app-workshop's, from ${found}`);
  else if (found) console.log(`Plan: one a site wrote, from ${found}`);
  else console.log(`Plan: written by this site from ${productPath}. No app-workshop plan was found.`);
  return inputs;
}

/**
 * An input edited after the files that follow from it were on their way leaves a site that does not agree with
 * itself, as an edit made right after the run would. The run says so and fails, so nobody builds on it.
 * @param {string} command @param {string[]} late
 */
function stopIfLate(command, late) {
  if (late.length) throw new SiteError(`${late.join(" and ")} changed while ${command} ran. The other files follow from the version before that edit. Run update, so they follow from the new one.`);
}

function main(/** @type {string[]} */ argv) {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: { product: { type: "string" }, plan: { type: "string" }, output: { type: "string" }, project: { type: "string" }, apply: { type: "boolean", default: false } },
  });
  /** The value of each option named, or a refusal that names the first one missing. */
  const need = (/** @type {("product" | "plan" | "output" | "project")[]} */ ...names) =>
    names.map((name) => {
      const value = values[name];
      if (!value) throw new SiteError(`${command} needs --${name}\n\n${USAGE}`);
      return value;
    });
  if (command === "validate") {
    const [productPath] = need("product");
    const { product } = inputsFor(productPath, values.plan);
    console.log(`Valid inputs: ${product.product.slug}`);
  } else if (command === "generate") {
    const [productPath, output] = need("product", "output");
    generate(inputsFor(productPath, values.plan), output);
    console.log(`Generated ${output}`);
  } else if (command === "adopt") {
    const [productPath, project] = need("product", "project");
    const result = adopt(inputsFor(productPath, values.plan, project), project);
    console.log(`Adopted ${project}: wrote ${result.written.length} file(s), kept ${result.kept.length} of the site's own.`);
    for (const path of result.differs) console.log(`differs   ${path}`);
    if (result.differs.length) console.log("A file that differs was left alone. Update reports it until you delete it or keep it as yours.");
    stopIfLate(command, result.late);
  } else if (command === "update") {
    const [project] = need("project");
    if (values.plan && !values.product) throw new SiteError("update takes --plan only with --product");
    const given = values.product ? inputsFor(values.product, values.plan, project) : null;
    const plan = update(project, { apply: values.apply, given });
    if (plan.resumed) console.log("The last update stopped between product.json and plan.json. This one finishes it, from the two it was given.");
    if (plan.facts_changed) console.log("The product spec changed since the last update.");
    for (const kind of /** @type {const} */ (["add", "update", "conflict", "retired"])) for (const path of plan[kind]) console.log(`${kind.padEnd(9)} ${path}`);
    for (const diff of plan.diffs) console.log(`\n--- site/${diff.path}\n${diff.site}\n+++ workshop/${diff.path}\n${diff.workshop}`);
    console.log(`${values.apply ? "Applied" : "Would apply"} ${plan.add.length + plan.update.length} change(s); ` +
      `${plan.conflict.length} conflict(s) left for review; retired files are never deleted.`);
    stopIfLate(command, plan.late);
  } else {
    throw new SiteError(USAGE);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
  if (!(error instanceof SiteError || error instanceof FactsError || code === "ERR_PARSE_ARGS_UNKNOWN_OPTION")) throw error;
  console.error(`Error: ${message}`);
  process.exit(1);
}
