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
import { pngSize } from "./share-image.mjs";
import { ALT_LIMIT, appStoreId, SHARE_MAX_BYTES, SHARE_MIN_WIDTH, siteAddress } from "./share.mjs";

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
  if (link && !appStoreId(link)) {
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
 * The address the canonical link, the sitemap, and the share picture's address are built from.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
function addressProblems(root, env) {
  const { url, problem } = siteAddress(env.SITE);
  if (!url) return [`${problem} Until then the build leaves out the canonical link, og:url, the share picture's address, the sitemap, and robots.txt, and the links in rss.xml are not the final ones.`];
  const home = join(root, "dist/index.html");
  if (existsSync(home) && !/rel="canonical"/.test(readFileSync(home, "utf8"))) {
    return ["dist/ was built before SITE was set, so its pages have no canonical link and it has no sitemap. Build again with SITE set."];
  }
  return [];
}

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems(process.cwd());
  for (const line of found) console.error(line);
  if (!found.length) console.log(existsSync(PLACEHOLDERS) ? "Ready to publish: no example content and no placeholder link." : `No ${PLACEHOLDERS} here, so only the links were checked.`);
  // The checks product.json turns off come last, so a site never goes live with one unnoticed. No test ran here to say more.
  for (const line of report(process.cwd(), false)) console.log(line);
  if (found.length) process.exit(1);
}
