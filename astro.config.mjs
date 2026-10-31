import { defineConfig } from "astro/config";
import { site } from "./src/site.ts";


// SITE and BASE come from the deploy (GitHub Pages sets them in CI); local runs use the root.
export default defineConfig({
  site: process.env.SITE ?? "http://localhost:4321",
  base: process.env.BASE ?? "/",
  trailingSlash: "always",
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  build: { inlineStylesheets: "auto" },
  vite: {
    // Build-time switch: when the world is off, the dynamic import in
    // WorldLoader is dead code and nothing from src/world ships.
    define: { __WORLD__: JSON.stringify(site.world) },
  },
});
