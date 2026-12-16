// Generate a site, adopt an existing one, and update either without touching the site's edits.
//
// .web-workshop.json records the template version, the spec's digest, a hash for each file the
// workshop owns, and the paths the site owns. A file whose hash still matches is the workshop's
// to replace. Anything else is the site's.
//
// A run that is cut short can be run again. Every write replaces a whole file, and the manifest
// logs what a run is about to write before it writes. app-workshop's core/specs/FactoryUpdate.tla
// checks the rule, and tooling/tests/recovery.test.mjs checks this code.
//
// A site can be edited while a run is in progress. The plan reads each file once, and the write comes
// later, so a write goes through `writeIfSeen`: it reads the path again right before the rename and
// leaves it when it is not what the plan saw. Every other file follows from product.json and plan.json, so those
// two are written first, as one change. It is undone when either moved or a write fails, and the next run finishes it
// before anything else when this one stopped between the two. Both are read once more at the end.
// tooling/tests/lost-edit.test.mjs checks that.
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync,
  rmSync, rmdirSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PLAN, SPEC } from "../../scripts/facts.mjs";
import { unreadableAs } from "../../scripts/unreadable.mjs";
import { checkInputs, readJson, resolveInputs, ROOT, SiteError } from "./inputs.mjs";
import { build } from "./render.mjs";
import { isSitePlan } from "./site-plan.mjs";

/** @import { Plan } from "../../scripts/facts.mjs" */
/** @import { Inputs } from "./inputs.mjs" */
/** @import { SiteFile } from "./render.mjs" */
/** @typedef {"link" | "folder" | "file" | "absent"} Kind what is at a path */
/** @typedef {Record<string, string>} Hashes a site path to the SHA-256 of what the workshop wrote there */
/**
 * .web-workshop.json.
 * @typedef {object} Manifest
 * @property {string} template_version
 * @property {string} product_digest
 * @property {Hashes} files
 * @property {string[]} unmanaged
 * @property {Hashes} [pending]
 * @property {PendingInputs} [pending_inputs]
 */
/**
 * What a run that writes both inputs is about to do, by path: what each held, as inputState says it, and its new text.
 * A run that stops between the two leaves a product and a plan that do not belong together, and the next run finishes
 * the pair from this. It holds an input's text, so the manifest is private while it is there.
 * @typedef {Record<string, { held: string, text: string }>} PendingInputs
 */

export const MANIFEST = ".web-workshop.json";
const INPUTS = [SPEC, PLAN];

const sha = (/** @type {string | Buffer} */ data) => createHash("sha256").update(data).digest("hex");
const version = () => readFileSync(join(ROOT, "TEMPLATE_VERSION"), "utf8").trim();
// A path that cannot be read counts as absent, so a path under a file is one too.
const kind = (/** @type {string} */ path) =>
  unreadableAs(/** @type {Kind} */ ("absent"), () => {
    const stat = lstatSync(path);
    return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "folder" : "file";
  });

/** True when a path is not a plain file reached through real folders. Such a path is the site's:
    a write there would follow a link or stop halfway, so it is reported and never written.
    @param {string} project @param {string} relative */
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

/** What stands at a path that blocks a write, in words, with where a link goes.
    @param {string} project @param {string} relative */
function describeBlock(project, relative) {
  const path = join(project, relative);
  const own = kind(path);
  if (own === "link") return `a link to ${unreadableAs("somewhere that cannot be read", () => readlinkSync(path))}`;
  if (own === "folder") return "a folder";
  const parent = relative.split("/").slice(0, -1).map((_, depth, parts) => parts.slice(0, depth + 1).join("/")).find((part) => ["link", "file"].includes(kind(join(project, part))));
  return parent ? `under ${parent}, which is a ${kind(join(project, parent))}` : "not a plain file";
}

