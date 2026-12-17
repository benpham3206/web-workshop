// Every link, image, script, and style a built page names must lead to a file in dist/, and every
// #fragment to an id on its page. `node scripts/links.mjs` reads dist/ after a build. It follows
// no link off the site, so it needs no network and gives the same answer every run.
//
// It reads the addresses in a page's own tags. It does not read a `url()` in a stylesheet, an
// address in a `<meta content>`, or the feed. A fragment must name an id that is in the built
// page, so a link to an id that only a script adds is reported.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { writtenTags } from "./html.mjs";

const ADDRESSES = new Set(["href", "xlink:href", "src", "srcset", "imagesrcset", "poster", "component-url", "renderer-url", "before-hydration-url"]);
const NOT_FOUND = "404.html";
/** A host that is no one's, to read a <base> against. */
const HERE = "http://site.invalid";
/** @type {(dir: string) => string[]} */
const files = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
const isFile = (/** @type {string} */ path) => existsSync(path) && statSync(path).isFile();

/**
 * Each address a page's own tags name, in the order the page names it. A srcset holds several. Prose that says
 * "src = x" and a code sample, whose own tags are written as entities, name none.
 * @param {string} html
 */
const addresses = (html) => writtenTags(html).flatMap((tag) => Object.entries(tag.attributes))
  .filter(([name]) => ADDRESSES.has(name))
  .flatMap(([name, value]) => (name.endsWith("srcset") ? value.split(",").map((part) => part.trim().split(/\s+/)[0]) : [value]))
  .filter(Boolean);

/**
 * One line for each address in dist/ that leads nowhere. `base` is the path the site is served
 * under, the BASE the build was given.
 */
export function problems(dist = "dist", base = process.env.BASE ?? "/") {
  const prefix = base.endsWith("/") ? base : `${base}/`;
  /** @type {Map<string, Set<string>>} */
  const ids = new Map();
  const idsOn = (/** @type {string} */ page) => {
    let known = ids.get(page);
    if (!known) {
      // A shadow root keeps its ids to itself, so no link on the page reaches one.
      const read = writtenTags(readFileSync(join(dist, page), "utf8")).filter((tag) => !tag.shadow);
      ids.set(page, (known = new Set(read.flatMap((tag) => [tag.attributes.id, tag.name === "a" ? tag.attributes.name : undefined]).filter((id) => id !== undefined))));
    }
    return known;
  };
  /** The file under dist/ an on-site path leads to, or null. A folder leads to its index.html. */
  const target = (/** @type {string} */ path) => [path, posix.join(path, "index.html")].find((candidate) => isFile(join(dist, candidate))) ?? null;

  /** @type {string[]} */
  const found = [];
  const pages = files(dist).filter((file) => file.endsWith(".html")).map((file) => relative(dist, file).split(sep).join("/")).sort();
  for (const page of pages) {
    const seen = new Set();
    const html = readFileSync(join(dist, page), "utf8");
    // A relative address, and a bare fragment, are read from the page's first <base>, when it has one.
    const own = writtenTags(html, "base").find(({ attributes, shadow }) => attributes.href !== undefined && !shadow)?.attributes.href;
    const from = own !== undefined && URL.canParse(own, `${HERE}${prefix}${page}`) ? new URL(own, `${HERE}${prefix}${page}`) : null;
    for (const address of addresses(html)) {
      if (seen.has(address) || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(address)) continue; // another site, mail, data
      seen.add(address);
      const [beforeFragment, rawFragment = ""] = address.split("#");
      let path, fragment;
      try {
        path = decodeURIComponent(beforeFragment.split("?")[0]);
        fragment = decodeURIComponent(rawFragment);
      } catch {
        found.push(`${page}: ${address} is not an address a browser can read`);
        continue;
      }
      if (from && !path.startsWith("/")) {
        if (from.origin !== HERE) {
          found.push(`${page}: ${address} is read from the page's <base>, ${own}, which is another site`);
          continue;
        }
        const at = decodeURIComponent(from.pathname);
        path = path ? posix.join(posix.dirname(`${at}x`), path) : at;
      }
      /** @type {string | null} */
      let file = page;
      if (path) {
        if (path.startsWith("/") && !`${path}/`.startsWith(prefix)) {
          found.push(`${page}: ${address} is outside the site's base path ${prefix}`);
          continue;
        }
        if (page === NOT_FOUND && !path.startsWith("/")) {
          found.push(`${page}: ${address} is read from the address that was not found, so start it with /`);
          continue;
        }
        const within = posix.normalize((path.startsWith("/") ? path.slice(prefix.length) : posix.join(dirname(page), path)) || ".");
        if (within === ".." || within.startsWith("../")) {
          found.push(`${page}: ${address} leads outside the site`);
          continue;
        }
        file = target(within);
        if (!file) {
          found.push(`${page}: ${address} leads to no page or file`);
          continue;
        }
      }
      // A browser scrolls to the top for #top and for a bare #, with no such id on the page.
      if (fragment && fragment.toLowerCase() !== "top" && file.endsWith(".html") && !idsOn(file).has(fragment)) {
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
