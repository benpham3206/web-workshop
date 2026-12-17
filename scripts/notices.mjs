// Writes dist/notices.txt: every file the built site carries, what it is, where it came from, and under
// what license. The build writes it from dist/ and from the modules each script chunk bundles, never by
// hand, so a file cannot ship without a name. A package with no license, a font with no license file, and a
// file of a kind this writer does not know are problems, and the build stops on them.
//
// A package's license text goes into the file because MIT, ISC, and BSD ask for their notice to travel
// with copies of the code. Vite's own `build.license` option does this for a bundle, but with Vite 8.3.5
// in Astro 7.4.0 it wrote no file (tried on 2026-12-14), and it skips code outside node_modules, such as vendor/.
//
// A picture's license comes from a file beside it: `name.ext.license`, or a LICENSE, COPYING, or OFL file in
// its folder. With none, the notices say none is stated, which is all a build can know. A font with none
// fails, because a font almost always comes with terms.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";

/** @import { Plugin } from "vite" */

const FONTS = new Set([".woff", ".woff2", ".ttf", ".otf", ".eot"]);
const PICTURES = new Set([".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico"]);
const DATA = new Set([".xml", ".txt", ".json", ".webmanifest"]);
const LICENSE_NAME = /^(?:licen[sc]e|copying|ofl)(?:[-._].*)?$/i;
const PROJECT_FOLDERS = ["public", "src"];
/** The sections of the file that name files, in order. */
const FILE_SECTIONS = ["Pages", "Code", "Pictures", "Fonts", "Generated files", "License files", "Other files"];

const posix = (/** @type {string} */ path) => path.split(sep).join("/");

/**
 * Every file under a folder, as paths relative to `base` with forward slashes, in order.
 * @param {string} base
 * @param {string} [folder]
 * @returns {string[]}
 */
function walk(base, folder = base) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? (entry.name === "node_modules" ? [] : walk(base, path)) : [posix(relative(base, path))];
  }).sort();
}

/**
 * A Vite plugin that records which modules went into each script the client build wrote. `shipped` fills
 * as the build runs: a file under dist/ maps to the ids of the modules inside it.
 * @returns {{ plugin: Plugin, shipped: Record<string, string[]> }}
 */
export function shippedModules() {
  /** @type {Record<string, string[]>} */
  const shipped = {};
  /** @type {Plugin} */
  const plugin = {
    name: "web-workshop:shipped-modules",
    generateBundle(_options, bundle) {
      // The prerender build holds the server's code, which never ships.
      if (this.environment.name !== "client") return;
      for (const [file, item] of Object.entries(bundle)) if (item.type === "chunk") shipped[file] = [...item.moduleIds];
    },
  };
  return { plugin, shipped };
}

/**
 * The package folder and name that own a file, or null when it is not in node_modules.
 * @param {string} path
 */
function packageOf(path) {
  const at = path.lastIndexOf("/node_modules/");
  if (at < 0) return null;
  const parts = path.slice(at + "/node_modules/".length).split("/");
  const length = parts[0].startsWith("@") ? 2 : 1;
  return { dir: `${path.slice(0, at)}/node_modules/${parts.slice(0, length).join("/")}`, name: parts.slice(0, length).join("/") };
}

/**
 * Where a package is installed for a project: its own node_modules, or the nearest parent's, because a site that is one
 * of several packages shares the Astro a parent folder installed.
 * @param {string} root
 * @param {string} name
 * @returns {string | null}
 */
function installedAt(root, name) {
  for (let folder = root; ; folder = dirname(folder)) {
    if (existsSync(join(folder, "node_modules", name, "package.json"))) return join(folder, "node_modules", name);
    if (dirname(folder) === folder) return null;
  }
}

/** The first license-like file in a folder, as its text, or null. */
function licenseText(/** @type {string} */ folder) {
  if (!existsSync(folder)) return null;
  const name = readdirSync(folder).sort().find((file) => LICENSE_NAME.test(file) && statSync(join(folder, file)).isFile());
  return name ? readFileSync(join(folder, name), "utf8").trim() : null;
}

/**
 * Where a file in dist/ came from in the project: the same path in public/, or a source file with the name it had before the build added a hash.
 * @param {string} root
 * @param {string} file
 */
function sourceOf(root, file) {
  if (existsSync(join(root, "public", file))) return `public/${file}`;
  const stem = basename(file).split(".")[0];
  const ext = extname(file).toLowerCase();
  for (const folder of PROJECT_FOLDERS) {
    if (!existsSync(join(root, folder))) continue;
    const found = walk(root, join(root, folder))
      .find((path) => basename(path).startsWith(`${stem}.`) && extname(path).toLowerCase() === ext);
    if (found) return found;
  }
  return null;
}

