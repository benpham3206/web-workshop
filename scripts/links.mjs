// Every link, image, script, and style a built page names must lead to a file in dist/, and every
// #fragment to an id on its page. `node scripts/links.mjs` reads dist/ after a build. It follows
// no link off the site, so it needs no network and gives the same answer every run.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ATTRIBUTES = /\s(href|src|srcset|poster|component-url|renderer-url)="([^"]*)"/g;
const files = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
const isFile = (path) => existsSync(path) && statSync(path).isFile();
const decoded = (text) => text.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&quot;/g, '"');

/** Each address a page names, in the order the page names it. A srcset holds several. */
function addresses(html) {
  // A script's or style's own text is code, and a quoted href inside it is not a link.
  const markup = html.replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2>/gi, "$1</$2>");
  return [...markup.matchAll(ATTRIBUTES)].flatMap(([, name, value]) =>
    name === "srcset" ? value.split(",").map((part) => part.trim().split(/\s+/)[0]) : [value]).filter(Boolean).map(decoded);
}

/**
 * One line for each address in dist/ that leads nowhere. `base` is the path the site is served
 * under, the BASE the build was given.
 */
export function problems(dist = "dist", base = process.env.BASE ?? "/") {
  const prefix = base.endsWith("/") ? base : `${base}/`;
  const ids = new Map();
  const idsOn = (page) => {
    if (!ids.has(page)) ids.set(page, new Set([...readFileSync(join(dist, page), "utf8").matchAll(/\s(?:id|name)="([^"]*)"/g)].map((m) => m[1])));
    return ids.get(page);
  };
  /** The file under dist/ an on-site path leads to, or null. A folder leads to its index.html. */
  const target = (path) => [path, posix.join(path, "index.html")].find((candidate) => isFile(join(dist, candidate))) ?? null;

  const found = [];
  const pages = files(dist).filter((file) => file.endsWith(".html")).map((file) => relative(dist, file).split(sep).join("/")).sort();
  for (const page of pages) {
    const seen = new Set();
    for (const address of addresses(readFileSync(join(dist, page), "utf8"))) {
      if (seen.has(address) || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(address)) continue; // another site, mail, data
      seen.add(address);
      const [beforeFragment, fragment = ""] = address.split("#");
      const path = decodeURIComponent(beforeFragment.split("?")[0]);
      let file = page;
      if (path) {
        if (path.startsWith("/") && !`${path}/`.startsWith(prefix)) {
          found.push(`${page}: ${address} is outside the site's base path ${prefix}`);
          continue;
        }
        const within = path.startsWith("/") ? path.slice(prefix.length) : posix.join(dirname(page), path);
        file = target(posix.normalize(within || "."));
        if (!file) {
          found.push(`${page}: ${address} leads to no page or file`);
          continue;
        }
      }
      if (fragment && file.endsWith(".html") && !idsOn(file).has(decodeURIComponent(fragment))) {
        found.push(`${page}: ${address} names no id on ${file === page ? "the page" : file}`);
      }
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!existsSync("dist")) {
    console.log("links: not run. There is no dist/ folder. Run the build first.");
    process.exit(1);
  }
  const found = problems();
  for (const line of found) console.log(`FAIL ${line}`);
  if (!found.length) console.log("ok   every link, image, script, and fragment in dist/ leads somewhere on the site");
  process.exit(found.length ? 1 : 0);
}
