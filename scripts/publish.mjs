// `make publish-check`: stop a site going live while it still shows the workshop's example.
//
// Generation writes .web-workshop-placeholders.json: the hash of each starting file that
// describes the example and not this product. A file whose hash still matches was never
// replaced. A link that points at example.com was never filled in.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PLACEHOLDERS = ".web-workshop-placeholders.json";
const FACTS = "src/data/facts.json";

/**
 * Every reason this site is not ready to publish, as one line each.
 * @param {string} root
 */
export function problems(root) {
  /** @type {string[]} */
  const found = [];
  const record = join(root, PLACEHOLDERS);
  if (existsSync(record)) {
    for (const [path, digest] of Object.entries(JSON.parse(readFileSync(record, "utf8")))) {
      const file = join(root, path);
      if (existsSync(file) && createHash("sha256").update(readFileSync(file)).digest("hex") === digest) {
        found.push(`${path} is still the workshop's example. Replace it or delete it.`);
      }
    }
  }
  const facts = join(root, FACTS);
  if (existsSync(facts)) {
    for (const [name, url] of Object.entries(JSON.parse(readFileSync(facts, "utf8")).links ?? {})) {
      if (typeof url === "string" && /^https?:\/\/(www\.)?example\.(com|org|net)(\/|$)/.test(url)) {
        found.push(`The ${name} link is ${url}. Set links.${name} in product.json in the app, then update this site.`);
      }
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems(process.cwd());
  for (const line of found) console.error(line);
  if (found.length) process.exit(1);
  console.log(existsSync(PLACEHOLDERS) ? "Ready to publish: no example content and no placeholder link." : `No ${PLACEHOLDERS} here, so only the links were checked.`);
}
