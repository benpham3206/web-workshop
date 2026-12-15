// `make verify` type-checks and lints every script and test, and a bad line in one stops it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ESLint } from "eslint";
import { ROOT } from "../lib/inputs.mjs";

const eslint = new ESLint({ cwd: ROOT });

/** The rules that refuse a text, read as a test file of this repository. */
async function refusedBy(/** @type {string} */ text) {
  const [result] = await eslint.lintText(text, { filePath: join(ROOT, "tests/scratch.test.mjs") });
  return [...new Set(result.messages.map((message) => message.ruleId ?? message.message))].sort();
}

test("the type check and the lint each read every .mjs file outside vendor/", async (t) => {
  if (!existsSync(join(ROOT, ".git"))) return t.skip("not a git checkout");
  const listed = execFileSync("git", ["ls-files", "-z", "--deduplicate", "--cached", "--others", "--exclude-standard", "*.mjs"], { cwd: ROOT, encoding: "utf8" })
    .split("\0").filter((path) => path && !path.startsWith("vendor/") && existsSync(join(ROOT, path))).sort();
  assert.ok(listed.includes("astro.config.mjs") && listed.includes("tests/site.test.mjs"), "the list of files is wrong");

  const typed = execFileSync("npx", ["tsc", "-p", "tsconfig.tools.json", "--listFilesOnly"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((path) => path.endsWith(".mjs")).map((path) => relative(ROOT, path)).filter((path) => !path.startsWith("node_modules/")).sort();
  assert.deepEqual(typed, listed, "the type check reads another set of files");

  const linted = (await eslint.lintFiles(["**/*.mjs"])).map((result) => relative(ROOT, result.filePath)).sort();
  assert.deepEqual(linted, listed, "the lint reads another set of files");
});

test("make verify runs the type check and the lint before it builds", () => {
  const printed = execFileSync("make", ["-n", "verify"], { cwd: ROOT, encoding: "utf8", env: { ...process.env, MAKEFLAGS: "", MFLAGS: "" } });
  const build = printed.indexOf("npx astro build");
  for (const command of ["npx tsc -p tsconfig.tools.json", 'npx eslint --max-warnings 0 "**/*.mjs"']) {
    const at = printed.indexOf(command);
    assert.ok(at >= 0 && at < build, `make verify does not run ${command} before the build`);
  }
});

test("the type check refuses a wrong type and a parameter with no type", (t) => {
  // Inside the repository, so the scratch project finds the installed types.
  mkdirSync(join(ROOT, "dist-site"), { recursive: true });
  const folder = mkdtempSync(join(ROOT, "dist-site", "checks-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, "tsconfig.json"), JSON.stringify({ extends: "../../tsconfig.tools.json", include: [], files: ["bad.mjs"] }));
  writeFileSync(join(folder, "bad.mjs"), '/** @type {number} */\nexport const count = "one";\nexport const twice = (value) => value * 2;\n');
  const run = spawnSync("npx", ["tsc", "-p", folder, "--pretty", "false"], { cwd: ROOT, encoding: "utf8" });
  assert.notEqual(run.status, 0, "the type check passed a file with two type errors");
  assert.match(run.stdout, /bad\.mjs\(2,14\): error TS2322: Type 'string' is not assignable to type 'number'\./);
  assert.match(run.stdout, /bad\.mjs\(3,23\): error TS7006: Parameter 'value' implicitly has an 'any' type\./);
});

test("the lint refuses a catch that does nothing, whether or not a comment sits in it", async () => {
  assert.deepEqual(await refusedBy('try { JSON.parse("x"); } catch {}\n'), ["no-empty", "no-restricted-syntax"]);
  assert.deepEqual(await refusedBy('try { JSON.parse("x"); } catch { /* absent */ }\n'), ["no-restricted-syntax"]);
  assert.deepEqual(await refusedBy('await fetch("/").catch(() => {});\n'), ["no-restricted-syntax"]);
  assert.deepEqual(await refusedBy('try { JSON.parse("x"); } catch (error) { console.error(error); }\n'), []);
});

test("the lint refuses a fixed wait anywhere but in the one helper that names it", async () => {
  assert.deepEqual(await refusedBy("export const run = async (page) => { await page.waitForTimeout(500); };\n"), ["no-restricted-syntax"]);
  assert.deepEqual(await refusedBy("export const nothingHappensFor = (page, ms) => page.waitForTimeout(ms);\n"), []);
});

test("no comment turns a rule or the type check off", async () => {
  const disabled = await refusedBy('try { JSON.parse("x"); } catch { /* absent */ } // eslint-disable-line\n');
  assert.ok(disabled.includes("no-restricted-syntax"), `a disable comment hid the empty catch: ${disabled}`);
  for (const directive of ["ignore", "expect-error", "nocheck"]) {
    assert.deepEqual(await refusedBy(`// @ts-${directive}\nexport const one = 1;\n`), ["no-warning-comments"], directive);
  }
});
