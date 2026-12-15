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
if (command === "preview" && flag === "--port") createServer((_, answer) => answer.end(basename(process.cwd()))).listen(Number(port), "localhost");
`;

/** @type {(t: import("node:test").TestContext, astro: string, command: string[], env?: Record<string, string>) => Promise<{ folder: string, status: number | null, output: string }>} */
function serve(t, astro, command, env = {}) {
  const folder = mkdtempSync(join(tmpdir(), "serve-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, "node_modules/astro/bin"), { recursive: true });
  writeFileSync(join(folder, "node_modules/astro/bin/astro.mjs"), astro);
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

test("the run ends with the command's own code, and no command is an error", async (t) => {
  assert.equal((await serve(t, SERVES, [process.execPath, "-e", "process.exit(7)"])).status, 7);
  assert.equal((await serve(t, SERVES, ["no-such-program"])).status, 1);
  assert.equal((await serve(t, SERVES, [])).status, 2);
});

test("a server that never answers fails the run and prints what it said", async (t) => {
  const run = await serve(t, 'if (process.argv[3] === "--port") console.log("no dist folder");', ask, { SERVE_START_LIMIT: "300" });
  assert.equal(run.status, 1);
  assert.match(run.output, /did not answer[^]*no dist folder/);
});
