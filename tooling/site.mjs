#!/usr/bin/env node
// web-workshop's command line: check a product spec and plan, generate a site from them,
// adopt an existing site, and update a site without touching its edits.
import { parseArgs } from "node:util";
import { loadInputs, SiteError } from "./lib/inputs.mjs";
import { adopt, generate, update } from "./lib/manifest.mjs";
import { FactsError } from "../scripts/facts.mjs";

const USAGE = `Usage:
  site.mjs validate --product product.json --plan plan.json
  site.mjs generate --product product.json --plan plan.json --output folder
  site.mjs adopt    --product product.json --plan plan.json --project folder
  site.mjs update   --project folder [--product product.json --plan plan.json] [--apply]

product.json is the file app-workshop generates the app from.
plan.json is the app's resources/plan.json, or the output of app-workshop's \`scaffold.py plan\`.`;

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
    const [productPath, planPath] = need("product", "plan");
    const { product } = loadInputs(productPath, planPath);
    console.log(`Valid inputs: ${product.product.slug}`);
  } else if (command === "generate") {
    const [productPath, planPath, output] = need("product", "plan", "output");
    generate(loadInputs(productPath, planPath), output);
    console.log(`Generated ${output}`);
  } else if (command === "adopt") {
    const [productPath, planPath, project] = need("product", "plan", "project");
    const result = adopt(loadInputs(productPath, planPath), project);
    console.log(`Adopted ${project}: wrote ${result.written.length} file(s), kept ${result.kept.length} of the site's own.`);
    for (const path of result.differs) console.log(`differs   ${path}`);
    if (result.differs.length) console.log("A file that differs was left alone. Update reports it until you delete it or keep it as yours.");
  } else if (command === "update") {
    const [project] = need("project");
    if (Boolean(values.product) !== Boolean(values.plan)) throw new SiteError("update takes --product and --plan together, or neither");
    const given = values.product && values.plan ? loadInputs(values.product, values.plan) : null;
    const plan = update(project, { apply: values.apply, given });
    if (plan.facts_changed) console.log("The product spec changed since the last update.");
    for (const kind of /** @type {const} */ (["add", "update", "conflict", "retired"])) for (const path of plan[kind]) console.log(`${kind.padEnd(9)} ${path}`);
    for (const diff of plan.diffs) console.log(`\n--- site/${diff.path}\n${diff.site}\n+++ workshop/${diff.path}\n${diff.workshop}`);
    console.log(`${values.apply ? "Applied" : "Would apply"} ${plan.add.length + plan.update.length} change(s); ` +
      `${plan.conflict.length} conflict(s) left for review; retired files are never deleted.`);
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
