import { withBase } from "../lib/base.ts";
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  // Allow crawling so search engines can read the noindex directive on hidden pages.
  const body = "User-agent: *\nAllow: /\n\nSitemap: " + new URL(withBase("/sitemap.xml"), site).href + "\n";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
