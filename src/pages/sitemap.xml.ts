import { withBase } from "../lib/base.ts";
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const urls = ["/", "/compare/", "/methodology/", "/faq/"].map(path => new URL(withBase(path), site).href);
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(url => "  <url><loc>" + url + "</loc></url>\n").join("") +
    "</urlset>\n";
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
