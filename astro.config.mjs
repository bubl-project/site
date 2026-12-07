import { defineConfig } from "astro/config";
import tailwind from "@astrojs/tailwind";

/**
 * The oldest browsers the site's scripts run on: bubl-link's (its
 * vite.config.ts, `OLDEST_ENGINES`), since a browser that pays on a carwash's
 * page comes back to /pagopar/<hash> (404.astro). esbuild lowers the syntax
 * to the oldest of them, Chrome 63. Astro's default, esnext, would leave `?.`
 * and `??`: Chrome before 80 wouldn't run the module at all, and the return
 * would stay on «Confirmando tu pago…». tests/build.test.mjs checks it.
 */
const SCRIPT_TARGET = ["chrome63", "edge79", "firefox78", "safari14"];

export default defineConfig({
  site: "https://app.debubl.com",
  integrations: [tailwind()],
  build: {
    assets: "_assets",
  },
  vite: {
    build: {
      target: SCRIPT_TARGET,
      // The CSS keeps Astro's default, as before (it would follow `target`).
      cssTarget: "esnext",
    },
  },
});
