import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { budgets, checkOptional } from "../scripts/budgets.mjs";
import baseline from "./budgets.baseline.json" with { type: "json" };

const switches = readFileSync("src/site.ts", "utf8");
test("the disabled mascot leaves no code in dist", { skip: /mascot:\s*true/.test(switches) }, () => {
  const all = readdirSync("dist", { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  assert.ok(checkOptional("dist", all, readFileSync("dist/index.html", "utf8"), switches));
});

test("budgets stay at or below the baseline", () => {
  /** @type {Record<string, number>} */
  const ceilings = baseline;
  for (const [key, value] of Object.entries(budgets)) {
    assert.ok(Object.hasOwn(baseline, key), `budgets.${key} is missing from tests/budgets.baseline.json.`);
    const ceiling = ceilings[key];
    assert.ok(Number.isFinite(value), `budgets.${key} must be a finite number.`);
    assert.ok(Number.isFinite(ceiling), `The baseline for budgets.${key} must be a finite number.`);
    assert.ok(
      value <= ceiling,
      `budgets.${key} rose from ${ceiling} to ${value}. Cut the cost instead of raising the budget (AGENTS.md rule 5). Lowering a budget is fine; lower tests/budgets.baseline.json with it.`,
    );
  }

  for (const key of Object.keys(baseline)) {
    assert.ok(Object.hasOwn(budgets, key), `budgets.${key} was removed. Keep the budget (AGENTS.md rule 5).`);
  }
});

// The first paint waits for every file the page holds it on, and an @import holds it for one more. Each of these
// runs `node scripts/budgets.mjs` in a folder that has only a built home page and the switches file.
const BUDGETS = join(import.meta.dirname, "../scripts/budgets.mjs");
/** About 22 KB gzipped, because base64 of random bytes does not compress further than 3/4. */
const heavy = (/** @type {string} */ label) => `/* ${label} ${randomBytes(24_000).toString("base64")} */\n.${label} { color: red; }\n`;
/** @type {string[]} */
const folders = [];
test.after(() => folders.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/**
 * @param {string} head what goes in the page's head
 * @param {Record<string, string>} files more files of dist/, by path
 * @param {Record<string, string>} [env]
 */
function budgetsFor(head, files = {}, env = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "budgets-")));
  folders.push(dir);
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/site.ts"), "export const site = { world: false, mascot: false };\n");
  const written = { "index.html": `<!doctype html><html><head><meta charset="utf-8">${head}</head><body><p>Hello</p></body></html>`, ...files };
  for (const [path, text] of Object.entries(written)) {
    mkdirSync(join(dir, "dist", path, ".."), { recursive: true });
    writeFileSync(join(dir, "dist", path), text);
  }
  const ran = spawnSync(process.execPath, [BUDGETS], { cwd: dir, encoding: "utf8", timeout: 20_000, env: { ...process.env, ...env } });
  const out = ran.stdout + ran.stderr;
  return { status: ran.status, out, paint: Number(/first paint \(gz\)\s+([\d.]+)/.exec(out)?.[1] ?? Number.NaN) };
}

test("a page with no @import is unchanged: a small page passes and a blocking stylesheet is counted once", () => {
  const plain = budgetsFor("<style>p{margin:0}</style>");
  assert.equal(plain.status, 0, plain.out);
  const linked = budgetsFor('<link rel="stylesheet" href="/a.css">', { "a.css": "p{margin:0}" });
  assert.equal(linked.status, 1, "the paint-blocking file budget is 0, so a linked stylesheet fails it");
  assert.match(linked.out, /waits for: \/a\.css(?!,)/);
});

test("what holds the first paint is found however the page writes it, and nothing a script only talks about is", () => {
  const files = { "a.css": "p{margin:0}", "hold.js": 'import "./deep.js";', "deep.js": `/* ${randomBytes(24_000).toString("base64")} */`, "js/up.js": 'import{a}from"../deep.js";a()' };
  for (const [head, address] of [
    ["<link rel='stylesheet' href='/a.css'>", "/a.css"],
    ["<LINK HREF=/a.css REL=StyleSheet>", "/a.css"],
    ['<link title="a > b" rel="preload stylesheet" href="/a.css">', "/a.css"],
    ["<script src='/hold.js'></script>", "/hold.js"],
    ['<script src="/hold.js" type="text/ecmascript"></script>', "/hold.js"],
    ['<script type="module" blocking="render" src="/hold.js"></script>', "/hold.js"],
    ['<script type="module" blocking="render">import "./hold.js"</script>', "./hold.js"],
    ["<script type=module blocking=render>import{a}from'/js/up.js';a()</script>", "/js/up.js"],
    ["<style>@IMPORT URL('/a.css');</style>", "/a.css"],
    ["<STYLE MEDIA=screen>@Import '/a.css';</STYLE>", "/a.css"],
  ]) {
    const { status, out } = budgetsFor(head, files);
    assert.equal(status, 1, `${head}\n${out}`);
    assert.ok(out.includes(`the home page waits for: ${address}\n`), `${head}\n${out}`);
  }
  for (const holds of [' src="/hold.js">', '>import "./hold.js"', '>import "/js/up.js"', ' src="/js/up.js">', '>import /* note */ "/hold.js?v=1#x"', ' src="/hold.js?v=1">', '>export * from "/js/%75p.js"']) {
    assert.ok(budgetsFor(`<script type="module" blocking="render"${holds}</script>`, files).paint > 15, `a module that holds the paint brings what it imports: ${holds}`);
  }
  for (const head of [
    '<script>const page = "<style>@import \'ghost.css\'</style><link rel=stylesheet href=/ghost.css>";</script>',
    "<link rel='stylesheet' media='PRINT' href='/a.css'>",
    '<script type="module" src="/a.js"></script><script nomodule src="/old.js"></script><script type="text/html" src="/data.js"></script>',
    "<template><link rel=stylesheet href=/a.css></template>",
    '<script type="module" blocking="render">// import "/a.js"\nconst words = `import "/a.js"`; import("/a.js")</script>',
    '<script type="module">import "/a.js"</script><script blocking="render">const words = \'import "/a.js"\'</script>',
  ]) {
    const { status, out } = budgetsFor(head, { "a.css": "p{margin:0}" });
    assert.equal(status, 0, `${head}\n${out}`);
  }
});

