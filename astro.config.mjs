// @ts-check
import { defineConfig } from "astro/config";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.env.ASTRO_BASE || "/";
const prefix = base === "/" ? "" : "/" + base.replace(/^\/+|\/+$/g, "");

/** @param {string} dir @returns {Promise<string[]>} */
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map(e => {
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p) : Promise.resolve([p]);
  }));
  return nested.flat();
}

export default defineConfig({
  site: process.env.ASTRO_SITE || "https://college-ev.pages.dev", // Change the default when the domain is chosen.
  ...(process.env.ASTRO_BASE ? { base } : {}),
  output: "static",
  outDir: "./dist",
  build: {
    format: "directory",
    inlineStylesheets: "always",
  },
  vite: {
    plugins: prefix ? [{
      name: "collegeev-base-css",
      enforce: "pre",
      transform(/** @type {string} */ code, /** @type {string} */ id) {
        if (!id.split("?")[0].endsWith(".css") || !code.includes("/fonts/")) return;
        return {
          code: code.replace(/url\((["']?)\/fonts\//g, "url($1" + prefix + "/fonts/"),
          map: null,
        };
      },
    }] : [],
  },
  integrations: prefix ? [{
    name: "collegeev-base-manifest",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const root = fileURLToPath(dir);
        const manifestPath = join(root, "site.webmanifest");
        const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
        manifest.start_url = prefix + manifest.start_url;
        manifest.scope = prefix + "/";
        for (const icon of manifest.icons) icon.src = prefix + icon.src;
        await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

        for (const file of await files(root)) {
          if (!file.endsWith(".html")) continue;
          const html = await readFile(file, "utf8");
          const updated = html.replace(/url\((["']?)\/fonts\//g, "url($1" + prefix + "/fonts/");
          if (updated !== html) await writeFile(file, updated);
        }
      },
    },
  }] : [],
});
