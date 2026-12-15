// Runs one test of one file and fails unless exactly that test ran and passed. It is the command that
// tooling/mutants.json hands to vendor/app-workshop/mutants.py, which breaks a file in a copy of the
// repository and runs this to see whether the test notices. A test that was skipped, or that matched
// nothing, would exit 0 and read as a test that missed the break, so this fails on both.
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
const readsDist = file.startsWith("tests/");
if ((readsDist && !existsSync("dist")) || BUILDS_A_SITE.includes(file)) {
  if (lstatSync("node_modules", { throwIfNoEntry: false })?.isSymbolicLink()) {
    const real = readlinkSync("node_modules");
    unlinkSync("node_modules");
    const cloned = spawnSync("cp", platform() === "darwin" ? ["-Rc", real, "node_modules"] : ["-R", "--reflink=auto", real, "node_modules"], { encoding: "utf8" });
    if (cloned.status !== 0) {
      console.log(`one-test: the packages could not be copied, so ${file} could not run.\n${cloned.stderr}`);
      process.exit(1);
    }
  }
  const built = readsDist && !existsSync("dist") ? spawnSync("npx", ["astro", "build"], { encoding: "utf8", env }) : { status: 0, stdout: "", stderr: "" };
  if (built.status !== 0) {
    console.log(`one-test: the build failed, so ${file} could not run.\n${built.stdout}${built.stderr}`);
    process.exit(1);
  }
}

const pattern = `^${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`;
const test = ["--test", "--test-reporter=tap", `--test-name-pattern=${pattern}`, file];
const served = file === "tests/site.test.mjs";
const ran = served
  ? spawnSync(process.execPath, ["scripts/serve.mjs", process.execPath, ...test], { encoding: "utf8", env })
  : spawnSync(process.execPath, test, { encoding: "utf8", env });
const output = ran.stdout + ran.stderr;
const count = (/** @type {string} */ word) => Number(new RegExp(`^# ${word} (\\d+)$`, "m").exec(output)?.[1] ?? Number.NaN);
const [tests, pass, skipped] = [count("tests"), count("pass"), count("skipped")];
// A name that matches no test makes Node report the file as one passing test, so the line must be the test's own.
const reported = output.split("\n").map((line) => /^(?:not )?ok \d+ - (.*)$/.exec(line)?.[1]).filter((line) => line !== undefined);
if (ran.status === 0 && tests === 1 && pass === 1 && skipped === 0 && reported.length === 1 && reported[0] === name) process.exit(0);
console.log(output);
console.log(ran.status === 0
  ? `one-test: ${tests} tests ran, ${pass} passed, and ${skipped} were skipped. "${name}" in ${file} must run once and pass.`
  : `one-test: "${name}" in ${file} failed.`);
process.exit(1);
