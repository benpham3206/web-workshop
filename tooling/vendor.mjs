// Take a new copy of what this workshop reads from app-workshop: the schemas, the example
// inputs, and Apple's design coverage. LOCK.json names each file and where it comes from.
// usage: node tooling/vendor.mjs <path to an app-workshop checkout>
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCK = join(ROOT, "vendor/app-workshop/LOCK.json");
const app = process.argv[2];
if (!app) {
  console.error("usage: node tooling/vendor.mjs <path to an app-workshop checkout>");
  process.exit(2);
}

const lock = JSON.parse(readFileSync(LOCK, "utf8"));
lock.template_version = readFileSync(join(app, "TEMPLATE_VERSION"), "utf8").trim();
for (const [path, entry] of Object.entries(lock.files)) {
  copyFileSync(join(app, entry.from), join(ROOT, path));
  entry.sha256 = createHash("sha256").update(readFileSync(join(ROOT, path))).digest("hex");
  console.log(`${path} <- ${entry.from}`);
}
writeFileSync(LOCK, JSON.stringify(lock, null, 2) + "\n");
console.log(`Locked to app-workshop ${lock.template_version}. Run make verify.`);
