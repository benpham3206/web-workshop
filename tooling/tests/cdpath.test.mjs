// A builder's shell can set CDPATH, and then `cd site` goes to a folder of that name somewhere else
// and prints it. `make site` would run `npm ci` and `make verify` there, in another project. Make
// hands its recipes the shell's environment, so the Makefile takes CDPATH out of it for all of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJson, resolveInputs, ROOT } from "../lib/inputs.mjs";
import { generate } from "../lib/manifest.mjs";

/** @type {string[]} */
const scratch = [];
const folder = () => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "web-workshop-")));
  scratch.push(path);
  return path;
};
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })));

/** What a recipe sees in CDPATH, when the shell that started make has it set. The probe is a second
    makefile because the make on a Mac, 3.81, has no --eval.
    @param {string} cwd */
function cdpathInRecipe(cwd) {
  const probe = join(folder(), "probe.mk");
  writeFileSync(probe, "probe:\n\t@printf '%s' \"$$CDPATH\"\n");
  const run = spawnSync("make", ["--no-print-directory", "-s", "-f", "Makefile", "-f", probe, "probe"], {
    cwd, encoding: "utf8", env: { ...process.env, CDPATH: "/somewhere/else" },
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test("make gives its recipes no CDPATH, in the workshop and in a generated site", () => {
  assert.equal(cdpathInRecipe(ROOT), "", "the workshop's Makefile passed CDPATH on");
  const project = join(folder(), "site");
  generate(resolveInputs(readJson(join(ROOT, "tooling/tests/fixtures/site-only/product.json"))), project);
  assert.equal(cdpathInRecipe(project), "", "a generated site's Makefile passed CDPATH on");
});

test("make site runs npm in the new site, though CDPATH names a folder with the same relative path", () => {
  const output = `dist-site/cdpath-probe-${process.pid}`;
  const decoy = folder();
  mkdirSync(join(decoy, output), { recursive: true });
  const bin = join(folder(), "bin");
  mkdirSync(bin);
  const record = join(folder(), "where-npm-ran");
  // A stand-in for npm that says where it ran and then fails, so the recipe stops there.
  writeFileSync(join(bin, "npm"), `#!/bin/sh\npwd -P > "${record}"\nexit 1\n`);
  chmodSync(join(bin, "npm"), 0o755);
  try {
    spawnSync("make", ["--no-print-directory", "site", `OUTPUT=${output}`, "PRODUCT=tooling/tests/fixtures/site-only/product.json"], {
      cwd: ROOT, encoding: "utf8", env: { ...process.env, CDPATH: decoy, PATH: `${bin}:${process.env.PATH}` },
    });
    assert.equal(readFileSync(record, "utf8").trim(), join(realpathSync(ROOT), output));
  } finally {
    rmSync(join(ROOT, output), { recursive: true, force: true });
  }
});
