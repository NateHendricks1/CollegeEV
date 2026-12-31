// @ts-check
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://collegeev.pages.dev", // Change this when the domain is chosen.
  output: "static",
  outDir: "./dist",
  build: {
    format: "directory",
    inlineStylesheets: "always",
  },
});
