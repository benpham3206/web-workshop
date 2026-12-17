// notices.txt names every file the built site carries, and the license of each package, font, and picture
// that came from someone else. The build writes it from dist/, so this suite reads dist/ back and also
// feeds the writer small fixture sites, one for each way a file could ship without a name.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildNotices, namedFiles } from "../scripts/notices.mjs";

/** @type {string[]} */
const made = [];
after(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/**
 * A small site: a project folder with the files given, and a dist/ with the files given. A value is the file's text.
 * @param {{ project?: Record<string, string>, dist?: Record<string, string> }} files
 */
function site({ project = {}, dist = {} }) {
  const root = mkdtempSync(join(tmpdir(), "notices-"));
  made.push(root);
  /** @type {[string, Record<string, string>][]} */
  const groups = [[root, project], [join(root, "dist"), dist]];
  for (const [base, group] of groups) {
    mkdirSync(base, { recursive: true });
    for (const [path, text] of Object.entries(group)) {
      mkdirSync(dirname(join(base, path)), { recursive: true });
      writeFileSync(join(base, path), text);
    }
  }
  return { root, dist: join(root, "dist") };
}

const given = (/** @type {{ root: string, dist: string }} */ folder, /** @type {Record<string, string[]>} */ shipped = {}, more = {}) => ({
  dist: folder.dist, root: folder.root, name: "Example", shipped, generated: {}, ...more,
});


// The real build. `make verify` builds before it runs the tests, so dist/ is there.
const dist = "dist";
const built = () => (existsSync(join(dist, "index.html")) ? readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(dist.length + 1).split("\\").join("/")) : []);


test("a font with no license is a problem that names the font", () => {
  const folder = site({ project: { "public/fonts/Face.woff2": "font" }, dist: { "fonts/Face.woff2": "font", "index.html": "" } });
  const { problems } = buildNotices(given(folder));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /fonts\/Face\.woff2/);
  assert.match(problems[0], /license/);
});

test("a package with no license is a problem, and so is a vendored folder with none", () => {
  const folder = site({
    project: { "node_modules/nolicense/package.json": JSON.stringify({ name: "nolicense", version: "0.0.1" }), "vendor/bare/code.ts": "x" },
    dist: { "_astro/a.js": "x", "index.html": "" },
  });
  const { problems } = buildNotices(given(folder, {
    "_astro/a.js": [join(folder.root, "node_modules/nolicense/index.js"), join(folder.root, "vendor/bare/code.ts")],
  }));
  assert.equal(problems.length, 2, problems.join("\n"));
  assert.match(problems.join("\n"), /nolicense 0\.0\.1/);
  assert.match(problems.join("\n"), /vendor\/bare/);
});

test("dist/notices.txt names every file in dist, and no file that is not there", () => {
  const files = built();
  assert.ok(files.includes("notices.txt"), "the build writes notices.txt");
  const named = namedFiles(readFileSync(join(dist, "notices.txt"), "utf8"));
  assert.deepEqual(named, files.filter((file) => file !== "notices.txt").sort());
});
