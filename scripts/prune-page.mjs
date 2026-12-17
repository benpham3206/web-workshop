// Cuts from each built page what it can never use. The page arrives as one document with its stylesheets
// inlined, so everything in it is paid for before the first paint. The hero's kit ships styles for parts
// and phone frames a page does not draw, and Astro's policy lists a hash for every script it might write.
//
// A rule goes only when it names a class, an id, an attribute, or an attribute's value that neither the
// page nor any of the site's scripts writes, whole or as the start of a joined string. Write a name a
// script builds that way: "is-" + state is found, and state + "-open" is not. `.astro/pruned-css.json` lists what went, and a browser test
// checks that none of it would have matched.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import { encode, tags } from "./html.mjs";

/** @import { AstroIntegration } from "astro" */
/** @import { AtRule, Root } from "postcss" */
/** @import { Tag } from "./html.mjs" */

const escaped = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where the closing bracket of the one opened at `from` is. */
function closing(/** @type {string} */ text, /** @type {number} */ from) {
  const [open, close] = text[from] === "(" ? ["(", ")"] : ["[", "]"];
  let depth = 0;
  let quote = "";
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (c === "\\") i += 1;
    else if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === open) depth += 1;
    else if (c === close && (depth -= 1) === 0) return i;
  }
  return text.length;
}

/**
 * Whether anything the page or a script writes could match the selector.
 * @param {string} selector
 * @param {{ markup: string, scripts: string }} written
 * @returns {boolean}
 */
function canMatch(selector, written) {
  const { markup, scripts } = written;
  // A script may join a name from a written start, such as "is-" and a state. That start is a string, or
  // ends one, or stands before a placeholder.
  const joined = (/** @type {string} */ name) => [...name.matchAll(/[-_]+/g)].some(({ 0: dash, index }) => (
    new RegExp(`["'\`\\s]${escaped(name.slice(0, index + dash.length))}(?:["'\`]|\\$\\{)`).test(scripts)));
  const named = (/** @type {string} */ name) => markup.includes(name) || scripts.includes(name) || joined(name);
  // A value has to be written as a value: in an attribute, or as a whole string in a script.
  const valued = (/** @type {string} */ value) => markup.includes(`="${value}"`) || markup.includes(`&quot;${value}&quot;`)
    || new RegExp(`["'\`]${escaped(value)}["'\`]`).test(scripts) || joined(value);
  for (let i = 0; i < selector.length; i += 1) {
    const c = selector[i];
    if (c === "\\") {
      i += 1;
    } else if (c === "." || c === "#") {
      const name = /^(?:\\.|[\w-]|[\u0080-￿])+/.exec(selector.slice(i + 1))?.[0] ?? "";
      i += name.length;
      if (!named(name.replace(/\\(.)/g, "$1"))) return false;
    } else if (c === "[") {
      const end = closing(selector, i);
      const [, name = "", operator, quoted, bare] = /^\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:["']([^"']*)["']|([^\s\]]*)))?/.exec(selector.slice(i + 1, end)) ?? [];
      i = end;
      const camel = name.replace(/^data-/, "").replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      if (!named(name) && !named(`dataset.${camel}`)) return false;
      const value = quoted ?? bare ?? "";
      // A script sets a switch or a number from a value it never spells out.
      if (operator !== "=" || /^(?:true|false|-?[\d.]+)?$/.test(value)) continue;
      // A value may be joined from parts, such as "bottom" and "left".
      if (!valued(value) && !(value.includes("-") && value.split("-").every(valued))) return false;
    } else if (c === ":" && selector[i + 1] !== ":") {
      const pseudo = /^:([\w-]+)\(/.exec(selector.slice(i));
      if (!pseudo) continue;
      const open = i + pseudo[0].length - 1;
      const end = closing(selector, open);
      const inside = selector.slice(open + 1, end);
      i = end;
      if (["is", "where", "has"].includes(pseudo[1]) && !postcss.list.comma(inside).some((branch) => canMatch(branch, written))) return false;
    }
  }
  return true;
}

/**
 * Prune every stylesheet of one page together, so a custom property one declares and another reads stays.
 * @param {string[]} blocks the CSS of each style element
 * @param {string} markup the page without its style elements
 * @param {string} scripts every script the site ships
 * @returns {{ styles: string[], removed: string[] }}
 */
