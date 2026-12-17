// Check the workshop's examples against the saved site taxonomy.
import { statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { readJson, ROOT, loadInputs, SiteError } from "./lib/inputs.mjs";
import { build } from "./lib/render.mjs";
import { SITE_MODULES } from "./lib/site-plan.mjs";

/** @typedef {{ id: string, name: string, needs: string[], example: string, covered?: unknown, missing?: unknown }} Kind */
/** @typedef {{ id: string, status: string, modules: string[], files: string[], generated_files?: string[], world?: boolean, home?: string }} Capability */
/** @typedef {{ id: string, rank: number, contents: string, capabilities: string[] }} Gap */
/** @typedef {{ groups: { web_kinds: Kind[] }, capabilities: Capability[], gaps: Gap[] }} Inventory */

const data = "tooling/coverage";
/** @type {Inventory} */
const inventory = readJson(join(ROOT, data, "inventory.json"));
/** @type {{ web_kinds: { values: string[] } }} */
const saved = readJson(join(ROOT, data, "lists.json"));

/** @param {unknown} condition @param {string} rule @param {string} detail */
function requireRule(condition, rule, detail) {
  if (!condition) throw new SiteError(`${rule}: ${detail}`);
}

/** @template T @param {T[]} items @param {(item: T) => string | number} key @param {string} label */
function index(items, key, label) {
  const found = new Map(items.map((item) => [key(item), item]));
  requireRule(found.size === items.length, "unique entry", label);
  return found;
}

/** @param {string} parent @param {string} path */
function inside(parent, path) {
  const name = relative(parent, resolve(parent, path));
  return name && !name.startsWith("../") && name !== ".." && !isAbsolute(name);
}

/** @param {string} file */
function sourceFile(file) {
  return inside(ROOT, file) && statSync(join(ROOT, file), { throwIfNoEntry: false })?.isFile();
}

function checkInventory() {
  const kinds = index(inventory.groups.web_kinds, (kind) => kind.id, "website kinds");
  const expected = new Set(saved.web_kinds.values);
  const missing = saved.web_kinds.values.filter((id) => !kinds.has(id));
  const extra = [...kinds.keys()].filter((id) => !expected.has(String(id)));
  requireRule(Object.keys(inventory.groups).length === 1 && expected.size === saved.web_kinds.values.length
    && missing.length === 0 && extra.length === 0, "saved kind list",
    `Website kinds missing [${missing}], extra [${extra}]`);

  const capabilities = index(inventory.capabilities, (cap) => cap.id, "capabilities");
  const present = new Set();
  for (const cap of capabilities.values()) {
    requireRule(["code", "guidance", "stub", "absent"].includes(cap.status), "capability status", cap.id);
    if (cap.status !== "code") continue;
    for (const module of cap.modules) {
      requireRule(SITE_MODULES.includes(module), "present module", `${cap.id} needs catalog module ${module}`);
    }
    requireRule(cap.files.length && cap.generated_files?.length, "present file", `${cap.id} names no implementation file`);
    for (const file of cap.files) {
      requireRule(sourceFile(file), "present file", `${cap.id} needs ${file}`);
    }
    present.add(cap.id);
  }
  index(inventory.gaps, (gap) => gap.id, "gap ids");
  const ranked = new Set();
  for (const [rank, gap] of index(inventory.gaps, (gap) => gap.rank, "gap ranks")) {
    requireRule(typeof rank === "number" && Number.isInteger(rank) && rank > 0 && gap.contents.trim()
      && gap.capabilities.length, "ranked gap", gap.id);
    for (const id of gap.capabilities) {
      requireRule(capabilities.has(id) && !present.has(id), "ranked gap", `${gap.id} names unknown or present capability ${id}`);
      ranked.add(id);
    }
  }
  for (const [id, kind] of kinds) {
    requireRule(!("covered" in kind) && !("missing" in kind), "computed coverage", kind.name);
    requireRule(kind.needs.length, "known need", `${id} has no needs`);
    for (const need of kind.needs) {
      requireRule(capabilities.has(need), "known need", `${id} needs unknown capability ${need}`);
      requireRule(present.has(need) || ranked.has(need), "ranked gap", `${id} lacks a gap for ${need}`);
    }
  }
  for (const id of capabilities.keys()) {
    requireRule(present.has(id) || ranked.has(id), "ranked gap", `${id} lacks a gap`);
  }
  return { kinds, present, capabilities };
}

function check() {
  const { kinds, present, capabilities } = checkInventory();
  let covered = 0;
  for (const [id, kind] of kinds) {
    const example = join(ROOT, kind.example);
    const folder = join(ROOT, data, "examples");
    requireRule(inside(folder, example) && example.endsWith("/product.json"),
      "example generation", `${id} needs a product.json under ${data}/examples`);
    let inputs;
    let files;
    try {
      inputs = loadInputs(example);
      files = build(inputs);
    } catch (error) {
      throw new SiteError(`example generation: ${id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    if (!kind.needs.every((need) => present.has(need))) continue;
    for (const need of kind.needs) {
      const cap = capabilities.get(need);
      if (!cap) throw new SiteError(`known need: ${id} needs ${need}`);
      requireRule(cap.modules.every((module) => inputs.product.modules.includes(module))
        && (!cap.world || inputs.plan.site.world)
        && (!cap.home || inputs.plan.site.home === cap.home)
        && cap.generated_files?.every((file) => files.has(file)),
      "covered example activation", `${id} needs ${need}`);
    }
    covered += 1;
  }
  console.log(`Website kinds: ${covered} of ${kinds.size} covered, ${kinds.size - covered} with named gaps`);
}

try {
  check();
} catch (error) {
  console.error(error instanceof SiteError ? error.message : error);
  process.exitCode = 1;
}
