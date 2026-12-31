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

## Deployment

Cloudflare Pages settings:

- Framework preset: Astro
- Build command: `npm run build`
- Build output directory: `dist`
- Environment variable: `NODE_VERSION=24.24.0`

The site is entirely static and needs no adapter or server functions.
