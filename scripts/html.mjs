// The tags of a page, read the way a browser reads them, for every script here that looks inside HTML.
//
// A pattern for one tag misses what a browser accepts: a name in capitals, a value in single quotes or none, a ">"
// inside a value. It also finds tags that are not there, inside a comment or a script's own text. This follows the
// HTML standard's tokenizer (https://html.spec.whatwg.org/multipage/parsing.html#tokenization, read 2026-12-15). It
// builds no tree, so it does not know where an element with children ends.

/**
 * @typedef {object} Tag
 * @property {string} name in lower case
 * @property {Record<string, string>} attributes names in lower case, values decoded, and the first of two with one name
 * @property {string} text what a script, a style, a title, or a textarea holds, as written. "" for any other tag
 * @property {"" | "template" | "noscript"} inside a template is not on the page, and a noscript is not read while scripts run
 * @property {number} open where the tag's text starts in the page
 * @property {number} close where that text ends
 */

/** Elements whose content is text up to their own end tag, so a "<" in them starts no tag. */
const TEXT_ONLY = new Set(["script", "style", "title", "textarea", "xmp", "iframe", "noembed", "noframes"]);
const NAMED = /** @type {Record<string, string>} */ ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" });

/** Text with its character references read: the five named ones a build writes, and any number. */
export const decode = (/** @type {string} */ text) => text.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, (whole, name, decimal, hex) => {
  if (name) return NAMED[name.toLowerCase()];
  const point = hex ? Number.parseInt(hex, 16) : Number(decimal);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
});

const ATTRIBUTE = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'][^\s>]*)))?/y;

/**
 * Every start tag of a page, in order.
 * @param {string} html
 * @param {...string} names only these tags, or every tag when none is given
 * @returns {Tag[]}
 */
export function tags(html, ...names) {
  /** @type {Tag[]} */
  const found = [];
  const depth = { template: 0, noscript: 0 };
  let at = 0;
  while ((at = html.indexOf("<", at)) !== -1) {
    if (html.startsWith("<!--", at)) {
      // "<!-->" and "<!--->" are whole comments, and "--!>" ends one too.
      const end = /^<!--(?:-?>|[\s\S]*?--!?>)/.exec(html.slice(at));
      if (!end) break;
      at += end[0].length;
      continue;
    }
    const start = /^<(\/?)([a-z][^\s/>]*)/i.exec(html.slice(at, at + 200));
    if (!start) {
      // A doctype and "<?" run to the next ">". Any other "<" is text.
      at = /^<[!?/]/.test(html.slice(at, at + 2)) ? end(html, at) : at + 1;
      continue;
    }
    const name = start[2].toLowerCase();
    /** @type {Record<string, string>} */
    const attributes = {};
    ATTRIBUTE.lastIndex = at + start[0].length;
    let last = ATTRIBUTE.lastIndex;
    for (let match = ATTRIBUTE.exec(html); match; match = ATTRIBUTE.exec(html)) {
      const key = match[1].toLowerCase();
      if (!Object.hasOwn(attributes, key)) attributes[key] = decode(match[2] ?? match[3] ?? match[4] ?? "");
      last = ATTRIBUTE.lastIndex;
    }
    const open = end(html, last);
    if (start[1]) {
      if (name === "template" || name === "noscript") depth[name] = Math.max(0, depth[name] - 1);
      at = open;
      continue;
    }
    let close = open;
    if (TEXT_ONLY.has(name)) {
      const ending = new RegExp(`</${name}(?=[\\s/>])`, "gi");
      ending.lastIndex = open;
      close = ending.exec(html)?.index ?? html.length;
    }
    if (!names.length || names.includes(name)) {
      found.push({ name, attributes, text: html.slice(open, close), inside: depth.template ? "template" : depth.noscript ? "noscript" : "", open, close });
    }
    // A template with a shadow root is drawn where it stands, so what it holds is on the page.
    if (name === "noscript" || (name === "template" && !("shadowrootmode" in attributes))) depth[name] += 1;
    at = close;
  }
  return found;
}

/** Just past the next ">". */
function end(/** @type {string} */ html, /** @type {number} */ from) {
  const at = html.indexOf(">", from);
  return at === -1 ? html.length : at + 1;
}

/** The words of an attribute that holds several, in lower case. @param {string | undefined} value */
export const words = (value) => (value ?? "").toLowerCase().split(/\s+/).filter(Boolean);

/** The type names a browser runs as a classic script: https://mimesniff.spec.whatwg.org/#javascript-mime-type, read 2026-12-15. */
const JAVASCRIPT = /^(?:(?:application|text)\/(?:x-)?(?:ecma|java)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/;

/**
 * What a browser does with a script element: runs it as a classic script or as a module, or leaves it alone as data.
 * @param {Tag} script
 * @returns {"classic" | "module" | "data"}
 */
export function scriptKind({ attributes: { type, language } }) {
  const named = (type ?? (language ? `text/${language}` : "")).trim().toLowerCase();
  if (named === "module") return "module";
  return !named || JAVASCRIPT.test(named) ? "classic" : "data";
}
