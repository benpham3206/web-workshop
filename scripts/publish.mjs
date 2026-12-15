// `make publish-check`: stop a site going live while it still shows the workshop's example.
//
// Generation writes .web-workshop-placeholders.json: the hash of each starting file that
// describes the example and not this product. A file whose hash still matches was never
// replaced. A link that points at example.com was never filled in.
//
// It also names what a link to the site and a search engine still lack: the site's final address (SITE),
// the app's App Store id and badge, and a share picture the builder supplied that X or Apple would not use.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { report } from "./checks.mjs";
import { words, writtenTags } from "./html.mjs";
import { pagePaths } from "./outputs.mjs";
import { pngSize } from "./share-image.mjs";
import { ALT_LIMIT, APP_STORE_HOSTS, appStoreId, isAppStoreLink, SHARE_MAX_BYTES, SHARE_MIN_WIDTH, siteAddress, sitemapsNamed } from "./share.mjs";
import { unreadableAs } from "./unreadable.mjs";

export const PLACEHOLDERS = ".web-workshop-placeholders.json";
const FACTS = "src/data/facts.json";

/**
 * Every reason this site is not ready to publish, as one line each.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env] where SITE is read, which the build reads from too
 */
export function problems(root, env = process.env) {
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
    const { product, links = {} } = JSON.parse(readFileSync(facts, "utf8"));
    for (const [name, url] of Object.entries(links)) {
      if (typeof url === "string" && /^https?:\/\/(www\.)?example\.(com|org|net)(\/|$)/.test(url)) {
        found.push(`The ${name} link is ${url}. Set links.${name} in product.json in the app, then update this site.`);
      }
    }
    found.push(...appStoreProblems(root, product?.status ?? null, links.app_store));
  }
  found.push(...addressProblems(root, env), ...sharePictureProblems(root));
  return found;
}

/**
 * The App Store id the iPhone banner needs, and the badge the page shows beside it. The workshop ships no
 * badge: Apple's license for the artwork is "non-transferable" and runs "only while You are a member of the
 * Apple Developer Program" (developer.apple.com/app-store/marketing/guidelines, read 2026-12-14), so each
 * builder takes the badge from Apple's own tools.
 * @param {string} root
 * @param {string | null} status
 * @param {string | undefined} link
 */
function appStoreProblems(root, status, link) {
  /** @type {string[]} */
  const found = [];
  const badge = existsSync(join(root, "public/app-store-badge.svg"));
  if (link && !isAppStoreLink(link)) {
    found.push(`links.app_store is ${link}, which is not an https link on ${APP_STORE_HOSTS.join(" or ")}, so the iPhone banner and the badge name no app in the App Store. Use the link App Store Connect gives, which starts with one of those and ends in id and digits. Change it in product.json in the app, then update this site.`);
  } else if (link && !appStoreId(link)) {
    found.push(`links.app_store is ${link}, which holds no App Store id. The iPhone banner and the badge need the link App Store Connect gives, which ends in id and digits. Change it in product.json in the app, then update this site.`);
  } else if (!link && status === "released") {
    found.push("The app is released, and links.app_store is not set, so the page has no App Store link, no iPhone banner, and no badge. Set it in product.json in the app, then update this site.");
  } else if (link && status === "released" && !badge) {
    found.push("The app is released, and public/app-store-badge.svg is missing, so the page shows no badge. Download the badge with your own developer account from Apple's App Store marketing tools. Its license is non-transferable, so this repository does not ship it.");
  }
  if (badge && !appStoreId(link)) found.push("public/app-store-badge.svg is there, and links.app_store holds no App Store id, so the page hides the badge. Set the link in product.json in the app, then update this site.");
  return found;
}

