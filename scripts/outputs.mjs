// What the build writes besides the pages, once they are built: the share picture, the sitemap, robots.txt,
// and notices.txt. The first three need the site's final address (the SITE variable), which a page cannot
// know on its own. Without it none is written, the pages carry no tag that points at one, and
// `make publish-check` says SITE is missing. A file of the same name that the builder wrote stays as it is.
// notices.txt is written last, from what dist/ then holds.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildNotices, shippedModules } from "./notices.mjs";
import { drawShareImage } from "./share-image.mjs";
import { ALT_LIMIT, robotsTxt, siteAddress, sitemapXml, svgSize } from "./share.mjs";

/** @import { AstroIntegration } from "astro" */
/** @import { Facts } from "../src/lib/facts.ts" */

const readIfThere = (/** @type {string} */ file) => (existsSync(file) ? readFileSync(file, "utf8") : null);

/**
 * What the pages need from SITE and from two files a builder may put in public/: share-alt.txt, the alt text
 * for their own share picture, and app-store-badge.svg, the badge Apple gave them. The build hands this to
 * every page as __SHARE__. The badge is shown 40 pixels tall, the least Apple's guidelines allow on screen.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 */
export function shareSettings(root, env = process.env) {
  // The text describes the builder's picture, so it is read only when that picture is there.
  const alt = existsSync(join(root, "public/share.png")) ? readIfThere(join(root, "public/share-alt.txt"))?.replace(/\s+/g, " ").trim() || null : null;
  if (alt && [...alt].length > ALT_LIMIT) throw new Error(`public/share-alt.txt is ${[...alt].length} characters, and X reads at most ${ALT_LIMIT} of an image's alt text.`);
  const badge = readIfThere(join(root, "public/app-store-badge.svg"));
  const size = badge === null ? null : svgSize(badge);
  if (badge !== null && !size) throw new Error("public/app-store-badge.svg states no viewBox and no width and height, so the page cannot hold its place for it.");
  return { site: siteAddress(env.SITE).url, alt, badge: size ? { width: Math.round((size.width / size.height) * 40), height: 40 } : null };
}

/**
 * The address of every page in a built folder, under the base path, with the not-found page left out.
 * @param {string} dist
 * @param {string} base
 */
export function pagePaths(dist, base) {
  return readdirSync(dist, { recursive: true }).map((file) => String(file).split(sep).join("/"))
    .filter((file) => file.endsWith(".html") && file !== "404.html")
    .map((file) => `${base}${file.replace(/(?:^|\/)index\.html$/, (m) => (m.startsWith("/") ? "/" : ""))}`)
    .sort();
}

/** @returns {AstroIntegration} */
export function buildOutputs() {
  const { plugin, shipped } = shippedModules();
  let root = "";
  let base = "/";
  return {
    name: "build-outputs",
    hooks: {
      "astro:config:setup": ({ config, updateConfig }) => {
        root = fileURLToPath(config.root);
        base = config.base.replace(/\/?$/, "/");
        updateConfig({ vite: { plugins: [plugin], define: { __SHARE__: JSON.stringify(shareSettings(root)) } } });
      },
      "astro:build:done": async ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        /** @type {Facts} */
        const facts = JSON.parse(readFileSync(join(root, "src/data/facts.json"), "utf8"));
        /** @type {Record<string, string>} */
        const generated = {};
        /** Writes a file unless the builder's own is already there, copied from public/ or made by a page. */
        const write = async (/** @type {string} */ file, /** @type {string} */ how, /** @type {() => string | Buffer | Promise<Buffer>} */ make) => {
          if (existsSync(join(out, file))) return;
          writeFileSync(join(out, file), await make());
          generated[file] = how;
        };
        const { url } = siteAddress(process.env.SITE);
        if (url) {
          await write("share.png", "Drawn by the build from this site's name, one line, colors, and mark (public/favicon.svg).", async () => {
            const mark = join(root, "public/favicon.svg");
            const { png } = await drawShareImage({
              name: facts.product.name, line: facts.product.one_line,
              colors: { page: facts.tokens.light.page, text: facts.tokens.light.text, quiet: facts.tokens.light.quiet },
              mark: existsSync(mark) ? readFileSync(mark) : null,
            });
            return png;
          });
          await write("sitemap.xml", "Written by the build from the pages it built.", () => sitemapXml(pagePaths(out, base).map((path) => `${url}${path}`)));
          // robots.txt is read at the top of the host (RFC 9309, section 2.3), so a site under a base path has none.
          if (base === "/") await write("robots.txt", "Written by the build to point crawlers at the sitemap.", () => robotsTxt(`${url}/sitemap.xml`));
        }
        const { text, problems } = buildNotices({ dist: out, root, name: facts.product.name, shipped, generated });
        if (problems.length) throw new Error(`notices.txt cannot be written:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
        writeFileSync(join(out, "notices.txt"), text);
        logger.info(`wrote ${[...Object.keys(generated), "notices.txt"].join(", ")}`);
      },
    },
  };
}
