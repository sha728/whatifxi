"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Jump links to the profile's groups, pinned under the site header; the group
 * on screen is marked as you scroll. */
export function SectionNav({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = items.find((i) => seen.get(i.id));
      if (first) setActive(first.id);
    }, { rootMargin: "-120px 0px -55% 0px" });
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);
  // A link to a closed part opens it, here or arriving from elsewhere.
  const open = (id: string) => {
    const el = document.getElementById(id);
    if (el instanceof HTMLDetailsElement) el.open = true;
  };
  useEffect(() => { if (location.hash) open(location.hash.slice(1)); }, []);
  if (items.length < 3) return null;
  return (
    <nav aria-label="On this page"
      className="sticky top-14 z-30 -mx-4 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:-mx-6 sm:px-6">
      <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {items.map((i) => (
          <li key={i.id} className="shrink-0">
            <a href={`#${i.id}`} onClick={() => open(i.id)} aria-current={active === i.id ? "location" : undefined}
              className={cn("relative block px-3 py-2.5 font-mono text-[11px] tracking-wider uppercase transition-colors",
                active === i.id ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {i.label}
              {active === i.id && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-signal" />}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