/**
 * The address the canonical link, the sitemap, and the share picture's address are built from, and whether dist/
 * was built for it. A build keeps the address it was made with, so one made for another SITE or another BASE
 * says so in its canonical link, og:url, sitemap, and robots.txt, and would go live pointing there.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
function addressProblems(root, env) {
  const { url, problem } = siteAddress(env.SITE);
  if (!url) return [`${problem} Until then the build leaves out the canonical link, og:url, the share picture's address, the sitemap, and robots.txt, and the links in rss.xml are not the final ones.`];
  const dist = join(root, "dist");
  const home = join(dist, "index.html");
  if (!existsSync(home)) return [];
  if (!canonicalsOf(readFileSync(home, "utf8")).length) {
    return ["dist/ was built before SITE was set, so its pages have no canonical link and it has no sitemap. Build again with SITE set."];
  }
  const base = `/${(env.BASE ?? "/").replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
  const here = `${url}${base}`;
  const again = `dist/ was built for another address. Build again with SITE set to ${url}${base === "/" ? "" : ` and BASE set to ${base}`}.`;
  /** @type {string[]} */
  const found = [];
  /** @type {string[]} */
  const pages = [];
  for (const path of pagePaths(dist, base)) {
    const file = path.endsWith("/") ? `${path}index.html` : path;
    const page = join(dist, ...file.slice(base.length).split("/"));
    if (!existsSync(page)) continue;
    const html = readFileSync(page, "utf8");
    const expected = `${url}${path}`;
    const ogUrls = writtenTags(html, "meta").filter(({ attributes }) => (attributes.property ?? "").toLowerCase() === "og:url");
    // A page that names two addresses is told about each wrong one, since a search engine may take either.
    const wrong = [...canonicalsOf(html).map(({ attributes }) => ["its canonical link", attributes.href]), ...ogUrls.map(({ attributes }) => ["its og:url", attributes.content])]
      .filter(([, value]) => value !== expected).map(([name, value]) => `${name} at ${value}`);
    if (wrong.length) pages.push(`dist${file.slice(base.length - 1)} has ${wrong.join(" and ")}, and the address of this page is ${expected}. ${again}`);
  }
  // One line for the pages, since a build made for another address is wrong in every page alike.
  if (pages.length) found.push(pages.length === 1 ? pages[0] : `${pages[0]} ${pages.length - 1} more page${pages.length === 2 ? " says" : "s say"} the same.`);
  const sitemap = join(dist, "sitemap.xml");
  if (existsSync(sitemap)) {
    const locs = [...readFileSync(sitemap, "utf8").matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map((match) => match[1]);
    const elsewhere = locs.filter((loc) => !loc.startsWith(here));
    if (elsewhere.length) found.push(`dist/sitemap.xml lists ${elsewhere[0]}${elsewhere.length > 1 ? ` and ${elsewhere.length - 1} more` : ""}, and this site's address is ${here}. ${again}`);
    else if (locs.length && !locs.includes(here)) found.push(`dist/sitemap.xml does not list ${here}, the address of this site's home page. ${again}`);
  }
  const robots = join(dist, "robots.txt");
  if (existsSync(robots)) {
    const named = sitemapsNamed(readFileSync(robots, "utf8"));
    const elsewhere = named.filter((address) => !address.startsWith(here));
    // An address on this site has to lead to a file the build made, or a search engine is sent to nothing.
    const isFile = (/** @type {string} */ path) => unreadableAs(false, () => statSync(path).isFile());
    const gone = named.filter((address) => address.startsWith(here) && !isFile(join(dist, ...address.slice(here.length).split(/[?#]/)[0].split("/"))));
    if (elsewhere.length) found.push(`dist/robots.txt names the sitemap at ${elsewhere[0]}, and this site's address is ${here}. ${again}`);
    if (gone.length) found.push(`dist/robots.txt names the sitemap at ${gone[0]}, and dist/ has no file there. Name ${here}sitemap.xml, or add the file to public/.`);
  }
  return found;
}

const canonicalsOf = (/** @type {string} */ html) => writtenTags(html, "link").filter(({ attributes }) => words(attributes.rel).includes("canonical"));

/**
 * A picture the builder put at public/share.png has to be one X and Messages will use, and its alt text has to fit.
 * @param {string} root
 */
function sharePictureProblems(root) {
  /** @type {string[]} */
  const found = [];
  const picture = join(root, "public/share.png");
  const alt = join(root, "public/share-alt.txt");
  if (existsSync(picture)) {
    const bytes = readFileSync(picture);
    const size = pngSize(bytes);
    if (!size) found.push("public/share.png is not a PNG. X does not take SVG, and this site's share picture is a PNG.");
    else {
      if (size.width !== 2 * size.height) found.push(`public/share.png is ${size.width} by ${size.height}. X shows a large card at 2:1, so make it twice as wide as it is tall.`);
      if (size.width < SHARE_MIN_WIDTH) found.push(`public/share.png is ${size.width} pixels wide. Apple's note on Messages previews (TN3156) asks for at least ${SHARE_MIN_WIDTH}.`);
    }
    if (statSync(picture).size >= SHARE_MAX_BYTES) found.push("public/share.png is 5 MB or more. X reads an image under 5 MB.");
  }
  if (existsSync(alt)) {
    if (!existsSync(picture)) found.push("public/share-alt.txt describes public/share.png, which is not there, so the page ignores it. Add the picture or delete the text.");
    else {
      const text = readFileSync(alt, "utf8").replace(/\s+/g, " ").trim();
      if ([...text].length > ALT_LIMIT) found.push(`public/share-alt.txt is ${[...text].length} characters. X reads at most ${ALT_LIMIT} of an image's alt text.`);
    }
  }
  return found;
}

/**
 * A picture the builder put at public/share.png that is a PNG by its header and cannot be decoded whole: a copy that
 * stopped early, or bytes changed in the middle. Its header still states a size, so `problems` passes it. This is
 * apart from `problems` only because decoding is asynchronous, and the command runs both.
 * @param {string} root
 * @returns {Promise<string[]>}
 */
export async function decodeProblems(root) {
  const picture = join(root, "public/share.png");
  if (!existsSync(picture)) return [];
  const bytes = readFileSync(picture);
  if (!pngSize(bytes)) return [];
  try {
    const { default: sharp } = await import("sharp");
    await sharp(bytes).raw().toBuffer();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return [`public/share.png is cut short or damaged: ${reason}. X and Messages would show no picture. Export it again, whole.`];
  }
  return [];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = [...problems(process.cwd()), ...await decodeProblems(process.cwd())];
  for (const line of found) console.error(line);
  if (!found.length) console.log(existsSync(PLACEHOLDERS) ? "Ready to publish: no example content and no placeholder link." : `No ${PLACEHOLDERS} here, so only the links were checked.`);
  // The checks product.json turns off come last, so a site never goes live with one unnoticed. No test ran here to say more.
  for (const line of report(process.cwd(), false)) console.log(line);
  if (found.length) process.exit(1);
}
