import path from "node:path";
import type { NextConfig } from "next";

// Hosts that serve a copy of the site and should stay out of search (regexes, matched
// against the whole host name).
const MIRROR_HOSTS = [".*\\.vercel\\.app", ".*\\.hostingersite\\.com"];

const nextConfig: NextConfig = {
  // A production build can live next to the dev server's .next (NEXT_DIST_DIR=.next-prod).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Next streams a page's title, canonical and noindex tags into <body> for most visitors,
  // Googlebot included, but search engines only trust them in <head>. This makes every
  // request wait for them, so they always land in <head>.
  htmlLimitedBots: /.*/,
  // Corrects a fault in Next 15's own copy of React that made about 1% of page loads throw
  // error 418 and redraw. Production builds only; see react-replay-fix.cjs.
  webpack(config, { dev, isServer }) {
    if (!dev && !isServer) {
      config.module.rules.push({
        test: /[\\/]next[\\/]dist[\\/]compiled[\\/]react-dom[\\/]cjs[\\/]react-dom-client\.production\.js$/,
        use: path.join(process.cwd(), "react-replay-fix.cjs"),
      });
    }
    return config;
  },
  // The home page points agents at its plain-text descriptions, and varies by Accept
  // because middleware.ts serves it as Markdown on request.
  async headers() {
    return [
      {
        source: "/",
        headers: [
          { key: "Link", value: '</llms.txt>; rel="describedby"; type="text/plain", </index.md>; rel="alternate"; type="text/markdown"' },
          { key: "Vary", value: "Accept" },
        ],
      },
      // The same site also answers on Vercel (gully11-dev.vercel.app and preview builds)
      // and on Hostinger's temporary address. Keep those copies out of search results so
      // they never compete with whatifxi.com: only whatifxi.com gets indexed.
      ...MIRROR_HOSTS.map((value) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value }],
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      })),
    ];
  },
  // One address per page: www.whatifxi.com and the Vercel copy send visitors and crawlers
  // to whatifxi.com. (Crawlers were walking the copy too, for nothing.) Vercel's
  // preview builds have other addresses, so they still open for trying out a change.
  async redirects() {
    return ["www\\.whatifxi\\.com", "gully11-dev\\.vercel\\.app"].map((value) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value }],
      destination: "https://whatifxi.com/:path*",
      permanent: true,
    }));
  },
};

export default nextConfig;
