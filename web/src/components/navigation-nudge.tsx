"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { addressOf, nav, NAV_EVENT } from "@/lib/nav-start";
import { useNudge } from "@/lib/use-steady-transition";

// The longest a page may take (maxDuration in layout.tsx).
const LONGEST = 60_000;

/** Keeps in-site navigations from getting stuck (why: lib/use-steady-transition.ts).
 * From the start of each one until the address changes, it nudges React. Back and forward
 * change the address first and the page after, so those are nudged for as long as a page may
 * take: with nothing waiting, a nudge does next to nothing. */
export function NavigationNudge() {
  const here = addressOf(usePathname(), useSearchParams().toString());
  // The page a navigation is leaving; it is under way for as long as we're still there.
  const [leaving, setLeaving] = useState<string | null>(null);
  const [back, setBack] = useState(0);   // counts them, so each gets its full time
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setBack(0), LONGEST);
    return () => clearTimeout(t);
  }, [back]);
  useEffect(() => {
    const onStart = () => {
      const { to, back } = nav;
      if (!to) return;   // already seen
      nav.to = null;
      setLeaving(to !== here ? here : null);
      setBack((n) => (back ? n + 1 : 0));
    };
    onStart();
    window.addEventListener(NAV_EVENT, onStart);
    return () => window.removeEventListener(NAV_EVENT, onStart);
  }, [here]);
  useNudge(leaving === here || back > 0);
  return null;
}
