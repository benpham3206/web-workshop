// What the build writes besides the pages, once they are built: the share picture, the sitemap, robots.txt,
// and notices.txt. The first three need the site's final address (the SITE variable), which a page cannot
// know on its own. Without it none is written, the pages carry no tag that points at one, and
// `make publish-check` says SITE is missing. notices.txt is written last, from what dist/ then holds.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildNotices, shippedModules } from "./notices.mjs";
import { drawShareImage } from "./share-image.mjs";
import { robotsTxt, siteAddress, sitemapXml } from "./share.mjs";

/** @import { AstroIntegration } from "astro" */
/** @import { Facts } from "../src/lib/facts.ts" */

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
        updateConfig({ vite: { plugins: [plugin] } });
      },
      "astro:build:done": async ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        /** @type {Facts} */
        const facts = JSON.parse(readFileSync(join(root, "src/data/facts.json"), "utf8"));
        /** @type {Record<string, string>} */
        const generated = {};
        const { url } = siteAddress(process.env.SITE);
        if (url) {
          // A picture the builder put at public/share.png is already in dist/ and stays.
          if (!existsSync(join(out, "share.png"))) {
            const mark = join(root, "public/favicon.svg");
            const { png } = await drawShareImage({
              name: facts.product.name, line: facts.product.one_line,
              colors: { page: facts.tokens.light.page, text: facts.tokens.light.text, quiet: facts.tokens.light.quiet },
              mark: existsSync(mark) ? readFileSync(mark) : null,
            });
            writeFileSync(join(out, "share.png"), png);
            generated["share.png"] = "Drawn by the build from this site's name, one line, colors, and mark (public/favicon.svg).";
          }
          writeFileSync(join(out, "sitemap.xml"), sitemapXml(pagePaths(out, base).map((path) => `${url}${path}`)));
          generated["sitemap.xml"] = "Written by the build from the pages it built.";
          // robots.txt is read at the top of the host (RFC 9309, section 2.3), so a site under a base path has none.
          if (base === "/") {
            writeFileSync(join(out, "robots.txt"), robotsTxt(`${url}/sitemap.xml`));
            generated["robots.txt"] = "Written by the build to point crawlers at the sitemap.";
          }
        }
        const { text, problems } = buildNotices({ dist: out, root, name: facts.product.name, shipped, generated });
        if (problems.length) throw new Error(`notices.txt cannot be written:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
        writeFileSync(join(out, "notices.txt"), text);
        logger.info(`wrote notices.txt${url ? ", sitemap.xml, and the share picture" : ""}${url && base === "/" ? ", robots.txt" : ""}`);
      },
    },
  };
}
