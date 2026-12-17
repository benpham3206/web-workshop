// The checks a builder may turn off, and the one place that says which are off.
//
// scripts/checks.json lists every check the site is held to. A check with a switch is a floor of taste or
// layout that a builder can honestly refuse. A check with no switch protects a visitor, and says why.
// A builder turns a switch off in product.json, under site.checks_off, with the check's id and a reason.
//
// A check that is off still runs, and its test is reported as skipped with the reason, so it never counts
// as passed. What it found goes to test-results/checks-off.jsonl. `make verify` reads that file last and
// says whether each check that is off would have passed anyway, so a builder can turn it back on.
//
//   node scripts/checks.mjs            start a run: refuse a wrong entry, and clear the last run's records
//   node scripts/checks.mjs --report   print each check that is off, with its reason and what its test found
//   node scripts/checks.mjs --list     print every check, with its switch or the reason it has none
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unreadableAs } from "./unreadable.mjs";

/**
 * One check of scripts/checks.json.
 * @typedef {object} Check
 * @property {string} id
 * @property {boolean} switch true where a builder may turn it off
 * @property {string} says the sentence a builder reads, which leads with its purpose
 * @property {string} [why] for a check with no switch, why it has none
 */
/** @typedef {{ id: string, why: string }} Entry one item of site.checks_off */
/** @typedef {"passed" | "failed"} Outcome what a check that was off found when its test ran anyway */
/** @typedef {{ id: string, test: string, outcome: Outcome | "skipped", detail?: string }} Note one line of the records file */
/** @typedef {{ id: string, why: string, found: Outcome | null, skipped?: number }} Off one check that is off, with what its tests found, or null when none ran, and how many tests skipped themselves */

const HERE = dirname(fileURLToPath(import.meta.url));
/** @type {{ reason_length: number, checks: Check[] }} */
const LIST = JSON.parse(readFileSync(join(HERE, "checks.json"), "utf8"));

export const CHECKS = LIST.checks;
/** The fewest characters a reason may have once trimmed, the same as app-workshop's `checks_off`. */
export const REASON_LENGTH = LIST.reason_length;
export const RECORDS = "test-results/checks-off.jsonl";
export const SPEC = "product.json";

const WITH_SWITCH = CHECKS.filter((check) => check.switch).map((check) => check.id).sort();

/**
 * Turn the entries of `site.checks_off` into the checks that are off, or into the reasons they are refused.
 * Any problem turns every check back on, so a wrong entry never leaves a check off by accident.
 * @param {unknown} entries
 * @returns {{ off: Map<string, string>, problems: string[] }}
 */
export function refuse(entries) {
  /** @type {Map<string, string>} */
  const off = new Map();
  /** @type {string[]} */
  const problems = [];
  if (!Array.isArray(entries)) return { off, problems: ["site.checks_off must be a list of { \"id\", \"why\" } entries."] };
  const seen = new Set();
  for (const entry of entries) {
    const id = typeof entry?.id === "string" ? entry.id : "";
    const why = typeof entry?.why === "string" ? entry.why.trim() : "";
    const known = CHECKS.find((check) => check.id === id);
    if (!id) problems.push("site.checks_off holds an entry with no id. Each entry is { \"id\": \"<check id>\", \"why\": \"<reason>\" }.");
    else if (known && !known.switch) problems.push(`site.checks_off cannot turn off ${id}. ${known.why}`);
    else if (!known) {
      problems.push(`site.checks_off names ${id}, which is not a check that can be turned off. These can: ${WITH_SWITCH.join(", ")}. `
        + "`node scripts/checks.mjs --list` says what each one holds a page to.");
    } else if (seen.has(id)) problems.push(`site.checks_off names ${id} twice. Name each check once, with one reason.`);
    else if ([...why].length < REASON_LENGTH) {
      problems.push(`site.checks_off turns ${id} off with a reason of ${[...why].length} characters. Give at least ${REASON_LENGTH}, so the next person knows why.`);
    } else off.set(id, why);
    if (id) seen.add(id);
  }
  return problems.length ? { off: new Map(), problems } : { off, problems };
}

/**
 * The checks product.json turns off, and the reasons it is refused. A site with no product.json turns none off,
 * and a product.json that cannot be read is the fact files' to report.
 * @param {string} root
 */
