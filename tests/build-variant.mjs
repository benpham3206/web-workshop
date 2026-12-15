// Builds the site again in a temporary copy of this folder, with its own environment and its own files,
// so a test can read pages built for another address, another base path, or another product. The copy
// shares this folder's node_modules and leaves this folder's dist/ alone. A symlinked node_modules breaks
// Astro's module paths unless Vite keeps the link's own path (resolve.preserveSymlinks), so the copy builds
// with a config that adds only that.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EXAMPLE, renderFacts } from "../scripts/facts.mjs";

/** @import { Facts } from "../src/lib/facts.ts" */

const SKIP = new Set(["node_modules", "dist", ".astro", ".git", "dist-site", "test-results", "shots", ".ci-local"]);

/**
 * @typedef {object} Variant
 * @property {Record<string, string | undefined>} [env] set for the build; a value of undefined removes the variable
 * @property {(facts: Facts) => Facts} [facts] changes the example's facts; the three fact files are written to match
 * @property {Record<string, string | Buffer>} [files] more files in the copy, by path
 */

/**
 * @param {Variant} variant
 * @returns {string} the folder holding the copy; its build is in dist/ there
 */
export function buildVariant({ env = {}, facts, files = {} }) {
  const dir = mkdtempSync(join(tmpdir(), "variant-"));
  cpSync(process.cwd(), dir, { recursive: true, filter: (from) => !SKIP.has(from.split("/").at(-1) ?? "") });
  symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules"));
  const written = { ...(facts ? renderFacts(facts(structuredClone(EXAMPLE))) : {}), ...files };
  for (const [path, text] of Object.entries(written)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  writeFileSync(join(dir, "variant.config.mjs"), 'import base from "./astro.config.mjs";\nexport default { ...base, vite: { ...base.vite, resolve: { preserveSymlinks: true } } };\n');
  /** @type {NodeJS.ProcessEnv} */
  const buildEnv = { ...process.env, ...env };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete buildEnv[key];
  execFileSync(join(dir, "node_modules/.bin/astro"), ["build", "--config", "./variant.config.mjs"], { cwd: dir, env: buildEnv, stdio: "pipe" });
  return dir;
}
