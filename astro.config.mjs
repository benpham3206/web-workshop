import { defineConfig } from "astro/config";

// SITE and BASE come from the deploy (GitHub Pages sets them in CI); local runs use the root.
export default defineConfig({
  site: process.env.SITE ?? "http://localhost:4321",
  base: process.env.BASE ?? "/",
  trailingSlash: "always",
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  build: { inlineStylesheets: "auto" },
});
