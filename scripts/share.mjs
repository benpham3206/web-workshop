// What a link to the site shows, and what a search engine is told, worked out from the facts and the
// site's final address. The layout, the build, and `make publish-check` all read these rules from here,
// so a page and its checks cannot disagree. docs/reference/share-reference.md names the page behind
// each rule and the day it was read.

/** @import { Facts } from "../src/lib/facts.ts" */

/** The share picture's size. X shows a large card at 2:1 and asks for at least 300 by 157 pixels. Apple's TN3156 asks for at least 900 wide. */
export const SHARE_SIZE = { width: 1200, height: 600 };
/** The picture's address under the site's base path. A picture at public/share.png replaces the drawn one. */
export const SHARE_PATH = "/share.png";
/** The most characters X reads from an image's alt text. */
export const ALT_LIMIT = 420;
/** X asks for an image under 5 MB. */
export const SHARE_MAX_BYTES = 5 * 1024 * 1024;
export const SHARE_MIN_WIDTH = 900;

const LOCAL = /^(?:localhost|\[::1\]|0\.0\.0\.0|127(?:\.\d+){3}|.+\.(?:local|localhost))$/i;

/**
 * The address the site will have, from the SITE variable the build reads, or the reason there is none.
 * @param {string | undefined} value
 * @returns {{ url: string | null, problem: string | null }}
 */
export function siteAddress(value) {
  if (!value) return { url: null, problem: "SITE is not set. Build with SITE set to the site's final address, such as https://example.org." };
  /** @type {URL} */
  let address;
  try {
    address = new URL(value);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return { url: null, problem: `SITE is ${JSON.stringify(value)}, which is not an address.` };
  }
  if (address.protocol !== "https:") return { url: null, problem: `SITE is ${value}. The final address starts with https://.` };
  if (LOCAL.test(address.hostname)) return { url: null, problem: `SITE is ${value}, which points at this machine. Use the address visitors will type.` };
  if (address.pathname !== "/" || address.search || address.hash) {
    return { url: null, problem: `SITE is ${value}. Give only the origin, such as ${address.origin}, and set the path in BASE.` };
  }
  return { url: address.origin, problem: null };
}

/** The hosts an App Store link has: the store, and the older address that still leads to it. */
export const APP_STORE_HOSTS = ["apps.apple.com", "itunes.apple.com"];

/**
 * The link as an address, when it is an https link on one of the App Store's hosts with no port and no login, else null.
 * @param {string | undefined} link
 * @returns {URL | null}
 */
function appStoreAddress(link) {
  if (!link) return null;
  /** @type {URL} */
  let address;
  try {
    address = new URL(link);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return null;
  }
  const store = address.protocol === "https:" && APP_STORE_HOSTS.includes(address.hostname) && address.port === "" && !address.username && !address.password;
  return store ? address : null;
}

/**
 * Whether the link is on the App Store's own hosts. A link that is, and holds no id, is the owner's to complete.
 * @param {string | undefined} link
 */
export const isAppStoreLink = (link) => appStoreAddress(link) !== null;

/**
 * The digits of the app's App Store id, from the last part of the link's path, as Apple's page on Smart
 * App Banners describes the id: the number after `id` in the link. Null when the link holds none, or when it
 * is not an https link on apps.apple.com or itunes.apple.com, because an id on any other host names no app in
 * the App Store, and the banner and the badge would send a visitor there.
 * @param {string | undefined} link
 * @returns {string | null}
 */
export function appStoreId(link) {
  const address = appStoreAddress(link);
  if (!address) return null;
  const last = address.pathname.split("/").filter(Boolean).at(-1) ?? "";
  return /^id(\d+)$/.exec(last)?.[1] ?? null;
}

/**
 * What the share picture shows, for someone who cannot see it. The name, then its one line, cut to X's limit.
 * @param {string} name
 * @param {string} line
 */
