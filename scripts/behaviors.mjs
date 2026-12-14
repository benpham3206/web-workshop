// The site's rules for a visitor, checked and rendered.
//
// tests/behaviors.json holds each rule with the file that keeps it and the checks that prove it.
// This script finds a rule that names a missing file or a test that no longer exists, and writes
// BEHAVIORS.md, the page a builder reads. `node scripts/behaviors.mjs` writes the page;
// `--check` fails when the page is old or a rule points at nothing. tests/behaviors.test.mjs
// runs the same check as part of `make verify`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const DATA = "tests/behaviors.json";
export const PAGE = "BEHAVIORS.md";
export const LEVELS = ["great", "outstanding", "exceptional", "timeless"];
export const BY_HAND = "by hand";

export const load = (root = ROOT) => JSON.parse(readFileSync(join(root, DATA), "utf8"));

const text = (value) => typeof value === "string" && value.trim() === value && value.length > 0;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** What is wrong with one check, or nothing. A test is named as its file, a #, and its name. */
function checkProblem(check, root) {
  if (check === BY_HAND) return null;
  if (!text(check)) return "a check must be text";
  const [file, name] = check.split("#");
  if (!existsSync(join(root, file))) return `${file} does not exist`;
  if (name === undefined) return /^scripts\/[\w.-]+\.mjs$/.test(file) ? null : `${file} is neither a test with a name nor a script`;
  if (!/^tests\/[\w.-]+\.test\.mjs$/.test(file)) return `${file} is not a test file`;
  return readFileSync(join(root, file), "utf8").includes(`(${JSON.stringify(name)}`) ? null : `${file} has no test named "${name}"`;
}

/** Every problem in the rules: a missing part, a repeated id, a file or a test that is not there. */
export function problems(data, root = ROOT) {
  const found = [];
  if (data.schema_version !== 1) found.push("schema_version must be 1");
  const levels = Array.isArray(data.levels) ? data.levels : [];
  if (levels.map((level) => level.id).join() !== LEVELS.join()) found.push(`levels must be ${LEVELS.join(", ")}, in that order`);
  for (const level of levels) {
    for (const key of ["name", "kind", "means", "evidence"]) if (!text(level[key])) found.push(`level ${level.id} needs ${key}`);
  }
  // A rule is something a release must meet, so it serves one of the two baseline levels.
  const baseline = new Set(levels.filter((level) => level.kind === "baseline").map((level) => level.id));
  const seen = new Set();
  for (const group of Array.isArray(data.groups) ? data.groups : []) {
    if (!SLUG.test(group.id ?? "") || !text(group.name)) found.push(`a group needs an id and a name: ${group.id}`);
    if (!Array.isArray(group.rules) || group.rules.length === 0) found.push(`group ${group.id} has no rules`);
    for (const rule of group.rules ?? []) {
      const at = `rule ${rule.id}`;
      if (!SLUG.test(rule.id ?? "")) found.push(`${at}: the id must be lowercase words joined by hyphens`);
      if (seen.has(rule.id)) found.push(`${at}: the id is used twice`);
      seen.add(rule.id);
      for (const key of ["rule", "why", "how"]) if (!text(rule[key])) found.push(`${at} needs ${key}`);
      if (typeof rule.gap !== "string") found.push(`${at}: gap must be text, empty when nothing is left`);
      if (!baseline.has(rule.level)) found.push(`${at}: level must be one of ${[...baseline].join(", ")}`);
      if (!text(rule.held_by) || !existsSync(join(root, rule.held_by))) found.push(`${at} is held by a file that does not exist: ${rule.held_by}`);
      const checks = Array.isArray(rule.checks) ? rule.checks : [];
      if (checks.length === 0) found.push(`${at} has no checks. Write "${BY_HAND}" when a person is the check.`);
      for (const check of checks) {
        const problem = checkProblem(check, root);
        if (problem) found.push(`${at}: ${problem}`);
      }
      if (checks.every((check) => check === BY_HAND) && !rule.gap) found.push(`${at} is checked only by hand, so gap must say what the builder does`);
      if (rule.source !== undefined) {
        const { title, url, read, quote } = rule.source;
        if (!text(title) || !/^https:\/\/\S+$/.test(url ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(read ?? "")) found.push(`${at}: a source needs a title, an https url, and the date it was read`);
        if (quote !== undefined && !text(quote)) found.push(`${at}: a source's quote must be text`);
      }
    }
  }
  if (seen.size === 0) found.push("there are no rules");
  return found;
}

/** A rule's checks in one line: each file once, with the names of its tests after it. */
function shown(checks) {
  const tests = new Map();
  const rest = [];
  for (const check of checks) {
    const [file, name] = check.split("#");
    if (check === BY_HAND) rest.push("By hand");
    else if (name === undefined) rest.push(`\`${file}\``);
    else tests.set(file, [...(tests.get(file) ?? []), `"${name}"`]);
  }
  return [...[...tests].map(([file, names]) => `\`${file}\`: ${names.join(", ")}`), ...rest].join("; ");
}

/** The page a builder reads. The same data always gives the same bytes. */
export function render(data) {
  const names = Object.fromEntries(data.levels.map((level) => [level.id, level.name]));
  const out = [
    `<!-- Rendered from ${DATA} by \`node scripts/behaviors.mjs\`. Edit the JSON. -->`,
    "",
    "# What this site does for a visitor",
    "",
    "A site people like shows the page at once, says where they are, tells the truth, works for everyone, and leaves them in charge. Most of that is a short list of rules a test can check. For each rule, this page says what the site already does, what checks it, and what is left for you. Keep each one true as the site grows.",
    "",
    "## Four levels",
    "",
    "| Level | What it means | Evidence |",
    "| --- | --- | --- |",
    ...data.levels.map((level) => `| **${level.name}**, ${level.kind} | ${level.means} | ${level.evidence} |`),
    "",
    "A release has to meet the two baseline levels, and every rule below serves one of them. Exceptional is how to work toward them. Timeless is earned over years.",
  ];
  for (const group of data.groups) {
    out.push("", `## ${group.name}`);
    for (const rule of group.rules) {
      out.push("", `### ${rule.rule}`, "", rule.why, "", `- **Level:** ${names[rule.level]}`, `- **Held by:** \`${rule.held_by}\``, `- **The site:** ${rule.how}`);
      out.push(`- **Checked by:** ${shown(rule.checks)}`);
      if (rule.gap) out.push(`- **Still yours:** ${rule.gap}`);
      if (rule.source) {
        const { title, url, read, quote } = rule.source;
        out.push(`- **Source:** [${title}](${url}), read ${read}${quote ? `: "${quote}"` : ""}`);
      }
    }
  }
  return out.join("\n") + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = load();
  const found = problems(data);
  for (const line of found) console.error(line);
  const page = render(data);
  if (process.argv.includes("--check")) {
    const current = existsSync(join(ROOT, PAGE)) ? readFileSync(join(ROOT, PAGE), "utf8") : "";
    if (current !== page) console.error(`${PAGE} is not what ${DATA} renders. Run node scripts/behaviors.mjs.`);
    process.exit(found.length || current !== page ? 1 : 0);
  }
  if (found.length) process.exit(1);
  writeFileSync(join(ROOT, PAGE), page);
  console.log(`Wrote ${PAGE}`);
}
