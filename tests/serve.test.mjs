// The address the browser tests read is this folder's, whatever else is serving on this machine.
// Each test runs scripts/serve.mjs in a folder of its own with a stand-in for Astro, because
// `astro preview stop` in this folder would stop the server these tests run beside.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SERVES = `import { createServer } from "node:http";
import { basename } from "node:path";
const [, , command, flag, port] = process.argv;
if (command === "preview" && flag === "--port") {
  const site = createServer((_, answer) => answer.end(basename(process.cwd())));
  site.listen(Number(port), "localhost", () => console.log("Local http://localhost:" + site.address().port + "/"));
}
`;
// Astro when another program took the port first: that program answers there, and the site is on the next one.
const MOVES = `import { createServer } from "node:http";
if (process.argv[3] === "--port") createServer((_, answer) => answer.end("another site")).listen(Number(process.argv[4]), "localhost", () => {
  process.argv[4] = "0";
  import("./site.mjs");
});
`;

/** Runs the script in `site`, a path inside a new folder that holds the stand-in Astro, or none when `astro` is empty.
    @type {(t: import("node:test").TestContext, astro: string, command: string[], env?: Record<string, string>, site?: string) => Promise<{ folder: string, status: number | null, output: string }>} */
function serve(t, astro, command, env = {}, site = "") {
  const top = mkdtempSync(join(tmpdir(), "serve-test-"));
  t.after(() => rmSync(top, { recursive: true, force: true }));
  const folder = join(top, site);
  mkdirSync(folder, { recursive: true });
  mkdirSync(join(top, "node_modules/astro/bin"), { recursive: true });
  if (astro) writeFileSync(join(top, "node_modules/astro/bin/astro.mjs"), astro);
  writeFileSync(join(top, "node_modules/astro/bin/site.mjs"), SERVES);
  return new Promise((done) => {
    const run = spawn(process.execPath, [resolve("scripts/serve.mjs"), ...command], { cwd: folder, env: { ...process.env, ...env } });
    let output = "";
    for (const stream of [run.stdout, run.stderr]) stream.on("data", (text) => { output += text; });
    run.once("close", (status) => done({ folder, status, output }));
  });
}
const ask = [process.execPath, "-e", "fetch(process.env.WORLD_URL).then((a) => a.text()).then((text) => console.log(text))"];

test("make test serves through scripts/serve.mjs", () => {
  assert.match(readFileSync("Makefile", "utf8"), /^test:\n\tENGINE=\$\(ENGINE\) node scripts\/serve\.mjs node --test /m);
});

test("two sites checked at once each read their own pages", async (t) => {
  for (const run of await Promise.all([serve(t, SERVES, ask), serve(t, SERVES, ask)])) {
    assert.equal(run.status, 0, run.output);
    assert.ok(run.folder.endsWith(run.output.trim()), `${run.folder} read the pages of ${run.output}`);
  }
});

test("a port taken just before the preview starts does not send the tests to another site", async (t) => {
  const run = await serve(t, MOVES, ask);
  assert.equal(run.status, 0, run.output);
  assert.ok(run.folder.endsWith(run.output.trim()), `${run.folder} read the pages of ${run.output}`);
});

test("the run ends with the command's own code, and no command is an error", async (t) => {
  assert.equal((await serve(t, SERVES, [process.execPath, "-e", "process.exit(7)"])).status, 7);
  assert.equal((await serve(t, SERVES, ["no-such-program"])).status, 1);
  assert.equal((await serve(t, SERVES, [])).status, 2);
});

test("a server that never answers fails the run and prints what it said", async (t) => {
  const run = await serve(t, 'if (process.argv[3] === "--port") console.log("no dist folder");', ask, { SERVE_START_LIMIT: "300" });
  assert.equal(run.status, 1);
  assert.match(run.output, /did not answer[\s\S]*no dist folder/);
});

test("a site that is one package of several uses the Astro its parent folder installed", async (t) => {
  const run = await serve(t, SERVES, ask, {}, "sites/example");
  assert.equal(run.status, 0, run.output);
  assert.equal(run.output.trim(), "example");
});

test("a site with no Astro is told to install it", async (t) => {
  const run = await serve(t, "", ask);
  assert.equal(run.status, 1);
  assert.match(run.output, /Run: npm ci/);
});
