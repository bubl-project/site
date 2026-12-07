import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
// Both come with Astro (its own dependencies), as Vite and its esbuild do.
import { parse } from "acorn";
import { build } from "esbuild";

import config from "../astro.config.mjs";

// bubl-link's oldest engines (its vite.config.ts, OLDEST_ENGINES): a browser
// that pays on a carwash's page comes back to /pagopar/<hash> on this site.
const BUBL_LINK_ENGINES = ["chrome63", "edge79", "firefox78", "safari14"];

const PAGES = fileURLToPath(new URL("../src/pages/", import.meta.url));

test("the site's scripts build for bubl-link's oldest browsers; the CSS as before", () => {
  assert.deepEqual(config.vite.build.target, BUBL_LINK_ENGINES);
  assert.equal(config.vite.build.cssTarget, "esnext");
});

test("404.html's module, built for them, is ES2018: no ?., ?? or catch {}", async () => {
  // 404.astro's bundled <script> (not the inline one), as Astro hands it to Vite.
  const page = await readFile(`${PAGES}404.astro`, "utf8");
  const source = /<script>\n([\s\S]*?)<\/script>/.exec(page)?.[1];
  assert.ok(source, "404.astro's module script");

  const { outputFiles } = await build({
    stdin: { contents: source, loader: "ts", resolveDir: PAGES },
    bundle: true,
    write: false,
    format: "esm",
    target: config.vite.build.target,
    logLevel: "silent",
  });
  const code = outputFiles[0].text;
  assert.match(code, /\/public\/payment-returns\//); // the return is in it

  // Chrome 63 parses ES2018: ES2019's catch {} and ES2020's ?. and ?? stop the whole module.
  assert.doesNotThrow(() => parse(code, { ecmaVersion: 2018, sourceType: "module" }));
});
