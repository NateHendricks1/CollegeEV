# CollegeEV

CollegeEV is a static Astro site that compares the full cost of attending U.S. colleges with what their graduates earn.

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

## Deployment

Cloudflare Pages settings:

- Framework preset: Astro
- Build command: `npm run build`
- Build output directory: `dist`
- Environment variable: `NODE_VERSION=24.24.0`

The site is entirely static and needs no adapter or server functions.
