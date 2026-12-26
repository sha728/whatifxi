"use client";

import { ListIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { GenderSwitch } from "@/components/gender-switch";
import { SearchTrigger } from "@/components/search-palette";
import { SoundToggle } from "@/components/sound-effects";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useSteadyTransition } from "@/lib/use-steady-transition";
import { cn } from "@/lib/utils";

// `short`: what fits in the bar until the window is wide; the phone menu has the full name.
const NAV: { href: string; label: string; short?: string }[] = [
  { href: "/players", label: "Players" },
  { href: "/compare", label: "Head to head" },
  { href: "/lab", label: "What If Lab", short: "Lab" },
  { href: "/xi", label: "XI Builder" },
  { href: "/auction", label: "Auction" },
  { href: "/venues", label: "Grounds" },
];

export function Wordmark() {
  return (
    <Link href="/" className="group flex items-center gap-2" aria-label="What If XI home">
      {/* a ball with its seam */}
      <span className="relative grid size-5 place-items-center rounded-full bg-signal">
        <span className="absolute inset-y-0.5 w-px border-l border-dashed border-signal-foreground/70" />
      </span>
      <span className="font-display text-2xl leading-none font-extrabold tracking-tight whitespace-nowrap uppercase">
        Whatif <span className="text-signal">XI</span>
      </span>
    </Link>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const startNav = useSteadyTransition();
  const active = (href: string) => path === href || path.startsWith(href + "/");
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 sm:px-6 md:gap-4 md:px-4 lg:gap-6 lg:px-6">
        <Wordmark />
        <nav className="hidden shrink-0 items-center md:flex lg:gap-1">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "relative px-1 py-1.5 font-mono lg:px-2.5 text-xs tracking-wide whitespace-nowrap uppercase transition-colors",
                active(n.href) ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {n.short ? <><span className="2xl:hidden">{n.short}</span><span className="hidden 2xl:inline">{n.label}</span></> : n.label}
              {active(n.href) && <span className="absolute inset-x-1 -bottom-[13px] h-0.5 bg-signal lg:inset-x-2.5" />}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <Suspense><GenderSwitch startNav={startNav} className="mr-1 hidden sm:flex" /></Suspense>
          <SearchTrigger collapse className="hidden w-52 sm:flex lg:w-44 xl:w-64" />
          <SoundToggle />
          <ThemeToggle />
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label="Menu"><ListIcon /></Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-72">
              <SheetHeader><SheetTitle className="sr-only">Menu</SheetTitle><Wordmark /></SheetHeader>
              <div className="grid gap-1 px-4">
                <SearchTrigger className="mb-3" />
                <Suspense><GenderSwitch startNav={startNav} className="mb-3 w-fit" onPick={() => setOpen(false)} /></Suspense>
                {NAV.map((n) => (
                  <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
                    className={cn("border-l-2 px-3 py-2 font-mono text-sm uppercase",
                      active(n.href) ? "border-signal text-foreground" : "border-transparent text-muted-foreground")}>
                    {n.label}
                  </Link>
                ))}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