export function read(root) {
  const file = join(root, SPEC);
  if (!existsSync(file)) return { off: new Map(), problems: [] };
  const spec = unreadableAs(null, () => JSON.parse(readFileSync(file, "utf8")));
  return refuse(spec?.site?.checks_off ?? []);
}

/**
 * The failure message of a check that is on, with its id and the way to turn it off.
 * @param {string} id
 */
export const advice = (id) =>
  `\n\nThis is the check ${id}. To turn it off, add { "id": "${id}", "why": "<at least ${REASON_LENGTH} characters>" } to site.checks_off in product.json, `
  + "in the app when the site has one, and run the workshop's update.";

/** Forget the last run's records. @param {string} root */
export function begin(root) {
  mkdirSync(join(root, dirname(RECORDS)), { recursive: true });
  writeFileSync(join(root, RECORDS), "");
}

/**
 * Note what a check that is off found when its test ran.
 * @param {string} root
 * @param {Note} line
 */
export function note(root, line) {
  mkdirSync(join(root, dirname(RECORDS)), { recursive: true });
  appendFileSync(join(root, RECORDS), JSON.stringify(line) + "\n");
}

/**
 * Each check that is off with what its tests found in the last run: failed if any failed, passed if all that ran passed.
 * A test that skipped itself did not run, so it is counted apart and never as passed.
 * @param {string} root
 * @param {Map<string, string>} off
 * @returns {Off[]}
 */
export function found(root, off) {
  const file = join(root, RECORDS);
  /** @type {Note[]} */
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  return [...off].map(([id, why]) => {
    const mine = lines.filter((line) => line.id === id);
    const ran = mine.filter((line) => line.outcome !== "skipped");
    return { id, why, found: ran.length === 0 ? null : ran.some((line) => line.outcome === "failed") ? "failed" : "passed", skipped: mine.length - ran.length };
  });
}

/**
 * What a run found of one check that is off, in a sentence.
 * @param {Off} check
 */
export const said = (check) => {
  if (check.found === "failed") return "Its test ran anyway and failed, so the page breaks it.";
  if (check.found === "passed") {
    return check.skipped
      ? `Its test ran anyway and passed, but ${check.skipped} ${check.skipped === 1 ? "test" : "tests"} skipped itself and did not run, so only part of the check was held.`
      : "Its test ran anyway and passed, so it can be turned back on.";
  }
  return check.skipped ? "Its test skipped itself and did not run, so nothing says whether it would pass." : "No test of it ran in this run.";
};

/** The sentence that opens the list. @param {number} count */
export const heading = (count) =>
  `${count} ${count === 1 ? "check is" : "checks are"} off in ${SPEC}, under site.checks_off. A check that is off is skipped and never counts as passed.`;

/**
 * What a person reads about the checks that are off, as lines. Nothing when none is off.
 * @param {Off[]} list
 * @param {boolean} [ran] false where no test ran, as in `make publish-check`
 */
export function lines(list, ran = true) {
  if (!list.length) return [];
  return [heading(list.length), ...list.map((check) => `  [off] ${check.id}: ${check.why}${ran ? ` ${said(check)}` : ""}`)];
}

/**
 * The same, for one folder: from its product.json and the last run's records.
 * @param {string} root
 * @param {boolean} [ran]
 */
export function report(root, ran = true) {
  const { off, problems } = read(root);
  return [...problems.map((problem) => `checks: ${problem} Every check stays on.`), ...lines(found(root, off), ran)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const option = process.argv[2];
  if (option === "--list") {
    for (const check of CHECKS) console.log(`${check.id}${check.switch ? "" : " (no switch)"}\n  ${check.says}${check.why ? `\n  No switch: ${check.why}` : ""}`);
  } else if (option === "--report") {
    const said = report(root);
    for (const line of said) console.log(line);
    if (read(root).problems.length) process.exit(1);
  } else {
    const { off, problems } = read(root);
    for (const problem of problems) console.error(`checks: ${problem} Every check stays on.`);
    if (problems.length) process.exit(1);
    begin(root);
    console.log(off.size ? `checks: ${off.size} ${off.size === 1 ? "check is" : "checks are"} off in ${SPEC}. The list comes last.` : "checks: every check is on.");
  }
}