export function pruneStyleBlocks(blocks, markup, scripts) {
  const written = { markup, scripts };
  const roots = blocks.map((css) => postcss.parse(css));
  /** @type {string[]} */
  const removed = [];
  const inKeyframes = (/** @type {{ parent?: unknown }} */ rule) => /** @type {AtRule} */ (rule.parent).type === "atrule" && /keyframes$/.test(/** @type {AtRule} */ (rule.parent).name);
  for (const root of roots) {
    root.walkRules((rule) => {
      if (inKeyframes(rule)) return;
      const kept = rule.selectors.filter((selector) => canMatch(selector, written));
      removed.push(...rule.selectors.filter((selector) => !kept.includes(selector)));
      if (kept.length === 0) rule.remove();
      else if (kept.length < rule.selectors.length) rule.selectors = kept;
    });
  }
  // Then what only a cut rule read: keyframes nothing names, and custom properties nothing reads.
  const mentions = (/** @type {string} */ text, /** @type {string} */ name) => new RegExp(`${escaped(name)}(?![\\w-])`).test(text);
  for (let again = true; again;) {
    again = false;
    // A condition left with nothing in it reads nothing, so it goes before its names are counted.
    for (const root of roots) emptied(root);
    /** @type {string[]} */
    const animations = [];
    for (const root of roots) root.walkDecls(/^(?:(?:-webkit-)?animation(?:-name)?|--.*)$/, (decl) => { animations.push(decl.value); });
    // Where a custom property is read: in a value, as var(--x) or in if(style(--x: 1): ...), and in a condition,
    // as @container style(--x: 1) or @supports (--x: 1). @property only registers one.
    /** @type {string[]} */
    const reads = [];
    for (const root of roots) {
      root.walkDecls((decl) => { reads.push(decl.value); });
      root.walkAtRules((at) => { if (at.name !== "property") reads.push(at.params); });
    }
    const read = reads.join("\n");
    for (const root of roots) {
      root.walkAtRules(/keyframes$/, (frames) => {
        if (mentions(markup, frames.params) || mentions(scripts, frames.params) || animations.some((value) => mentions(value, frames.params))) return;
        frames.remove();
        again = true;
      });
      root.walkDecls(/^--/, (decl) => {
        if (mentions(markup, decl.prop) || mentions(scripts, decl.prop) || mentions(read, decl.prop)) return;
        decl.remove();
        again = true;
      });
    }
  }
  for (const root of roots) emptied(root);
  return { styles: roots.map(String), removed };
}

/** Take out the rules and conditions with nothing left in them. A layer stays: its name sets the order. */
function emptied(/** @type {Root} */ root) {
  root.walkRules((rule) => { if (rule.nodes.length === 0) rule.remove(); });
  // Inner conditions first, so an outer one they empty goes too.
  /** @type {AtRule[]} */
  const conditions = [];
  root.walkAtRules(/^(?:media|supports|container|starting-style)$/, (at) => { conditions.push(at); });
  for (const at of conditions.reverse()) if (at.nodes?.length === 0) at.remove();
}

/** The code of each script in a page that runs from the page itself. A block of JSON is data, and any other type is
    read as code, because a script may run it or copy it into the page. */
const codeOf = (/** @type {string} */ page) => tags(page, "script")
  .filter((tag) => tag.attributes.src === undefined && !/^\s*(?:[^\s;]*json|importmap|speculationrules)\b/i.test(tag.attributes.type ?? ""))
  .map((tag) => tag.text);
/** The page with the text of each of these tags changed to the one given for it. */
const withTexts = (/** @type {string} */ page, /** @type {Tag[]} */ at, /** @type {string[]} */ texts) => at.reduceRight((out, tag, i) => out.slice(0, tag.open) + texts[i] + out.slice(tag.close), page);
/** A hash in a policy: the three kinds a browser takes, in any case, and in either of base64's two alphabets. */
const HASH = /'(sha(?:256|384|512))-([\w+/-]+=*)'/gi;
const hashOf = (/** @type {string} */ kind, /** @type {string} */ text) => createHash(kind.toLowerCase()).update(text).digest("base64");
/** A hash in base64's first alphabet. @param {string} value */
const plain = (value) => value.replaceAll("-", "+").replaceAll("_", "/");
/** Which of these texts a hash in a policy is of, or -1. @param {string} kind @param {string} value @param {string[]} texts */
const textOf = (kind, value, texts) => texts.findIndex((text) => hashOf(kind, text) === plain(value));