test("an @import in a style element of the page holds the first paint, is counted, and is named", () => {
  const { status, out, paint } = budgetsFor('<style>@import url("/big.css");p{margin:0}</style>', { "big.css": heavy("big") });
  assert.equal(status, 1, out);
  assert.ok(paint > 20, `the imported file's ${paint} KB should count toward the first paint\n${out}`);
  assert.match(out, /paint-blocking files\s+1\b/);
  assert.match(out, /waits for: .*\/big\.css/);
});

test("an @import in a blocking stylesheet is followed, and so is the one inside that, once each even in a loop", () => {
  const { status, out, paint } = budgetsFor(
    '<link rel="stylesheet" href="/a.css">',
    { "a.css": '@import "b.css";\np{margin:0}', "b.css": `@import url('/c.css');\n@import "a.css";\n${heavy("b")}`, "c.css": heavy("c") },
  );
  assert.equal(status, 1, out);
  assert.ok(paint > 40, `b.css and c.css, about 22 KB each, should both count; the first paint was ${paint} KB\n${out}`);
  assert.match(out, /paint-blocking files\s+3\b/);
  assert.match(out, /\/a\.css, .*\/b\.css/);
});

test("two files that import each other are each counted once, and the check ends", () => {
  const { status, out, paint } = budgetsFor('<style>@import "/x.css";</style>', { "x.css": `@import "/y.css";\n${heavy("x")}`, "y.css": `@import "/x.css";\n${heavy("y")}` });
  assert.equal(status, 1, out);
  assert.ok(paint > 40 && paint < 50, `x.css and y.css, about 22 KB each, count once each; the first paint was ${paint} KB\n${out}`);
  assert.match(out, /paint-blocking files\s+2\b/);
});

for (const [form, text] of /** @type {const} */ ([
  ["url() with no quotes", "@import url(/big.css);"],
  ["url() with single quotes and a layer", "@import url('/big.css') layer(base);"],
  ["a string with a media query", '@import "/big.css" screen and (min-width: 1px);'],
  ["a string with supports()", '@import "/big.css" supports(display: grid);'],
  ["a path with no slash, read from the page's folder", '@import "big.css";'],
])) {
  test(`an @import written as ${form} is found`, () => {
    const { out, paint } = budgetsFor(`<style>${text}</style>`, { "big.css": heavy("big") });
    assert.ok(paint > 20, `${text} was not counted: first paint ${paint} KB\n${out}`);
  });
}

test("an @import for print does not hold the paint, and a stylesheet that is not blocking is not followed", () => {
  const { out, paint } = budgetsFor(
    '<style>@import "/big.css" print; @import "/big.css" layer(a) supports(display: grid) print;</style><link rel="stylesheet" href="/later.css" media="print">',
    { "big.css": heavy("big"), "later.css": '@import "/big.css";' },
  );
  assert.ok(paint < 1, `nothing here holds the paint, yet it counted ${paint} KB\n${out}`);
  assert.doesNotMatch(out, /big\.css/);
});

test("the word @import in a comment, a string, or a noscript is not an import", () => {
  const { status, out } = budgetsFor('<style>/* @import "/big.css"; */ p::after { content: "@import \\"/big.css\\";" }</style><noscript><style>@import "/big.css";</style></noscript>', { "big.css": heavy("big") });
  assert.equal(status, 0, out);
});

test("an @import to another site fails and names its address, because its size and speed are not known", () => {
  for (const address of ["https://example.com/fonts.css", "//example.com/fonts.css", "http://example.org/a.css"]) {
    const { status, out } = budgetsFor(`<style>@import url("${address}");</style>`);
    assert.equal(status, 1, out);
    assert.match(out, new RegExp(`FAIL .*${address.replace(/[./]/g, "\\$&")}.*outside this site`), out);
  }
});

test("an @import of a file that dist/ does not hold fails and names the file", () => {
  const { status, out } = budgetsFor('<style>@import "/gone.css";</style>');
  assert.equal(status, 1, out);
  assert.match(out, /FAIL .*\/gone\.css.*not in dist/);
});

test("a path under the site's base finds the file at the top of dist/", () => {
  const { out, paint } = budgetsFor('<style>@import "/docs/big.css";</style>', { "big.css": heavy("big") }, { BASE: "/docs/" });
  assert.ok(paint > 20, out);
  assert.doesNotMatch(out, /not in dist/);
});

test("an @import that leaves dist/ with .. is outside this site, and style the page cannot parse is reported, not crashed on", () => {
  const leaves = budgetsFor('<style>@import "../../secret.css";</style>');
  assert.equal(leaves.status, 1, leaves.out);
  assert.match(leaves.out, /FAIL .*\.\.\/\.\.\/secret\.css.*outside this site/);
  const broken = budgetsFor("<style>p { color: red;</style>");
  assert.equal(broken.status, 1, broken.out);
  assert.match(broken.out, /FAIL the first paint could not be counted, because the home page: /);
});
