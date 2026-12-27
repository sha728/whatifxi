"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type TransitionStartFunction } from "react";
import { cookieGender } from "@/components/search-palette";
import { FORMATS, genderOf, type Format, type Gender } from "@/lib/api";
import { cn } from "@/lib/utils";

const YEAR = 60 * 60 * 24 * 365;
const setCookie = (g: Gender) => {
  document.cookie = `gully_g=${g === "female" ? "w" : "m"}; path=/; max-age=${YEAR}; samesite=lax`;
};
// Pages whose lists follow the switch: flipping it reloads them on the other side.
const FOLLOWS = ["/players", "/venues", "/compare", "/lab", "/lab/teams"];
// A single player's, ground's or pair's page: flipping it goes to that side's list.
const SUBJECT = ["/players/", "/venues/", "/compare/", "/lab/teams/"];
// Men's only for now: the switch shows Men and Women can't be picked.
const MEN_ONLY = ["/xi", "/auction"];
const SIDE_EVENT = "gully:side";

/** Put on a page about one player or ground: the switch shows that page's side. */
export function PageSide({ gender }: { gender: Gender }) {
  useEffect(() => {
    setCookie(gender);
    window.dispatchEvent(new CustomEvent<Gender>(SIDE_EVENT, { detail: gender }));
  }, [gender]);
  return null;
}

/** Men / Women: flips the stats pages. A ?g= or ?format= in a link wins and is remembered.
 * startNav (useSteadyTransition) comes from the header, which outlives the phone menu. */
export function GenderSwitch({ className, startNav, onPick }: {
  className?: string; startNav: TransitionStartFunction; onPick?: () => void;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  // A link's ?g= wins; failing that, a page opened on a format (?format=IPL) is that format's side.
  const g = params.get("g");
  const format = params.get("format");
  const fromLink: Gender | null = g === "w" ? "female" : g === "m" ? "male"
    : format && (FORMATS as readonly string[]).includes(format) ? genderOf(format as Format) : null;
  const [gender, setGender] = useState<Gender>("male");
  // The server sends the switch before its code has loaded; a click then would be lost,
  // so it can't be clicked until it works.
  const [ready, setReady] = useState(false);

  const menOnly = MEN_ONLY.some((m) => path === m || path.startsWith(m + "/"));

  useEffect(() => {
    if (fromLink) setCookie(fromLink);
    setGender(fromLink ?? cookieGender());
    setReady(true);
  }, [fromLink, path]);

  useEffect(() => {
    const onSide = (e: Event) => setGender((e as CustomEvent<Gender>).detail);
    window.addEventListener(SIDE_EVENT, onSide);
    return () => window.removeEventListener(SIDE_EVENT, onSide);
  }, []);

  function pick(g: Gender) {
    if (g === gender) return;
    setCookie(g);
    setGender(g);
    onPick?.();
    const q = `?g=${g === "female" ? "w" : "m"}`;
    // Formats differ between the two, so the old format and players don't carry over.
    if (FOLLOWS.includes(path)) startNav(() => router.push(path + q));
    else if (SUBJECT.some((s) => path.startsWith(s))) startNav(() => router.push(`/${path.split("/")[1]}${q}`));
    // The home page: stay put, but redraw its scoreboard for the new side.
    else if (path === "/") startNav(() => router.refresh());
    // Anywhere else: stay put; search now looks on the new side.
  }

  return (
    <div role="radiogroup" aria-label="Men's or women's cricket"
      className={cn("flex items-center border font-mono text-[11px] tracking-wide uppercase", className)}>
      {(["male", "female"] as const).map((g) => {
        const shown = menOnly ? "male" : gender;
        const off = menOnly && g === "female";
        return (
        <button key={g} type="button" role="radio" aria-checked={shown === g} disabled={off || !ready} onClick={() => pick(g)}
          title={off ? "XI Builder and the auction are men's cricket for now" : undefined}
          className={cn("tap px-2 py-1 transition-colors",
            shown === g ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
            (off || !ready) && "cursor-not-allowed opacity-40 hover:text-muted-foreground")}>
          {g === "male" ? "Men" : "Women"}
        </button>
        );
      })}
    </div>
  );
}
