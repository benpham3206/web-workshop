// Runs the factory's tests while noting what each one reads, then fails when a test that reads a document has
// no mutant. A mutant breaks a document on purpose, and its test has to fail. A test that reads a document and
// has none could pass with the document wrong, and nobody would know. The reads are noted as the tests run, so a
// test written tomorrow is held to this without anyone adding it to a list.
//
//   node tooling/mutants-owed.mjs [--mutants tooling/mutants.json] [--root .] <test files>
//
// It prints the tests' own output, then one line for each test that owes a mutant, and exits with 1 when a test
// failed or one owes a mutant. `make factory` runs it. tooling/document-reads.mjs notes the reads.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * What each test owes: the tests that read a document with no mutant named for them, and the reads made outside any test.
 * @param {{ test: string | null, read: string }[]} reads
 * @param {{ test: string }[]} mutants
 */
export function owed(reads, mutants) {
  const covered = new Set(mutants.map((mutant) => mutant.test));
  /** @type {Map<string, Set<string>>} */
  const lacking = new Map();
  /** @type {Set<string>} */
  const outside = new Set();
  for (const { test, read } of reads) {
    if (test === null) outside.add(read);
    else if (!covered.has(test)) lacking.set(test, (lacking.get(test) ?? new Set()).add(read));
  }
  return {
    lacking: [...lacking].map(([test, documents]) => `${test} reads ${[...documents].sort().join(", ")} and no mutant in the mutants file names it`),
    outside: [...outside].sort().map((read) => `${read} is read outside any test, so no mutant can be matched to the test that needs it. Read it inside that test.`),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (/** @type {string} */ name, /** @type {string} */ fallback) => {
    const at = args.indexOf(name);
    return at === -1 ? fallback : args.splice(at, 2)[1];
  };
  const root = resolve(option("--root", process.cwd()));
  const mutantsFile = resolve(root, option("--mutants", "tooling/mutants.json"));
  const folder = mkdtempSync(join(tmpdir(), "reads-"));
  const noted = join(folder, "reads.jsonl");
  writeFileSync(noted, "");
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, DOCUMENT_READS: noted, DOCUMENT_ROOT: root };
  delete env.NODE_TEST_CONTEXT;
  const ran = spawnSync(process.execPath, ["--import", join(HERE, "document-reads.mjs"), "--test", ...args], { cwd: root, env, stdio: "inherit" });
  const reads = readFileSync(noted, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  rmSync(folder, { recursive: true, force: true });
  const { lacking, outside } = owed(reads, JSON.parse(readFileSync(mutantsFile, "utf8")).mutants);
  for (const line of [...lacking, ...outside]) console.log(`mutants owed: ${line}`);
  if (!lacking.length && !outside.length) console.log(`mutants owed: each of the ${new Set(reads.map((read) => read.test)).size} tests that read a document has a mutant.`);
  process.exit(ran.status === 0 && !lacking.length && !outside.length ? 0 : 1);
}
