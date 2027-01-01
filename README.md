# CollegeEV

CollegeEV is a static Astro site that compares the full cost of attending U.S. colleges with what their graduates earn. Colleges are ranked by median graduate earnings by default. Costs use out-of-state prices by default; visitors can switch to in-state costs.

## Development

Requires Node.js 22.23.4 or later (Node.js 24 is used for deployment).

```sh
npm install
npm run dev
npm run build
```

Run `npm run preview` to serve the built site locally.

## Data

Run `npm run data` to regenerate `data/colleges.json` and `data/meta.json` from the U.S. Department of Education College Scorecard bulk download. This requires the `unzip` command. Downloads are cached outside the repository in `~/.cache/collegeev` (or `COLLEGEEV_CACHE_DIR`). Use `npm run data -- --refresh` to download again, or `npm run data -- /path/to/Most-Recent-Cohorts-Institution_MMDDYYYY.zip` to use a local file. Normal site builds use the committed JSON.

If the script reports an unreviewed Scorecard release, check the new release against the College Scorecard data dictionary and update the cohort metadata and `reviewedRelease` in `scripts/build-data.ts` before regenerating the data.

## Deploy to Cloudflare Pages

CollegeEV uses Cloudflare Pages free static hosting. It serves static files only and uses no Functions or server adapter. The repository is connected to Cloudflare Pages through its Git integration: every push to `main` automatically builds and deploys the site to https://college-ev.pages.dev.

1. In the Cloudflare dashboard, go to **Workers & Pages**, create a new application, and choose **Pages** → **Connect to Git** (or **Import an existing Git repository**).
2. Connect your GitHub account and select the CollegeEV repository.
3. Use these build settings:
   - Production branch: `main`
   - Framework preset: **Astro**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Root directory: leave blank if the repository root contains this project.
4. Make sure the build uses Node.js 24. The `.node-version` file specifies `24.24.0`; you can also set the environment variable `NODE_VERSION=24.24.0` for production and preview deployments.
5. Save and deploy. Later pushes to the production branch rebuild the site.

### Before a data release

1. Run `npm run data -- --refresh` to fetch the latest College Scorecard release, or `npm run data` to rebuild from the cache.
2. Review the changes to `data/colleges.json` and `data/meta.json`.
3. If the highest-earning college or its earnings changed, run `npm run og` and include `public/og.png` in the commit.
4. Run `npm run build` and preview the site with `npm run preview`.
5. Commit and push the updated JSON. Cloudflare Pages builds from these committed files and does not download Scorecard data during the build.

If the college with the highest median earnings changes, or its figures change, run `npm run og` to regenerate the social preview image at `public/og.png` (`1200×630`) from `data/colleges.json`, then commit the image. The generator requires Playwright or playwright-core and Chrome or Chromium; install the renderer temporarily with `npm install --no-save --no-package-lock playwright-core`. You can also set `PLAYWRIGHT_MODULE` to an existing Playwright module and `CHROME_PATH` to the browser executable. Normal site builds use the committed image. When a domain is chosen or the Pages project uses a different subdomain, change the `site` value in `astro.config.mjs`; canonical URLs, the sitemap, robots.txt, and social metadata are generated from it.
