// Serve this folder's dist/ on a free port, run a command against it, and stop the server.
//
//   node scripts/serve.mjs node --test tests/site.test.mjs
//
// The command reads the address from WORLD_URL. It is the address Astro says it serves, so another site
// checked on this machine at the same time is never the one these tests read. Exits with the command's own code.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

// Astro is in this folder's node_modules, or in a parent's when the site is one package of several.
const ASTRO = (createRequire(resolve("package.json")).resolve.paths("astro") ?? [])
  .map((folder) => join(folder, "astro/bin/astro.mjs")).find((path) => existsSync(path)) ?? "";
if (!ASTRO) {
  console.error("serve: Astro is not installed here or in a parent folder. Run: npm ci");
  process.exit(1);
}
const START_LIMIT = Number(process.env.SERVE_START_LIMIT ?? 20_000);

/** @returns {Promise<number>} a port nothing is using now */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer().once("error", reject).listen(0, "localhost", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
      probe.close(() => resolve(port));
    });
  });
}

// Astro's preview hands the port to a server of its own and returns, so killing the process that
// started it is not enough. `preview stop` stops the one this folder started.
const stop = () => spawnSync(process.execPath, [ASTRO, "preview", "stop"], { stdio: "ignore", timeout: 10_000 });

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error("serve: name the command to run, such as `node scripts/serve.mjs node --test tests/site.test.mjs`.");
  process.exit(2);
}

stop();
let said = "";
const preview = spawn(process.execPath, [ASTRO, "preview", "--port", String(await freePort())], { stdio: ["ignore", "pipe", "pipe"] });
for (const stream of [preview.stdout, preview.stderr]) stream.on("data", (text) => { said += text; });
for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) process.on(signal, () => { stop(); process.exit(1); });

// Another program can take the port between the probe and the preview. Astro then serves on the next free
// port and says so, and the port it was given answers with someone else's pages.
let address = "", up = false;
for (const started = Date.now(); !up && Date.now() - started < START_LIMIT;) {
  address = stripVTControlCharacters(said).match(/http:\/\/localhost:\d+(?=\D)/)?.[0] ?? "";
  up = address !== "" && await fetch(`${address}/`).then((response) => response.ok, () => false);
  if (!up) await new Promise((resolve) => setTimeout(resolve, 100));
}
let status = 1;
if (up) {
  const [program, ...rest] = command;
  status = await new Promise((resolve) => {
    spawn(program, rest, { stdio: "inherit", env: { ...process.env, WORLD_URL: address } })
      .once("error", (error) => { console.error(`serve: ${error.message}`); resolve(1); })
      .once("close", (code) => resolve(code ?? 1));
  });
} else {
  console.error(`serve: the preview did not answer${address && ` at ${address}`} in ${START_LIMIT / 1000} seconds. It said:\n${said}`);
}
stop();
preview.kill();
process.exit(status);
