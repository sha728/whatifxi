import { SITE_URL } from "@/lib/site";

// A route handler rather than robots.ts: Next's robots helper has no field for the
// Content-Signal line (contentsignals.org), which says how the content may be used.
// Everything public may be crawled; rooms, drafts and matches carry their own noindex
// (a Disallow here would hide that tag from crawlers that find them by link).
// The one exception is ?_rsc=: the data Next fetches in the background to make the next
// click instant. It is never a page, a page doesn't need it to show, and it was 22% of
// Googlebot's requests (Search Console crawl stats, Dec 17 to 22), crawling that the
// player pages waited for.
export const dynamic = "force-static";

export function GET() {
  const body = [
    "User-Agent: *",
    "Content-Signal: search=yes, ai-input=yes, ai-train=no",
    "Allow: /",
    "Disallow: /*_rsc=",
    "",
    `Host: ${SITE_URL}`,
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