export function shareAlt(name, line) {
  const whole = line.trim() ? `${name}. ${line}` : name;
  const letters = [...whole];
  if (letters.length <= ALT_LIMIT) return whole;
  return `${letters.slice(0, ALT_LIMIT - 1).join("").trimEnd()}…`;
}

/**
 * The size an SVG file draws at, from its viewBox, or else its width and height. Null when it states neither.
 * @param {string} text
 * @returns {{ width: number, height: number } | null}
 */
export function svgSize(text) {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return null;
  const attribute = (/** @type {string} */ name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(1).find((value) => value !== undefined);
  const box = attribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  if (box?.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0) return { width: box[2], height: box[3] };
  const [width, height] = [attribute("width"), attribute("height")].map((value) => parseFloat(value ?? ""));
  return width > 0 && height > 0 ? { width, height } : null;
}

/** What each platform id is called as an operating system. */
const SYSTEMS = { ios: "iOS", ipados: "iPadOS", macos: "macOS", watchos: "watchOS", visionos: "visionOS", tvos: "tvOS" };

/**
 * The operating systems the facts list, by name.
 * @param {Facts["platforms"]} platforms
 * @returns {string[]}
 */
export function operatingSystems(platforms) {
  return platforms.map((platform) => Object.entries(SYSTEMS).find(([id]) => id === platform.id)?.[1] ?? platform.device);
}

/**
 * The page's structured data. It states the name and the line, the address when there is one, the
 * operating systems the plan lists, and an install link once the app is released. It never states a
 * price, a rating, or a category, because no fact carries one.
 * @param {{ product: Facts["product"], platforms: Facts["platforms"], links: Facts["links"], url: string | null }} given
 */
export function structuredData({ product, platforms, links, url }) {
  const systems = operatingSystems(platforms);
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: product.name,
    ...(product.one_line ? { description: product.one_line } : {}),
    ...(url ? { url } : {}),
    ...(systems.length ? { operatingSystem: systems.join(", ") } : {}),
    ...(product.status === "released" && links.app_store ? { installUrl: links.app_store } : {}),
  };
}

/**
 * JSON for the inside of a script element. The characters that could end the element or the line are
 * written as escapes, which JSON reads back as the same text.
 * @param {unknown} value
 */
export function jsonForScript(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

const XML = /** @type {const} */ ({ "&": "&amp;", "'": "&apos;", '"': "&quot;", ">": "&gt;", "<": "&lt;" });
const escapeXml = (/** @type {string} */ text) => text.replace(/[&'"<>]/g, (char) => XML[/** @type {keyof typeof XML} */ (char)]);

/**
 * A sitemap of absolute addresses, within the limits the sitemap protocol sets.
 * @param {string[]} urls
 */
export function sitemapXml(urls) {
  if (urls.length > 50_000) throw new Error(`A sitemap lists at most 50,000 addresses, and this has ${urls.length}.`);
  for (const url of urls) {
    if (!/^https?:\/\//.test(url)) throw new Error(`${url} is not an absolute address.`);
    if (url.length >= 2048) throw new Error(`An address must be under 2,048 characters, and this one is ${url.length}.`);
  }
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + urls.map((url) => `<url><loc>${escapeXml(url)}</loc></url>\n`).join("") + "</urlset>\n";
  if (Buffer.byteLength(xml) > 52_428_800) throw new Error("A sitemap is at most 50 MB, and this is larger.");
  return xml;
}

/**
 * The one robots.txt line that does work, a pointer to the sitemap. Every page stays open to crawlers.
 * @param {string} sitemapUrl
 */
export function robotsTxt(sitemapUrl) {
  return `User-agent: *\nAllow: /\n\nSitemap: ${sitemapUrl}\n`;
}

/** Each sitemap a robots.txt names. A reader takes the line in any case and with spaces around its name. @param {string} robots */
export const sitemapsNamed = (robots) => [...robots.matchAll(/^[ \t\uFEFF]*sitemap[ \t]*:[ \t]*(\S+)/gim)].map((match) => match[1]);