/**
 * One built page without its unused CSS and without the hashes of scripts it can never run: its own where
 * the page router is off, and any page's where it is on. A policy that lists fewer hashes allows less, never more.
 * @param {string} html
 * @param {string} scripts every script the site ships
 * @param {string[]} [pages] every page of the site, this one included
 * @returns {{ html: string, removed: string[] }}
 */
export function prunePage(html, scripts, pages = [html]) {
  const sheets = tags(html, "style");
  const blocks = sheets.map((tag) => tag.text);
  // The page router swaps other pages' scripts into this document, under this document's policy.
  const routed = html.includes('name="astro-view-transitions-enabled"');
  // A page's own scripts write names too, so they are read as the site's files are.
  const written = [scripts, ...(routed ? pages : [html]).flatMap(codeOf)].join("\n");
  const { styles, removed } = pruneStyleBlocks(blocks, withTexts(html, sheets, sheets.map(() => "")), written);
  const carried = (routed ? pages : [html]).flatMap((page) => tags(page, "script").filter((tag) => tag.attributes.src === undefined).map((tag) => tag.text));
  // A policy lets a file run by the hash in its tag's integrity, or in the import map's, which is an inline script too.
  const named = [...carried, ...(routed ? pages : [html]).flatMap((page) => tags(page).map((tag) => tag.attributes.integrity ?? ""))].join("\n");
  const vouched = new Set(Array.from(named.matchAll(/(sha(?:256|384|512))-([\w+/-]+=*)/gi), ([, kind, value]) => `${kind.toLowerCase()}-${plain(value)}`));
  const runs = (/** @type {string} */ kind, /** @type {string} */ value) => textOf(kind, value, carried) !== -1 || vouched.has(`${kind.toLowerCase()}-${plain(value)}`);
  const out = withPolicies(withTexts(html, sheets, styles), (policy) => policy
    .replace(/script-src[^;]*/gi, (directive) => directive.replace(new RegExp(` ${HASH.source}`, HASH.flags), (entry, kind, value) => (runs(kind, value) ? entry : "")))
    // A policy that names its styles by hash has to name each one as it now reads.
    .replace(HASH, (entry, kind, value) => {
      const style = textOf(kind, value, blocks);
      return style === -1 ? entry : `'${kind}-${hashOf(kind, styles[style])}'`;
    }));
  return { html: out, removed };
}

/**
 * The page with each security policy in it changed, however its tag is written.
 * @param {string} html
 * @param {(policy: string) => string} change
 */
function withPolicies(html, change) {
  const policies = tags(html, "meta").filter(({ attributes }) => attributes["http-equiv"]?.toLowerCase() === "content-security-policy" && attributes.content !== undefined);
  return policies.reduceRight((page, { attributes, written }) => {
    const [start, end] = written.content;
    return `${page.slice(0, start)}content="${encode(change(attributes.content))}"${page.slice(end)}`;
  }, html);
}

/** @returns {AstroIntegration} */
export function prunePages() {
  let root = "";
  return {
    name: "prune-pages",
    hooks: {
      "astro:config:done": ({ config }) => { root = fileURLToPath(config.root); },
      "astro:build:done": async ({ dir }) => {
        const out = fileURLToPath(dir);
        const files = (await readdir(out, { recursive: true })).map(String);
        const scripts = (await Promise.all(files.filter((file) => /\.m?js$/.test(file)).map((file) => readFile(join(out, file), "utf8")))).join("\n");
        /** @type {Record<string, string[]>} */
        const report = {};
        const pages = files.filter((file) => file.endsWith(".html")).sort();
        const built = await Promise.all(pages.map((page) => readFile(join(out, page), "utf8")));
        for (const [i, page] of pages.entries()) {
          const { html, removed } = prunePage(built[i], scripts, built);
          await writeFile(join(out, page), html);
          report[page] = removed;
        }
        await mkdir(join(root, ".astro"), { recursive: true });
        await writeFile(join(root, ".astro", "pruned-css.json"), JSON.stringify(report, null, 1) + "\n");
      },
    },
  };
}
