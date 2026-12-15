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

const pkg = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ extra = {}) => JSON.stringify({ name, version: "1.2.3", license: "MIT", ...extra });
const given = (/** @type {{ root: string, dist: string }} */ folder, /** @type {Record<string, string[]>} */ shipped = {}, more = {}) => ({
  dist: folder.dist, root: folder.root, name: "Example", shipped, generated: {}, ...more,
});

test("every file in dist is named, and each package's license text is quoted", () => {
  const folder = site({
    project: {
      "node_modules/leftpad/package.json": pkg("leftpad"),
      "node_modules/leftpad/LICENSE": "MIT License\n\nCopyright (c) Someone\n",
      "node_modules/@scope/thing/package.json": pkg("@scope/thing", { license: "ISC" }),
      "node_modules/@scope/thing/LICENSE.md": "ISC License\n",
      "vendor/kit/LICENSE": "MIT License\n\nCopyright (c) The Kit's authors\n",
      "src/own.ts": "export {}",
      "public/favicon.svg": "<svg/>",
    },
    dist: { "index.html": "<html></html>", "favicon.svg": "<svg/>", "_astro/a.js": "x", "rss.xml": "<rss/>" },
  });
  const { text, problems } = buildNotices(given(folder, {
    "_astro/a.js": [join(folder.root, "node_modules/leftpad/index.js"), join(folder.root, "node_modules/@scope/thing/lib/x.js"), join(folder.root, "vendor/kit/a.ts"), join(folder.root, "src/own.ts"), "\0virtual:thing", "astro:scripts/page.js"],
  }, { generated: { "rss.xml": "Written by the build from this site's notes." } }));
  assert.deepEqual(problems, []);
  assert.deepEqual(namedFiles(text), ["_astro/a.js", "favicon.svg", "index.html", "rss.xml"]);
  assert.match(text, /leftpad 1\.2\.3 \(MIT\)/);
  assert.match(text, /@scope\/thing 1\.2\.3 \(ISC\)/);
  assert.match(text, /vendor\/kit/);
  assert.match(text, /Copyright \(c\) Someone/);
  assert.match(text, /Copyright \(c\) The Kit's authors/);
  assert.match(text, /^## Fonts\n {2}None\./m, "no font ships, and the file says so");
  assert.match(text, /favicon\.svg\n {4}From public\/favicon\.svg\. License: none stated in this site's files\./);
});

test("the same site gives the same notices twice", () => {
  const folder = site({ project: { "node_modules/a/package.json": pkg("a"), "node_modules/a/LICENSE": "MIT" }, dist: { "_astro/a.js": "x", "index.html": "" } });
  const one = buildNotices(given(folder, { "_astro/a.js": [join(folder.root, "node_modules/a/i.js")] }));
  const two = buildNotices(given(folder, { "_astro/a.js": [join(folder.root, "node_modules/a/i.js")] }));
  assert.equal(one.text, two.text);
});

test("a font with no license is a problem that names the font", () => {
  const folder = site({ project: { "public/fonts/Face.woff2": "font" }, dist: { "fonts/Face.woff2": "font", "index.html": "" } });
  const { problems } = buildNotices(given(folder));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /fonts\/Face\.woff2/);
  assert.match(problems[0], /license/);
});

test("a font passes when a license file sits beside it, and the notices quote it", () => {
  const sidecar = site({ project: { "public/fonts/Face.woff2": "font", "public/fonts/Face.woff2.license": "SIL Open Font License 1.1, by The Face Authors\n" }, dist: { "fonts/Face.woff2": "font", "fonts/Face.woff2.license": "SIL Open Font License 1.1, by The Face Authors\n" } });
  const one = buildNotices(given(sidecar));
  assert.deepEqual(one.problems, []);
  assert.match(one.text, /Face\.woff2\n {4}From public\/fonts\/Face\.woff2\. License: SIL Open Font License 1\.1, by The Face Authors/);
  const folder = site({ project: { "public/fonts/Face.woff2": "font", "public/fonts/OFL.txt": "SIL Open Font License 1.1\n\nCopyright The Face Authors\n" }, dist: { "fonts/Face.woff2": "font", "fonts/OFL.txt": "x" } });
  const two = buildNotices(given(folder));
  assert.deepEqual(two.problems, []);
  assert.match(two.text, /Copyright The Face Authors/);
});

test("a font that comes out of the build with a hash is traced to its source", () => {
  const folder = site({ project: { "src/assets/Face.woff2": "font", "src/assets/Face.woff2.license": "OFL 1.1\n" }, dist: { "_astro/Face.Dk3x9.woff2": "font" } });
  const { problems, text } = buildNotices(given(folder));
  assert.deepEqual(problems, []);
  assert.match(text, /From src\/assets\/Face\.woff2\. License: OFL 1\.1/);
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

test("a package with a license id and no license file is named with its id alone", () => {
  const folder = site({ project: { "node_modules/idonly/package.json": pkg("idonly", { license: "Apache-2.0" }) }, dist: { "_astro/a.js": "x" } });
  const { problems, text } = buildNotices(given(folder, { "_astro/a.js": [join(folder.root, "node_modules/idonly/i.js")] }));
  assert.deepEqual(problems, []);
  assert.match(text, /idonly 1\.2\.3 \(Apache-2\.0\)/);
  assert.match(text, /no license file in the package/);
});

test("a script with no record of its modules, and a file of a kind the notices do not know, are problems", () => {
  const folder = site({ dist: { "_astro/mystery.js": "x", "_astro/data.bin": "x", "index.html": "" } });
  const { problems } = buildNotices(given(folder));
  assert.equal(problems.length, 2, problems.join("\n"));
  assert.match(problems.join("\n"), /_astro\/mystery\.js/);
  assert.match(problems.join("\n"), /_astro\/data\.bin/);
});

test("the Astro runtime is named when a page carries an inline script, and not for a data block", () => {
  const withScript = site({ project: { "node_modules/astro/package.json": pkg("astro"), "node_modules/astro/LICENSE": "MIT astro" }, dist: { "index.html": "<script>run()</script>" } });
  assert.match(buildNotices(given(withScript)).text, /astro 1\.2\.3 \(MIT\)/);
  const data = site({ project: { "node_modules/astro/package.json": pkg("astro"), "node_modules/astro/LICENSE": "MIT astro" }, dist: { "index.html": '<script type="application/ld+json">{}</script>' } });
  assert.doesNotMatch(buildNotices(given(data)).text, /astro 1\.2\.3/);
});

test("a file the build says it generated is named with what it came from, and one that is not in dist is a problem", () => {
  const folder = site({ dist: { "share.png": "png", "index.html": "" } });
  const ok = buildNotices(given(folder, {}, { generated: { "share.png": "Drawn by the build from this site's name, one line, colors, and mark." } }));
  assert.deepEqual(ok.problems, []);
  assert.match(ok.text, /share\.png\n {4}Drawn by the build/);
  const missing = buildNotices(given(folder, {}, { generated: { "share.png": "x", "gone.png": "y" } }));
  assert.match(missing.problems.join("\n"), /gone\.png/);
});

// The real build. `make verify` builds before it runs the tests, so dist/ is there.
const dist = "dist";
const built = () => (existsSync(join(dist, "index.html")) ? readdirSync(dist, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(dist.length + 1).split("\\").join("/")) : []);

test("dist/notices.txt names every file in dist, and no file that is not there", () => {
  const files = built();
  assert.ok(files.includes("notices.txt"), "the build writes notices.txt");
  const named = namedFiles(readFileSync(join(dist, "notices.txt"), "utf8"));
  assert.deepEqual(named, files.filter((file) => file !== "notices.txt").sort());
});

test("dist/notices.txt quotes a license for every package in the site's scripts", () => {
  const text = readFileSync(join(dist, "notices.txt"), "utf8");
  const packages = [...text.matchAll(/^ {4}(\S+) \d[^ ]* \(([^)]+)\)$/gm)];
  assert.ok(packages.length > 0, "the site ships React, so the notices name at least one package");
  for (const [, name] of packages) assert.ok(new RegExp(`^### ${name.replace(/[/@.]/g, "\\$&")} \\d`, "m").test(text), `${name} has no license section`);
  assert.ok(text.includes("react"), "the island's React is named");
});

test("a package a parent folder installed is found, as it is for a site kept as one package of several", () => {
  const folder = site({
    project: { "node_modules/astro/package.json": pkg("astro"), "node_modules/astro/LICENSE": "MIT License\n", "site/src/own.ts": "export {}" },
    dist: { "index.html": "<html><script>var a=1</script></html>", "_astro/a.js": "x" },
  });
  const here = { root: join(folder.root, "site"), dist: folder.dist };
  const { text, problems } = buildNotices(given(here, { "_astro/a.js": ["astro:scripts/page.js", join(folder.root, "site/src/own.ts")] }));
  assert.deepEqual(problems, []);
  assert.match(text, /Carries inline scripts from astro 1\.2\.3 \(MIT\)/);
  assert.match(text, /### astro 1\.2\.3 \(MIT\)/);
});
