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

const VALUE = `\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`;
const ATTRIBUTES = new RegExp(`\\s(xlink:href|href|src|srcset|imagesrcset|poster|component-url|renderer-url|before-hydration-url)${VALUE}`, "g");
const ID = new RegExp(`\\sid${VALUE}`, "g");
const ANCHOR_NAME = new RegExp(`<a\\b[^>]*?\\sname${VALUE}`, "gi");
const NOT_FOUND = "404.html";
/** @type {(dir: string) => string[]} */
const files = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
const isFile = (/** @type {string} */ path) => existsSync(path) && statSync(path).isFile();
const decoded = (/** @type {string} */ text) => text.replace(/&#x2F;/gi, "/").replace(/&quot;/g, '"').replace(/&(?:#39|#x27|apos);/gi, "'").replace(/&amp;/g, "&");
const value = (/** @type {RegExpMatchArray} */ match) => match[match.length - 3] ?? match[match.length - 2] ?? match[match.length - 1];

/**
 * The page's own tags, joined. An address is read only inside a tag, so prose that says "src = x"
 * and a code sample, whose own tags are written as entities, are not links. A script's, a style's,
 * or a template's text is not on the page, and neither is a comment. Scripts go first, because a
 * script may hold the characters that open a comment.
 */
const tags = (/** @type {string} */ html) => (html
  .replace(/(<(script|style|template)(?=[\s>])[^>]*>)[\s\S]*?<\/\2>/gi, "$1</$2>")
  .replace(/<!--[\s\S]*?-->/g, "")
  .match(/<[a-z][^>]*>/gi) ?? []).join("\n");

/**
 * Each address a page names, in the order the page names it. A srcset holds several.
 * @param {string} html
 */
function addresses(html) {
  return [...tags(html).matchAll(ATTRIBUTES)].flatMap((match) =>
    match[1].endsWith("srcset") ? value(match).split(",").map((part) => part.trim().split(/\s+/)[0]) : [value(match)]).filter(Boolean).map(decoded);
}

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
      const html = tags(readFileSync(join(dist, page), "utf8"));
      ids.set(page, (known = new Set([...html.matchAll(ID), ...html.matchAll(ANCHOR_NAME)].map((match) => decoded(value(match))))));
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
    for (const address of addresses(readFileSync(join(dist, page), "utf8"))) {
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