/** Every write goes through `disk.replace`, so a test can stop a run before any one of them. */
export const disk = {
  /** Write a file through a temporary file beside it. A run that is cut short leaves the old
      file or the new one, never half of one.
      `unchanged` is asked before anything is made and again right before the rename. When it says
      no, nothing is written. The site can still write between the last ask and the rename, and
      this code does not stop that. It returns whether the file was written.
      @param {string} destination @param {string | Buffer} data @param {number} [mode]
      @param {() => boolean} [unchanged] */
  replace(destination, data, mode = 0o644, unchanged = () => true) {
    if (!unchanged()) return false;
    mkdirSync(dirname(destination), { recursive: true });
    const temporary = join(dirname(destination), `.web-workshop-tmp-${randomBytes(6).toString("hex")}`);
    try {
      writeFileSync(temporary, data, { flag: "wx", mode });
      chmodSync(temporary, mode);
      if (!unchanged()) {
        rmSync(temporary, { force: true });
        return false;
      }
      renameSync(temporary, destination);
      return true;
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  },
};

/** What a site path holds now: the SHA-256 of a plain file, null when nothing is there, or BLOCKED
    for a link, a folder, or a path under a link or a file.
    @param {string} project @param {string} relative */
function stateOf(project, relative) {
  if (blocked(project, relative)) return BLOCKED;
  const path = join(project, relative);
  return kind(path) === "file" ? unreadableAs(BLOCKED, () => sha(readFileSync(path))) : null;
}
const BLOCKED = "blocked";

const write = (/** @type {string} */ project, /** @type {string} */ relative, /** @type {SiteFile} */ file) =>
  disk.replace(join(project, relative), file.data, file.mode);
/** Write a file the plan looked at, only if the path still holds what the plan saw there: null for
    nothing, or the hash of the file. Returns whether it wrote.
    @param {string} project @param {string} relative @param {SiteFile} file @param {string | null} saw */
const writeIfSeen = (project, relative, file, saw) =>
  disk.replace(join(project, relative), file.data, file.mode, () => stateOf(project, relative) === saw);

/** What an input is and what it holds, read through a link, because a link's target can be edited too.
    @param {string} project @param {string} relative */
const inputState = (project, relative) =>
  `${stateOf(project, relative)} ${unreadableAs(null, () => sha(readFileSync(join(project, relative))))}`;
const inputStates = (/** @type {string} */ project) => new Map(INPUTS.map((relative) => [relative, inputState(project, relative)]));

/**
 * Write product.json and plan.json before any file that follows from them. When either is not what this run read, or
 * a write fails, put back what was written, so no page follows from a product the site does not have.
 * @param {"update" | "adopt"} command
 * @param {string} project
 * @param {Map<string, SiteFile>} fresh
 * @param {string[]} writes the inputs to write
 * @param {Map<string, string>} expected what each input held when this run read it
 * @param {() => void} putBack undoes what the run wrote before this
 * @returns {() => string[]} the inputs that have changed since, to ask when the run ends
 */
function writeInputs(command, project, fresh, writes, expected, putBack) {
  const moved = () => INPUTS.filter((relative) => inputState(project, relative) !== expected.get(relative));
  /** @type {(() => void)[]} */
  const undone = [];
  /** @type {unknown} */
  let failure;
  try {
    for (const relative of writes) {
      const path = join(project, relative);
      const file = /** @type {SiteFile} */ (fresh.get(relative));
      const old = existsSync(path) ? { data: readFileSync(path), mode: lstatSync(path).mode & 0o777 } : null;
      // The file is the site's, so it stays as private as the site made it.
      if (!disk.replace(path, file.data, old?.mode ?? file.mode, () => !moved().length)) break;
      const digest = sha(file.data);
      expected.set(relative, `${digest} ${digest}`);
      undone.push(() => {
        if (stateOf(project, relative) !== digest) return;
        if (old) disk.replace(path, old.data, old.mode, () => stateOf(project, relative) === digest);
        else rmSync(path);
      });
    }
  } catch (error) {
    failure = error;
  }
  const names = moved();
  if (!names.length && failure === undefined) return moved;
  try {
    for (const undo of undone.reverse()) undo();
    putBack();
  } catch {
    // A full disk stops the way back too. The manifest still holds both texts, so the next run finishes this one.
    throw new SiteError(`${command} stopped while it wrote ${INPUTS.join(" and ")}, and could not put them back: ${reasonOf(failure)}. Run ${command} again to finish it.`);
  }
  if (!names.length) throw new SiteError(`${command} could not write ${INPUTS.join(" and ")}, so it wrote nothing: ${reasonOf(failure)}.`);
  throw new SiteError(
    `${names.join(" and ")} changed while ${command} ran, so it wrote nothing. Run ${command} again. ` +
      "With --product it replaces the site's copies, so make the change in the product.json you pass.",
  );
}
const reasonOf = (/** @type {unknown} */ error) => (error instanceof Error ? error.message : "a file moved");

/** The note a stopped run left, or none when it is not one this version writes. Then the two inputs are judged as they stand.
    @param {Manifest} manifest @returns {PendingInputs} */
function noteOf({ pending_inputs: note }) {
  const whole = INPUTS.every((relative) => typeof note?.[relative]?.held === "string" && typeof note[relative].text === "string");
  return note && whole && Object.keys(note).length === INPUTS.length ? note : {};
}

/**
 * The input that a stopped run had still to write, or null when the pair is whole. One of the two holds its new text
 * and the other still holds what it held, so nobody has edited either since.
 * @param {string} project
 * @param {PendingInputs} pending
 */
function leftToWrite(project, pending) {
  const written = (/** @type {string} */ relative) => `${sha(pending[relative].text)} ${sha(pending[relative].text)}`;
  const left = Object.keys(pending).filter((relative) => inputState(project, relative) === pending[relative].held);
  const done = Object.keys(pending).filter((relative) => inputState(project, relative) === written(relative));
  return left.length === 1 && done.length === 1 ? left[0] : null;
}

/** Write the input a stopped run had still to write, and keep the mode the site gave it.
    @param {string} project @param {string} relative @param {PendingInputs} pending */
function finishPair(project, relative, pending) {
  const path = join(project, relative);
  const mode = existsSync(path) ? lstatSync(path).mode & 0o777 : undefined;
  disk.replace(path, pending[relative].text, mode, () => inputState(project, relative) === pending[relative].held);
}
const sorted = (/** @type {Hashes} */ files) => Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
const manifestOf = (/** @type {Plan} */ plan, /** @type {Hashes} */ files, /** @type {Iterable<string>} */ unmanaged) => ({
  template_version: version(),
  product_digest: plan.product_digest,
  files: sorted(files),
  unmanaged: [...unmanaged].sort(),
});
const writeManifest = (/** @type {string} */ project, /** @type {Manifest} */ manifest) =>
  disk.replace(join(project, MANIFEST), JSON.stringify(manifest, null, 2) + "\n", manifest.pending_inputs ? 0o600 : 0o644);

/** The recorded hashes, with the log of a run that was cut short folded in. Before a run writes
    any file, it logs the hash of each file it is about to write under `pending`. A file that
    matches the log is the workshop's work, so the next run can replace it.
    @param {string} project @param {Manifest} manifest */
function settled(project, manifest) {
  const recorded = { ...manifest.files };
  for (const [relative, digest] of Object.entries(manifest.pending ?? {})) {
    const current = join(project, relative);
    if (!blocked(project, relative) && kind(current) === "file" && sha(readFileSync(current)) === digest) recorded[relative] = digest;
  }
  return recorded;
}

/**
 * Write a new site into an empty or absent folder.
 * @param {Inputs} inputs
 * @param {string} output
 */
export function generate(inputs, output) {
  output = resolve(output);
  const state = kind(output);
  if (state === "file" || state === "link" || (state === "folder" && readdirSync(output).length)) {
    throw new SiteError(`Cannot generate a site at ${output}. Choose a new or empty folder.`);
  }
  const fresh = build(inputs);
  mkdirSync(dirname(output), { recursive: true });
  const temporary = mkdtempSync(join(dirname(output), ".web-workshop-"));
  try {
    /** @type {Hashes} */
    const files = {};
    /** @type {string[]} */
    const unmanaged = [];
    for (const [relative, file] of fresh) {
      write(temporary, relative, file);
      if (file.once) unmanaged.push(relative);
      else if (!INPUTS.includes(relative)) files[relative] = sha(file.data);
    }
    writeManifest(temporary, manifestOf(inputs.plan, files, unmanaged));
    if (state === "folder") rmdirSync(output);
    renameSync(temporary, output);
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    throw error;
  }
}

/**
 * The inputs an update reads, and which of the two files it may replace.
 *
 * app-workshop's plan wins: a plan the site writes never takes its place. A plan the site wrote
 * follows the site's own product.json, so it is written again from it, and product.json is left alone.
 * @param {string} project
 * @param {Inputs | null} given
 * @returns {Inputs & { replace: string[] }}
 */
function inputsOf(project, given) {
  if (given) {
    const held = join(project, PLAN);
    if (isSitePlan(given.plan) && !blocked(project, PLAN) && kind(held) === "file" && !isSitePlan(readJson(held, PLAN))) {
      throw new SiteError(
        `This site holds app-workshop's plan, and a plan the site writes never replaces it. Pass the app's plan with --plan. To go back to a site with no app, delete ${PLAN} from the site first.`,
      );
    }
    return { ...given, replace: INPUTS };
  }
  for (const name of INPUTS) {
    if (blocked(project, name) || kind(join(project, name)) !== "file") {
      throw new SiteError(`${name} is missing from the site, or is not a plain file. Pass --product.`);
    }
  }
  const product = readJson(join(project, SPEC), SPEC);
  const plan = readJson(join(project, PLAN), PLAN);
  return isSitePlan(plan) ? { ...resolveInputs(product), replace: [PLAN] } : { ...checkInputs(product, plan), replace: [] };
}

/**
 * Compare a site with what the workshop would generate now.
 *
 * The inputs are the site's own product.json and plan.json, or the pair passed in `given`,
 * which then replaces the site's copies. See inputsOf for a plan the site wrote. A file the site never edited (its hash still matches
 * the manifest) is replaced. A file the site edited is a conflict: reported with both texts and
 * never overwritten. A path that is a link, a folder, or under a link or a file is a conflict.
 * A file the site owns is never read. A file the workshop no longer produces is reported, never deleted.
 * @param {string} project
 * @param {{ apply?: boolean, given?: Inputs | null }} [options]
 */
export function update(project, { apply = false, given = null } = {}) {
  project = realpathSync(resolve(project));
  /** @type {Manifest} */
  const manifest = readJson(join(project, MANIFEST), MANIFEST);
  if (typeof manifest.files !== "object" || manifest.files === null || !Array.isArray(manifest.unmanaged)) {
    throw new SiteError(`${MANIFEST} is not what the workshop wrote.`);
  }
  // A stopped run is finished before anything else, so whatever this run is for starts from a pair that belongs together.
  const stopped = noteOf(manifest);
  const left = leftToWrite(project, stopped);
  if (left && apply) finishPair(project, left, stopped);
  else if (left && !given) {
    const [product, plan] = INPUTS.map((relative) => JSON.parse(stopped[relative].text));
    given = isSitePlan(plan) ? resolveInputs(product) : checkInputs(product, plan);
  }
  /** What product.json and plan.json held before either was read. */
  const before = inputStates(project);
  const inputs = inputsOf(project, given);
  const fresh = build(inputs);
  const unmanaged = new Set(manifest.unmanaged);
  const recorded = settled(project, manifest);
  const files = { ...recorded };
  const plan = {
    add: /** @type {string[]} */ ([]),
    update: /** @type {string[]} */ ([]),
    conflict: /** @type {string[]} */ ([]),
    retired: /** @type {string[]} */ ([]),
    diffs: /** @type {{ path: string, site: string, workshop: string }[]} */ ([]),
    facts_changed: manifest.product_digest !== inputs.plan.product_digest,
    /** The inputs the site changed after the files that follow from them were on their way. */
    late: /** @type {string[]} */ ([]),
    /** Whether the last run stopped between writing the two inputs, and this one finishes it. */
    resumed: left !== null,
  };
  /** For each path to write, what the plan saw there: null for nothing, or the hash of the file. */
  const saw = new Map();
  /** @param {"add" | "update"} list @param {string} relative @param {string | null} seen */
  const queue = (list, relative, seen) => {
    plan[list].push(relative);
    saw.set(relative, seen);
  };
  /** The inputs update would write and cannot, because each is a link, a folder, or under one. */
  const stuck = /** @type {string[]} */ ([]);
  for (const [relative, file] of fresh) {
    if (unmanaged.has(relative)) continue;
    if (blocked(project, relative)) {
      plan.conflict.push(relative);
      const held = unreadableAs(null, () => sha(readFileSync(join(project, relative))));
      if (INPUTS.includes(relative) && inputs.replace.includes(relative) && held !== sha(file.data)) stuck.push(relative);
      continue;
    }
    const current = join(project, relative);
    const digest = sha(file.data);
    if (INPUTS.includes(relative)) {
      // An input is written only when it is absent, or when inputsOf says it may be replaced and it differs.
      if (!existsSync(current)) queue("add", relative, null);
      else if (inputs.replace.includes(relative) && sha(readFileSync(current)) !== digest) queue("update", relative, sha(readFileSync(current)));
    } else if (!existsSync(current)) queue("add", relative, null);
    else if (file.once) unmanaged.add(relative);
    else if (sha(readFileSync(current)) === digest) files[relative] = digest;
    else if (recorded[relative] === sha(readFileSync(current))) queue("update", relative, recorded[relative]);
    else {
      plan.conflict.push(relative);
      plan.diffs.push({ path: relative, site: readFileSync(current, "utf8"), workshop: file.data.toString("utf8") });
    }
  }
  // A plan is resolved from its product.json, and the site's own check fails when the two disagree, so
  // they are one change. When either cannot be written, neither is.
  if (stuck.length) {
    throw new SiteError(
      `${stuck.map((relative) => `${relative} is ${describeBlock(project, relative)}`).join(", and ")}, so update cannot write it. ` +
        `${INPUTS.join(" and ")} are written together, so it wrote nothing. Replace the link with a plain file, or run update without --product.`,
    );
  }
  plan.retired = Object.keys(recorded).filter((relative) => !fresh.has(relative)).sort();
  if (apply) {
    const writes = [...plan.add, ...plan.update];
    // Each path to write came from `fresh` in the loop above.
    const made = (/** @type {string} */ relative) => /** @type {SiteFile} */ (fresh.get(relative));
    const inputWrites = writes.filter((relative) => INPUTS.includes(relative));
    const tracked = writes.filter((relative) => !made(relative).once && !INPUTS.includes(relative));
    if (writes.length) {
      const pending = Object.fromEntries(tracked.map((relative) => [relative, sha(made(relative).data)]));
      // A run that writes one input, or none, cannot stop between two.
      const pending_inputs = inputWrites.length < INPUTS.length ? undefined : Object.fromEntries(inputWrites.map((relative) => [
        relative, { held: /** @type {string} */ (before.get(relative)), text: made(relative).data.toString("utf8") },
      ]));
      writeManifest(project, { ...manifest, files: sorted(files), pending, pending_inputs });
    }
    const moved = writeInputs("update", project, fresh, inputWrites, before, () => writeManifest(project, manifest));
    for (const relative of writes.filter((path) => !INPUTS.includes(path))) {
      const file = made(relative);
      if (!writeIfSeen(project, relative, file, /** @type {string | null} */ (saw.get(relative)))) {
        // The site changed this path after the plan read it. It is the site's: leave it, report it, and record nothing for it.
        for (const list of /** @type {const} */ (["add", "update"])) plan[list] = plan[list].filter((path) => path !== relative);
        plan.conflict.push(relative);
        const now = join(project, relative);
        if (!blocked(project, relative) && kind(now) === "file") plan.diffs.push({ path: relative, site: readFileSync(now, "utf8"), workshop: file.data.toString("utf8") });
        if (file.once) unmanaged.add(relative);
        continue;
      }
      if (file.once) unmanaged.add(relative);
      else files[relative] = sha(file.data);
    }
    writeManifest(project, manifestOf(inputs.plan, files, unmanaged));
    plan.late = moved();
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
 * @param {Inputs} inputs
 * @param {string} project
 */
export function adopt(inputs, project) {
  project = realpathSync(resolve(project));
  if (kind(project) !== "folder") throw new SiteError(`Existing site folder not found: ${project}`);
  if (existsSync(join(project, MANIFEST))) throw new SiteError(`${MANIFEST} already exists; use update instead`);
  const before = inputStates(project);
  const fresh = build(inputs);
  /** @type {string[]} */
  const conflicts = [];
  for (const [relative, file] of fresh) {
    if (blocked(project, relative)) conflicts.push(relative);
    else if (INPUTS.includes(relative) && existsSync(join(project, relative))
      && sha(readFileSync(join(project, relative))) !== sha(file.data)) conflicts.push(relative);
  }
  if (conflicts.length) {
    throw new SiteError(`ADOPT conflict; nothing was written. Different inputs, or under a link or a file: ${conflicts.sort().join(", ")}`);
  }
  const result = {
    written: /** @type {string[]} */ ([]),
    kept: /** @type {string[]} */ ([]),
    differs: /** @type {string[]} */ ([]),
    /** The inputs the site changed after the files that follow from them were on their way. */
    late: /** @type {string[]} */ ([]),
  };
  result.written = INPUTS.filter((relative) => !existsSync(join(project, relative)));
  const moved = writeInputs("adopt", project, fresh, result.written.slice(), before, () => {});
  /** @type {Hashes} */
  const files = {};
  /** @type {string[]} */
  const unmanaged = [];
  for (const [relative, file] of fresh) {
    if (INPUTS.includes(relative)) continue;
    const current = join(project, relative);
    // A path that is no longer absent when the write comes is the site's file, so it is kept and compared like one.
    const present = existsSync(current) || !writeIfSeen(project, relative, file, null);
    if (!present) result.written.push(relative);
    if (file.once) {
      unmanaged.push(relative);
      if (present) result.kept.push(relative);
    } else if (!present || stateOf(project, relative) === sha(file.data)) files[relative] = sha(file.data);
    else result.differs.push(relative);
  }
  writeManifest(project, manifestOf(inputs.plan, files, unmanaged));
  result.late = moved();
  return result;
}
