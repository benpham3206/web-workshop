// The tags of a page, read the way a browser reads them, for every script here that looks inside HTML.
//
// A pattern for one tag misses what a browser accepts: a name in capitals, a value in single quotes or none, a ">"
// inside a value. It also finds tags that are not there, inside a comment or a script's own text. parse5's tokenizer
// follows the HTML standard, and this adds what the standard's tree builder tells it: which elements hold only text
// (https://html.spec.whatwg.org/multipage/parsing.html#parsing-main-inhead, read 2026-12-15). It builds no tree, so
// its time grows with the page's length and not with how deep a page nests, which matters for a page that
// `make live-check` fetched from somewhere else.
import { Tokenizer, TokenizerMode } from "parse5";

/** @import { Token } from "parse5" */

/**
 * @typedef {object} Tag
 * @property {string} name in lower case
 * @property {Record<string, string>} attributes names in lower case, values decoded, and the first of two with one name
 * @property {Record<string, [number, number]>} written where each attribute, its name and its value, stands in the page
 * @property {string} text what a script, a style, a title, or a textarea holds, as written. "" for any other tag
 * @property {"" | "template" | "noscript"} inside what holds the tag. A template is not on the page, and a noscript is not
 *   read while scripts run
 * @property {boolean} shadow whether it stands in a shadow root, which is drawn on the page and keeps its ids to itself, or
 *   is the template that opens one, which is never on the page
 * @property {number} open where the tag's text starts in the page
 * @property {number} close where that text ends
 */

/** Elements whose content is text up to their own end tag, so a "<" in them starts no tag. */
const TEXT_ONLY = new Map([
  ["script", TokenizerMode.SCRIPT_DATA], ["title", TokenizerMode.RCDATA], ["textarea", TokenizerMode.RCDATA],
  ...["style", "xmp", "iframe", "noembed", "noframes"].map((name) => /** @type {const} */ ([name, TokenizerMode.RAWTEXT])),
  ["plaintext", TokenizerMode.PLAINTEXT],
]);
/** In a drawing or a formula every element is markup, and a script or a style in one is read as markup too. */
const DRAWN = ["svg", "math"];
/** These hold HTML again, the first three in a drawing and the rest in a formula. */
const HTML_AGAIN = ["foreignobject", "desc", "title", "mi", "mo", "mn", "ms", "mtext"];
/** Each of these ends any drawing it stands in: https://html.spec.whatwg.org/multipage/parsing.html#parsing-main-inforeign */
const ENDS_A_DRAWING = new Set(("b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr "
  + "ol p pre ruby s small span strong strike sub sup table tt u ul var").split(" "));
/** How deep drawings are followed. A browser stops nesting near here too, and a page of open tags then stays quick to read. */
const DEEPEST = 512;
const ignore = () => {};

/**
 * Every start tag of a page, in order.
 * @param {string} html
 * @param {...string} names only these tags, or every tag when none is given
 * @returns {Tag[]}
 */
export function tags(html, ...names) {
  /** @type {Tag[]} */
  const found = [];
  const depth = { template: 0, noscript: 0, shadow: 0 };
  const opensShadow = (/** @type {string} */ name, /** @type {Record<string, string>} */ attributes) => name === "template" && /^(?:open|closed)$/i.test(attributes.shadowrootmode ?? "");
  /** What each open template is: one that names a shadow root is drawn where it stands. @type {("template" | "shadow")[]} */
  const templates = [];
  /** The drawings, formulas, and places for HTML in them that are open. @type {string[]} */
  const around = [];
  const drawing = () => DRAWN.includes(around[around.length - 1]);
  /** The last tag that holds only text, until its end tag comes. @type {Tag | null} */
  let holds = null;
  const ended = (/** @type {number} */ at) => {
    if (holds) [holds.close, holds.text] = [at, html.slice(holds.open, at)];
    holds = null;
  };
  const tokenizer = new Tokenizer({ sourceCodeLocationInfo: true }, {
    onStartTag(/** @type {Token.TagToken} */ { tagName: name, attrs, selfClosing, location }) {
      const { startOffset, endOffset, attrs: written = {} } = /** @type {Token.LocationWithAttributes} */ (location);
      if (holds && name === holds.name) ended(startOffset);
      if (ENDS_A_DRAWING.has(name)) while (drawing()) around.pop();
      const drawn = drawing();
      const attributes = Object.fromEntries(attrs.map((attribute) => [attribute.name, attribute.value]));
      /** @type {Tag} */
      const tag = {
        name, attributes, text: "", inside: /** @type {const} */ (["template", "noscript"]).find((name) => depth[name]) ?? "", open: endOffset, close: endOffset,
        shadow: depth.shadow > 0 || opensShadow(name, attributes),
        written: Object.fromEntries(Object.entries(written).map(([key, at]) => [key, [at.startOffset, at.endOffset]])),
      };
      if (!names.length || names.includes(name)) found.push(tag);
      if (drawn && selfClosing) return;
      const mode = TEXT_ONLY.get(name);
      if (mode !== undefined) {
        holds = tag;
        if (!drawn) tokenizer.state = mode;
      }
      if (around.length < DEEPEST && (DRAWN.includes(name) ? !selfClosing : drawn && HTML_AGAIN.includes(name))) around.push(name);
      if (name === "template") templates.push(opensShadow(name, attributes) ? "shadow" : "template");
      const opens = name === "template" ? templates[templates.length - 1] : name;
      if (opens === "noscript" || name === "template") depth[/** @type {keyof typeof depth} */ (opens)] += 1;
      tokenizer.inForeignNode = drawing();
    },
    onEndTag(/** @type {Token.TagToken} */ { tagName: name, location }) {
      if (holds && name === holds.name) ended(/** @type {Token.Location} */ (location).startOffset);
      const closes = name === "template" ? templates.pop() : name === "noscript" && depth.noscript ? name : undefined;
      if (closes) depth[closes] -= 1;
      const opened = around.lastIndexOf(name);
      if (opened !== -1) around.length = opened;
      tokenizer.inForeignNode = drawing();
    },
    onEof: () => ended(html.length),
    onCharacter: ignore, onNullCharacter: ignore, onWhitespaceCharacter: ignore, onComment: ignore, onDoctype: ignore,
  });
  tokenizer.write(html, true);
  return found;
}

/** The tags a browser acts on while scripts run: none in a template and none in a noscript. */
export const pageTags = (/** @type {string} */ html, /** @type {string[]} */ ...names) => tags(html, ...names).filter((tag) => !tag.inside);
/** The tags a reader that runs no script finds on the page, such as a search engine's: none in a template. */
export const writtenTags = (/** @type {string} */ html, /** @type {string[]} */ ...names) => tags(html, ...names).filter((tag) => tag.inside !== "template");

/** Text with its character references read, as an attribute's value is. @param {string} text */
export const decode = (text) => tags(`<a title="${text.replaceAll('"', "&quot;")}">`)[0].attributes.title;
/** Text written so that it can stand in an attribute in double quotes. @param {string} text */
export const encode = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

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