/**
 * The license stated for a project file: the file beside it named after it, or a license file in its folder.
 * @param {string} root
 * @param {string} source
 * @returns {string | null}
 */
function statedLicense(root, source) {
  const sidecar = join(root, `${source}.license`);
  if (existsSync(sidecar)) return readFileSync(sidecar, "utf8").trim();
  return licenseText(join(root, dirname(source)));
}

const firstLine = (/** @type {string} */ text) => text.split("\n").find((line) => line.trim())?.trim() ?? "";

/**
 * @typedef {object} Given
 * @property {string} dist the built site's folder
 * @property {string} root the project folder
 * @property {string} name the product's name
 * @property {Record<string, string[]>} shipped the module ids inside each script, by file under dist
 * @property {Record<string, string>} generated what the build itself wrote, by file under dist, and how
 */

/**
 * The notices for a built site, and every reason it cannot be written.
 * @param {Given} given
 * @returns {{ text: string, problems: string[] }}
 */
export function buildNotices({ dist, root, name, shipped, generated }) {
  /** @type {string[]} */
  const problems = [];
  const files = walk(dist).filter((file) => file !== "notices.txt");
  for (const file of Object.keys(generated)) if (!files.includes(file)) problems.push(`The build says it wrote ${file}, and dist/ has no such file.`);

  /** @type {Map<string, { name: string, version: string, id: string | null, text: string | null, label: string }>} */
  const packages = new Map();
  /** Adds a package by its folder and returns its heading, or null with a problem noted. */
  const claim = (/** @type {string} */ dir, /** @type {string} */ label, /** @type {string} */ owner) => {
    const manifest = existsSync(join(dir, "package.json")) ? JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) : {};
    const version = manifest.version ? String(manifest.version) : "";
    const raw = manifest.license ?? manifest.licenses?.[0];
    const id = raw ? String(typeof raw === "string" ? raw : (raw.type ?? "")).trim() || null : null;
    const text = licenseText(dir);
    const heading = `${label}${version ? ` ${version}` : ""}`;
    if (!id && !text) {
      problems.push(`${owner} carries code from ${heading}, which holds no license field and no license file.`);
      return null;
    }
    const key = `${label}@${version}`;
    packages.set(key, { name: label, version, id, text, label: heading });
    return key;
  };
  const describe = (/** @type {string | null} */ key) => {
    const entry = key ? packages.get(key) : null;
    return entry ? `${entry.label} (${entry.id ?? "license below"})` : null;
  };

  const claimed = (/** @type {string} */ id) => {
    const path = id.replace(/^\0/, "").split("?")[0];
    if (isAbsolute(path)) {
      const owner = packageOf(posix(path));
      if (owner) return { kind: "package", dir: owner.dir, name: owner.name };
      const vendored = /^vendor\/([^/]+)\//.exec(posix(relative(root, path)));
      if (vendored && !posix(relative(root, path)).startsWith("..")) return { kind: "vendor", dir: join(root, "vendor", vendored[1]), name: `vendor/${vendored[1]}` };
      return posix(relative(root, path)).startsWith("..") ? { kind: "unknown", dir: "", name: path } : { kind: "own", dir: "", name: "" };
    }
    // A virtual module belongs to the package named first in its id: rolldown/runtime.js, or astro:scripts/page.js.
    const first = /^(@[^/:]+\/[^/:]+|[^/:]+)[/:]/.exec(path)?.[1];
    const installed = first ? installedAt(root, first) : null;
    if (first && installed) return { kind: "package", dir: installed, name: first };
    return { kind: "virtual", dir: "", name: path };
  };

  /** @type {Record<string, string[]>} */
  const sections = Object.fromEntries(FILE_SECTIONS.map((title) => [title, []]));
  const add = (/** @type {string} */ section, /** @type {string} */ file, /** @type {string[]} */ details) => {
    sections[section].push(`${file}\n${details.map((line) => `    ${line}`).join("\n")}`);
  };
  /** Long license texts for files the site carries, quoted once under Licenses. */
  /** @type {string[]} */
  const quoted = [];
  /** @type {Set<string>} */
  const astroCarriers = new Set();
  const inlineScript = /<script(?![^>]*\ssrc=)(?![^>]*type="application\/ld\+json")[^>]*>/i;

  for (const file of files) {
    const ext = extname(file).toLowerCase();
    if (file in generated) {
      add("Generated files", file, [generated[file]]);
    } else if (ext === ".html") {
      const details = ["Written from this site's pages and notes."];
      if (inlineScript.test(readFileSync(join(dist, file), "utf8"))) astroCarriers.add(file);
      add("Pages", file, details);
    } else if (LICENSE_NAME.test(basename(file)) || ext === ".license") {
      add("License files", file, ["A license text that ships beside the files it covers."]);
    } else if (ext === ".js" || ext === ".mjs") {
      /** @type {string[]} */
      const lines = [];
      if (file in shipped) {
        const seen = new Set();
        for (const id of shipped[file]) {
          const owner = claimed(id);
          if (owner.kind === "virtual") continue;
          if (owner.kind === "unknown") {
            problems.push(`${file} bundles ${owner.name}, which is neither a package, a vendored folder, nor this site's own file.`);
          } else if (owner.kind === "own") {
            seen.add("This site's own code");
          } else {
            const key = claim(owner.dir, owner.name, file);
            const line = describe(key);
            if (line) seen.add(line);
          }
        }
        lines.push(...[...seen].sort());
      } else if (existsSync(join(root, "public", file))) {
        lines.push("This site's own file, copied from public/.");
      } else {
        problems.push(`${file} is a script with no record of what is inside it, so its code cannot be named.`);
      }
      add("Code", file, lines.length ? lines : ["Nothing from a package."]);
    } else if (FONTS.has(ext) || PICTURES.has(ext) || existsSync(join(root, "public", file))) {
      const source = sourceOf(root, file);
      const isFont = FONTS.has(ext);
      const section = isFont ? "Fonts" : PICTURES.has(ext) ? "Pictures" : "Other files";
      if (!source) {
        problems.push(`${file} ships, and no file in public/ or src/ matches it, so its source and license cannot be named.`);
        continue;
      }
      const stated = statedLicense(root, source);
      if (!stated && isFont) {
        problems.push(`The font ${file} has no license. Put its license beside ${source} as ${basename(source)}.license, or put a LICENSE or OFL file in its folder.`);
        continue;
      }
      if (stated && stated.includes("\n")) quoted.push(`### ${source}\n${stated}`);
      add(section, file, [`From ${source}. License: ${stated ? firstLine(stated) : "none stated in this site's files."}`]);
    } else if (ext === ".md" && /^notes\/[^/]+\.md$/.test(file) && files.includes("notes/index.json")) {
      add("Generated files", file, ["Written from the Markdown collection in src/content/notes/."]);
    } else if (DATA.has(ext)) {
      add("Generated files", file, ["Written by one of this site's pages."]);
    } else {
      problems.push(`${file} is a kind of file these notices do not know. Name its source and license, or leave it out of the site.`);
    }
  }

  // An inline script in a page is the Astro runtime's.
  let astroKey = null;
  if (astroCarriers.size) astroKey = claim(installedAt(root, "astro") ?? join(root, "node_modules", "astro"), "astro", [...astroCarriers].sort().join(", "));
  const astroLine = describe(astroKey);
  if (astroLine) {
    sections.Pages = sections.Pages.map((entry) => (astroCarriers.has(entry.split("\n")[0]) ? `${entry}\n    Carries inline scripts from ${astroLine}.` : entry));
  }

  const body = FILE_SECTIONS.map((title) => {
    const entries = sections[title].sort();
    if (!entries.length) return title === "Fonts" ? `## Fonts\n  None. No font file ships. The site uses the visitor's own system font.` : null;
    return `## ${title}\n${entries.join("\n")}`;
  }).filter((part) => part !== null).join("\n\n");

  const licenses = [...packages.values()].sort((a, b) => a.label.localeCompare(b.label)).map((entry) => (
    `### ${entry.label} (${entry.id ?? "license below"})\n${entry.text ?? "There is no license file in the package, so its package.json is all that states the license."}`));
  const text = [
    `# Notices for ${name}`,
    "The build writes this file from the files in dist/ and the code inside each script. Do not edit it. The next build replaces it.",
    body,
    ["## Licenses", ...licenses, ...quoted].join("\n\n"),
  ].join("\n\n") + "\n";
  return { text, problems };
}

/**
 * The files a notices text names, in order, for a test that compares them with dist/.
 * @param {string} text
 */
export function namedFiles(text) {
  /** @type {string[]} */
  const named = [];
  let inFiles = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) inFiles = FILE_SECTIONS.includes(line.slice(3));
    else if (inFiles && line && !/^\s/.test(line) && !line.startsWith("#")) named.push(line);
  }
  return [...new Set(named)].sort();
}
