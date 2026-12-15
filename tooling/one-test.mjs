// Runs one test of one file and says what happened by its exit code. It is the command that
// tooling/mutants.json hands to vendor/app-workshop/mutants.py, which breaks a file in a copy of the
// repository and runs this to see whether the test notices.
//
//   0   the test ran and passed, so it did not notice the break
//   1   the test ran and failed, so it noticed
//   75  the test did not run: it was skipped, was not found, or could not start, or a hook, the build, or the
//       copy of the packages around it failed. The runner reads 75 as "not run" and fails the mutant,
//       because a break the test never looked at is not a break the test caught.
//   2   no test was named
//
//   node tooling/one-test.mjs "tests/canon.test.mjs::dist speaks only canon words"
//
// A test under tests/ reads the built site, and the copy has none, so it builds first. The browser tests
// in tests/site.test.mjs also get the built site served, as `make test` does.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readlinkSync, unlinkSync } from "node:fs";
import { platform } from "node:os";

const [file, ...parts] = (process.argv[2] ?? "").split("::");
const name = parts.join("::");
if (!file || !name) {
  console.error('one-test: give the test as "<file>::<name>".');
  process.exit(2);
}

// The runner's own variables would make a test run inside this one report to it, and exit 0.
const env = { ...process.env };
for (const variable of ["NODE_TEST_CONTEXT", "MAKEFLAGS", "MFLAGS", "MAKELEVEL"]) delete env[variable];

// Astro cannot build with its packages behind a link that leaves the folder, which is what the copy holds.
// The copy gets its own clone of them, which costs a few seconds and no disk where the system clones files.
// The link goes, never the folder it points at. A factory test that builds a site of its own needs the clone
// and not a build of the copy.
const BUILDS_A_SITE = ["tooling/tests/old-pages.test.mjs"];
const DID_NOT_RUN = 75;
// A site test reads the build in dist/, except the ones in these files, which make what they read. A build
// takes longer than any of them. If one of them starts to read dist/, its test fails with nothing broken, and
// the runner says its baseline is wrong.
const READS_NO_BUILD = ["budgets", "checks", "html", "live-check", "prune", "publish", "share-facts"].map((name) => `tests/${name}.test.mjs`);
const readsDist = file.startsWith("tests/") && !READS_NO_BUILD.includes(file);
if ((readsDist && !existsSync("dist")) || BUILDS_A_SITE.includes(file)) {
  if (lstatSync("node_modules", { throwIfNoEntry: false })?.isSymbolicLink()) {
    const real = readlinkSync("node_modules");
    unlinkSync("node_modules");
    const cloned = spawnSync("cp", platform() === "darwin" ? ["-Rc", real, "node_modules"] : ["-R", "--reflink=auto", real, "node_modules"], { encoding: "utf8" });
    if (cloned.status !== 0) {
      console.log(`one-test: the packages could not be copied, so ${file} could not run.\n${cloned.stderr}`);
      process.exit(DID_NOT_RUN);
    }
  }
  const built = readsDist && !existsSync("dist") ? spawnSync("npx", ["astro", "build"], { encoding: "utf8", env }) : { status: 0, stdout: "", stderr: "" };
  if (built.status !== 0) {
    console.log(`one-test: the build failed, so ${file} could not run.\n${built.stdout}${built.stderr}`);
    process.exit(DID_NOT_RUN);
  }
}

const pattern = `^${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`;
const test = ["--test", "--test-reporter=tap", `--test-name-pattern=${pattern}`, file];
const served = file === "tests/site.test.mjs";
// A failed comparison of two long texts prints both. Node stops a child at 1 MB of output unless told otherwise,
// and a test stopped that way would read as one that could not start.
const ran = spawnSync(process.execPath, served ? ["scripts/serve.mjs", process.execPath, ...test] : test, { encoding: "utf8", env, maxBuffer: 256 * 1024 * 1024 });
const output = ran.stdout + ran.stderr;
const shown = output.length > 40_000 ? `${output.slice(0, 20_000)}\n[${output.length - 40_000} characters left out]\n${output.slice(-20_000)}` : output;
const count = (/** @type {string} */ word) => Number(new RegExp(`^# ${word} (\\d+)$`, "m").exec(output)?.[1] ?? Number.NaN);
const [tests, pass] = [count("tests"), count("pass")];
// The top-level lines of the report. A name that matches no test makes Node report the file as one passing
// test, and a file that cannot load is reported as one failing test with the file's own name, so only a line
// that carries the test's name is the test. A skipped or to-do test ends its line with "# SKIP" or "# TODO",
// which is a note and not part of the name.
const lines = output.split("\n").flatMap((line) => {
  const found = /^(not )?ok \d+ - (.*?)(?: # (SKIP|TODO)\b.*)?$/.exec(line);
  return found ? [{ failed: found[1] !== undefined, name: found[2], note: found[3] }] : [];
});
const mine = lines.filter((line) => line.name === name);
// A before hook that fails takes the test's line and the test's own code never runs. An after hook that fails says
// nothing about what the test found.
const hook = /^ {2}failureType: '(?:hookFailed|cancelledByParent)'$/m.test(output);
if (ran.error || mine.length !== 1 || lines.length !== 1 || tests !== 1 || mine[0].note !== undefined || hook) {
  console.log(shown);
  const why = ran.error ? `could not start: ${ran.error.message}`
    : mine[0]?.note ? `the test was marked ${mine[0].note}`
    : hook ? "a hook before or after it failed, and not the test"
      : mine.length === 0 ? `no test is named that, or the file could not start (it reported ${lines.map((line) => `"${line.name}"`).join(", ") || "nothing"})`
        : `${tests} tests ran, and "${name}" must be the only one`;
  console.log(`one-test: "${name}" in ${file} did not run, so it caught nothing: ${why}.`);
  process.exit(DID_NOT_RUN);
}
if (!mine[0].failed && ran.status === 0 && pass === 1) process.exit(0);
console.log(shown);
console.log(`one-test: "${name}" in ${file} failed.`);
process.exit(1);
