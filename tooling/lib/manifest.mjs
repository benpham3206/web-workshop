// Generate a site, adopt an existing one, and update either without touching the site's edits.
//
// .web-workshop.json records the template version, the spec's digest, a hash for each file the
// workshop owns, and the paths the site owns. A file whose hash still matches is the workshop's
// to replace. Anything else is the site's.
import { createHash } from "node:crypto";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync,
  rmSync, rmdirSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PLAN, SPEC } from "../../scripts/facts.mjs";
import { loadInputs, readJson, ROOT, SiteError } from "./inputs.mjs";
import { build } from "./render.mjs";

export const MANIFEST = ".web-workshop.json";
const INPUTS = [SPEC, PLAN];

const sha = (data) => createHash("sha256").update(data).digest("hex");
const version = () => readFileSync(join(ROOT, "TEMPLATE_VERSION"), "utf8").trim();
const kind = (path) => {
  try {
    const stat = lstatSync(path);
    return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "folder" : "file";
  } catch {
    return "absent";
  }
};

/** True when a path is not a plain file reached through real folders. Such a path is the site's:
    a write there would follow a link or stop halfway, so it is reported and never written. */
export function blocked(project, relative) {
  const own = kind(join(project, relative));
  if (own === "link" || own === "folder") return true;
  const parts = relative.split("/").slice(0, -1);
  for (let depth = 1; depth <= parts.length; depth += 1) {
    const parent = kind(join(project, ...parts.slice(0, depth)));
    if (parent === "link" || parent === "file") return true;
  }
  return false;
}

function write(project, relative, file) {
  const destination = join(project, relative);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, file.data);
  chmodSync(destination, file.mode);
}

function writeManifest(project, plan, files, unmanaged) {
  const manifest = {
    template_version: version(),
    product_digest: plan.product_digest,
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))),
    unmanaged: [...unmanaged].sort(),
  };
  writeFileSync(join(project, MANIFEST), JSON.stringify(manifest, null, 2) + "\n");
}

/** Write a new site into an empty or absent folder. */
export function generate(inputs, output) {
  output = resolve(output);
  const state = kind(output);
  if (state === "file" || state === "link" || (state === "folder" && readdirSync(output).length)) {
    throw new SiteError(`Refusing to overwrite nonempty target: ${output}`);
  }
  const fresh = build(inputs);
  mkdirSync(dirname(output), { recursive: true });
  const temporary = mkdtempSync(join(dirname(output), ".web-workshop-"));
  try {
    const files = {};
    const unmanaged = [];
    for (const [relative, file] of fresh) {
      write(temporary, relative, file);
      if (file.once) unmanaged.push(relative);
      else if (!INPUTS.includes(relative)) files[relative] = sha(file.data);
    }
    writeManifest(temporary, inputs.plan, files, unmanaged);
    if (state === "folder") rmdirSync(output);
    renameSync(temporary, output);
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    throw error;
  }
}

function inputsOf(project, given) {
  if (given) return given;
  for (const name of INPUTS) {
    if (blocked(project, name) || kind(join(project, name)) !== "file") {
      throw new SiteError(`${name} is missing from the site, or is not a plain file. Pass --product and --plan.`);
    }
  }
  return loadInputs(join(project, SPEC), join(project, PLAN));
}

/**
 * Compare a site with what the workshop would generate now.
 *
 * The inputs are the site's own product.json and plan.json, or the pair passed in `given`,
 * which then replaces the site's copies. A file the site never edited (its hash still matches
 * the manifest) is replaced. A file the site edited is a conflict: reported with both texts and
 * never overwritten. A path that is a link, a folder, or under a link or a file is a conflict.
 * A file the site owns is never read. A file the workshop no longer produces is reported, never deleted.
 */
export function update(project, { apply = false, given = null } = {}) {
  project = realpathSync(resolve(project));
  const manifest = readJson(join(project, MANIFEST), MANIFEST);
  if (typeof manifest.files !== "object" || manifest.files === null || !Array.isArray(manifest.unmanaged)) {
    throw new SiteError(`${MANIFEST} is not what the workshop wrote.`);
  }
  const inputs = inputsOf(project, given);
  const fresh = build(inputs);
  const unmanaged = new Set(manifest.unmanaged);
  const files = { ...manifest.files };
  const plan = { add: [], update: [], conflict: [], retired: [], diffs: [], facts_changed: manifest.product_digest !== inputs.plan.product_digest };
  for (const [relative, file] of fresh) {
    if (unmanaged.has(relative)) continue;
    if (blocked(project, relative)) {
      plan.conflict.push(relative);
      continue;
    }
    const current = join(project, relative);
    const digest = sha(file.data);
    if (INPUTS.includes(relative)) {
      // An input is written only when it was passed in or is absent.
      if (!existsSync(current) || (given && sha(readFileSync(current)) !== digest)) plan[existsSync(current) ? "update" : "add"].push(relative);
    } else if (!existsSync(current)) plan.add.push(relative);
    else if (file.once) unmanaged.add(relative);
    else if (sha(readFileSync(current)) === digest) files[relative] = digest;
    else if (manifest.files[relative] === sha(readFileSync(current))) plan.update.push(relative);
    else {
      plan.conflict.push(relative);
      plan.diffs.push({ path: relative, site: readFileSync(current, "utf8"), workshop: file.data.toString("utf8") });
    }
  }
  plan.retired = Object.keys(manifest.files).filter((relative) => !fresh.has(relative)).sort();
  if (apply) {
    for (const relative of [...plan.add, ...plan.update]) {
      const file = fresh.get(relative);
      write(project, relative, file);
      if (file.once) unmanaged.add(relative);
      else if (!INPUTS.includes(relative)) files[relative] = sha(file.data);
    }
    writeManifest(project, inputs.plan, files, unmanaged);
  }
  return plan;
}

/**
 * Put an existing site under the workshop's update, without changing a file it has.
 *
 * A path that is absent is written. A workshop file that is present and identical is recorded.
 * A workshop file that is present and different is left alone and not recorded, so every later
 * update reports it as a conflict until the site resolves it. A path under a link or a file, or
 * an existing product.json or plan.json that differs from the inputs, stops adopt before it writes.
 */
export function adopt(inputs, project) {
  project = realpathSync(resolve(project));
  if (kind(project) !== "folder") throw new SiteError(`Existing site folder not found: ${project}`);
  if (existsSync(join(project, MANIFEST))) throw new SiteError(`${MANIFEST} already exists; use update instead`);
  const fresh = build(inputs);
  const conflicts = [];
  for (const [relative, file] of fresh) {
    if (blocked(project, relative)) conflicts.push(relative);
    else if (INPUTS.includes(relative) && existsSync(join(project, relative))
      && sha(readFileSync(join(project, relative))) !== sha(file.data)) conflicts.push(relative);
  }
  if (conflicts.length) {
    throw new SiteError(`ADOPT conflict; nothing was written. Different inputs, or under a link or a file: ${conflicts.sort().join(", ")}`);
  }
  const result = { written: [], kept: [], differs: [] };
  const files = {};
  const unmanaged = [];
  for (const [relative, file] of fresh) {
    const current = join(project, relative);
    const present = existsSync(current);
    if (!present) {
      write(project, relative, file);
      result.written.push(relative);
    }
    if (file.once) {
      unmanaged.push(relative);
      if (present) result.kept.push(relative);
    } else if (INPUTS.includes(relative)) continue;
    else if (!present || sha(readFileSync(current)) === sha(file.data)) files[relative] = sha(file.data);
    else result.differs.push(relative);
  }
  writeManifest(project, inputs.plan, files, unmanaged);
  return result;
}
