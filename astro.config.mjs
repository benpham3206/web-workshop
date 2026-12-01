import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import { site } from "./src/site.ts";


// SITE and BASE come from the deploy (GitHub Pages sets them in CI); local runs use the root.
export default defineConfig({
  site: process.env.SITE ?? "http://localhost:4321",
  base: process.env.BASE ?? "/",
  trailingSlash: "always",
  // React runs only in islands that load after the page paints: the hero demo and the tabs.
  integrations: [react()],
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  build: { inlineStylesheets: "auto" },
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
      // Styles allow inline: the hero demo and the islands set style attributes,
      // which hashes cannot cover. Inline styles cannot run code.
      styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
    },
  },
  // Shiki colors code with inline styles, which the policy blocks. Code blocks stay plain.
  markdown: { syntaxHighlight: false },
  vite: {
    // Build-time switch: when the world is off, the dynamic import in
    // WorldLoader is dead code and nothing from src/world ships.
    define: { __WORLD__: JSON.stringify(site.world) },
    // The dev server must pre-bundle React, or the islands fail to hydrate in `astro dev`.
    optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"] },
  },
});
