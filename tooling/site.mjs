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

function main(argv) {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: { product: { type: "string" }, plan: { type: "string" }, output: { type: "string" }, project: { type: "string" }, apply: { type: "boolean", default: false } },
  });
  const need = (...names) => {
    for (const name of names) if (!values[name]) throw new SiteError(`${command} needs --${name}\n\n${USAGE}`);
  };
  if (command === "validate") {
    need("product", "plan");
    const { product } = loadInputs(values.product, values.plan);
    console.log(`Valid inputs: ${product.product.slug}`);
  } else if (command === "generate") {
    need("product", "plan", "output");
    generate(loadInputs(values.product, values.plan), values.output);
    console.log(`Generated ${values.output}`);
  } else if (command === "adopt") {
    need("product", "plan", "project");
    const result = adopt(loadInputs(values.product, values.plan), values.project);
    console.log(`Adopted ${values.project}: wrote ${result.written.length} file(s), kept ${result.kept.length} of the site's own.`);
    for (const path of result.differs) console.log(`differs   ${path}`);
    if (result.differs.length) console.log("A file that differs was left alone. Update reports it until you delete it or keep it as yours.");
  } else if (command === "update") {
    need("project");
    if (Boolean(values.product) !== Boolean(values.plan)) throw new SiteError("update takes --product and --plan together, or neither");
    const given = values.product ? loadInputs(values.product, values.plan) : null;
    const plan = update(values.project, { apply: values.apply, given });
    if (plan.facts_changed) console.log("The product spec changed since the last update.");
    for (const kind of ["add", "update", "conflict", "retired"]) for (const path of plan[kind]) console.log(`${kind.padEnd(9)} ${path}`);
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
  if (!(error instanceof SiteError || error instanceof FactsError || error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION")) throw error;
  console.error(`Error: ${error.message}`);
  process.exit(1);
}
