import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { Suspense } from "react";
import { InstallApp } from "@/components/install-app";
import { NavigationNudge } from "@/components/navigation-nudge";
import { SearchPaletteProvider } from "@/components/search-palette";
import { SiteHeader, Wordmark } from "@/components/site-header";
import { SoundEffects } from "@/components/sound-effects";
import { StadiumBackdrop } from "@/components/stadium";
import { themeScript } from "@/components/theme-toggle";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WebMcpTools } from "@/components/webmcp-tools";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import "./globals.css";

// Fonts ship with the app (Fontsource packages, SIL Open Font License) instead of
// being fetched from Google Fonts at build time, which made builds fail now and then.
const display = localFont({
  src: "../../node_modules/@fontsource-variable/big-shoulders/files/big-shoulders-latin-wght-normal.woff2",
  weight: "100 900", variable: "--font-shoulders", adjustFontFallback: false,
});
const sans = localFont({
  src: "../../node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2",
  weight: "400 700", variable: "--font-instrument",
});
const mono = localFont({
  src: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800", variable: "--font-jetbrains",
});

// Footer columns: the stats side and the games side of the site, and the site itself.
const FOOTER = [
  { title: "Stats", links: [["/players", "Players"], ["/compare", "Head to head"], ["/venues", "Grounds"], ["/methodology", "How the numbers work"]] },
  { title: "Games", links: [["/lab", "What If Lab"], ["/xi", "XI Builder"], ["/xi/leaderboard", "Today's XI"], ["/auction", "Auction"], ["/auction?mode=squads", "Season"]] },
  { title: "Site", links: [["/about", "About"], ["/contact", "Contact"], ["/terms", "Terms and privacy"]] },
] as const;

// Hosted on free plans, the API sleeps when idle and takes about a minute to wake:
// let server-rendered pages wait for it (60 s is Vercel Hobby's ceiling).
export const maxDuration = 60;

export const metadata: Metadata = {
  // Makes link-preview pictures and canonical addresses absolute: see lib/site.ts.
  metadataBase: new URL(SITE_URL),
  title: { default: "What If XI — cricket stats, ball by ball, and games", template: "%s — What If XI" },
  description:
    "Ball-by-ball cricket stats since 2001 for Tests, ODIs, T20Is, the IPL and women's cricket: player pages, " +
    "head-to-heads and ground records. Then draft an XI across eras, run an IPL auction or play a season.",
  applicationName: SITE_NAME,
  keywords: ["cricket stats", "IPL stats", "player records", "head to head", "ball by ball", "IPL auction game", "cricket XI builder", "WPL stats"],
  // Added to an iPhone's home screen: open full screen under the name "What If XI".
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "black" },
  // The picture link previews show (WhatsApp, X, Slack…): rendered in Blender, art/.
  // Player and ground pages draw their own (opengraph-image.tsx beside them).
  openGraph: {
    type: "website", siteName: SITE_NAME, locale: "en_GB",
    images: [{ url: "/art/share.jpg", width: 1200, height: 630, alt: "What If XI: stumps and a ball under floodlights" }],
  },
  twitter: { card: "summary_large_image" },
};

// The phone's status bar and the installed app's title bar follow the theme.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f3eb" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0d0a" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={cn(display.variable, sans.variable, mono.variable)}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh">
        <StadiumBackdrop />
        <SoundEffects />
        <WebMcpTools />
        <Suspense><NavigationNudge /></Suspense>
        <TooltipProvider delayDuration={150}>
          <SearchPaletteProvider>
            <SiteHeader />
            <main className="mx-auto max-w-7xl px-4 pt-8 pb-16 sm:px-6">{children}</main>
            <footer className="border-t bg-background">
              <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-8 px-4 py-10 sm:px-6 md:grid-cols-[1.2fr_1fr_1fr_1fr_2.4fr]">
                <div className="col-span-2 space-y-3 md:col-span-1">
                  <Wordmark />
                  <p className="text-sm text-muted-foreground">Cricket stats, ball by ball, and games.</p>
                  <InstallApp />
                </div>
                {FOOTER.map((col) => (
                  <nav key={col.title} aria-label={col.title}>
                    <div className="label mb-3">{col.title}</div>
                    <ul className="space-y-2 text-sm">
                      {col.links.map(([href, text]) => (
                        <li key={href}><Link href={href} className="hover:text-signal">{text}</Link></li>
                      ))}
                    </ul>
                  </nav>
                ))}
                <div className="col-span-2 md:col-span-1">
                  <div className="label mb-3">The data</div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Ball-by-ball data from <a className="text-foreground underline underline-offset-2 hover:text-signal" href="https://cricsheet.org/">Cricsheet</a>{" "}
                    (<a className="underline underline-offset-2 hover:text-signal" href="https://cricsheet.org/licensing/">ODC-BY</a>):
                    men&apos;s Tests from Dec 2001, ODIs from 2002, T20Is from 2005 and every IPL match; women&apos;s ODIs from 2007,
                    T20Is from 2009 and every WPL match. A few older internationals are missing, so some career totals sit below
                    the official ones. Names from Wikidata (CC0); player details from Wikipedia (CC BY-SA 4.0).
                  </p>
                </div>
              </div>
            </footer>
          </SearchPaletteProvider>
        </TooltipProvider>
        {/* Vercel Web Analytics: page views only, no cookies; does nothing in development. */}
        <Analytics />
      </body>
    </html>
  );
}
