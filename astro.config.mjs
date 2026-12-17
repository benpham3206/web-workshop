import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import { site } from "./src/site.ts";
import { prunePages } from "./scripts/prune-page.mjs";
import { buildOutputs } from "./scripts/outputs.mjs";


// SITE and BASE come from the deploy (GitHub Pages sets them in CI); local runs use the root.
export default defineConfig({
  site: process.env.SITE ?? "http://localhost:4321",
  base: process.env.BASE ?? "/",
  trailingSlash: "always",
  // React runs only in islands that load after the page paints: the hero demo and the tabs.
  // After the build, each page loses the CSS and script hashes it can never use (scripts/prune-page.mjs).
  // Last, the build writes what needs the finished pages: the share picture, the sitemap, robots.txt when
  // SITE is set, and notices.txt (scripts/outputs.mjs).
  integrations: [react(), prunePages(), buildOutputs()],
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  // Every stylesheet goes into the page, so the first paint waits for the document and nothing else.
  build: { inlineStylesheets: "always" },
  // A Content-Security-Policy meta tag on every page. GitHub Pages cannot send
  // headers, so the meta tag is the policy; it cannot set frame-ancestors (see AGENTS.md).
  security: {
    csp: {
      algorithm: "SHA-256",
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
      // Scripts stay strict: only 'self' and Astro's hashed inline scripts run.
      // Styles allow inline: the stylesheets are written into each page, and the hero demo and the
      // islands set style attributes, which hashes cannot cover. Inline styles cannot run code.
      styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
    },
  },
  // Shiki colors code from a theme of its own, and world.md names every color the site may use.
  // Code blocks stay plain, in the site's text color. The policy above would allow Shiki's inline styles.
  markdown: { syntaxHighlight: false },
  vite: {
    // Each loader's build-time switch excludes its dynamic import when off.
    define: { __WORLD__: JSON.stringify(site.world), __MASCOT__: JSON.stringify(site.mascot) },
    // The dev server must pre-bundle React, or the islands fail to hydrate in `astro dev`.
    optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"] },
  },
});
