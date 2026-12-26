"use client";

import { PlayIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Duel } from "@/lib/lab";
import { cn } from "@/lib/utils";

const RUNS = [0, 0, 1, 2, 3, 4, 6];
const BALL_MS = 450;

function pick(p: number[]): number {
  let u = Math.random() * p.reduce((a, b) => a + b, 0);
  for (let i = 0; i < p.length; i++) if ((u -= p[i]) < 0) return i;
  return p.length - 1;
}

/** One duel, drawn ball by ball from the odds: outcome indexes, 0 = out (and last). */
function play(d: Duel): { balls: number[]; how: string | null } {
  const balls: number[] = [];
  let p = d.odds[0].p;
  for (let i = 0; i < d.balls; i++) {
    p = d.odds.find((o) => o.ball === i)?.p ?? p;
    const o = pick(p);
    balls.push(o);
    if (o === 0) {
      const kinds = Object.entries(d.wicket_kinds);
      return { balls, how: kinds[pick(kinds.map(([, x]) => x))][0] };
    }
  }
  return { balls, how: null };
}

/** Plays the duel once, a ball at a time. Each press is a new one, so results differ. */
export function BowlIt({ duel }: { duel: Duel }) {
  const [game, setGame] = useState<{ balls: number[]; how: string | null } | null>(null);
  const [shown, setShown] = useState(0);
  const total = game?.balls.length ?? 0;
  useEffect(() => {
    if (shown >= total) return;
    const t = setTimeout(() => setShown((n) => n + 1), BALL_MS);
    return () => clearTimeout(t);
  }, [shown, total]);

  function bowl() {
    // No waiting between balls for people who ask for less motion.
    const g = play(duel);
    setGame(g);
    setShown(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? g.balls.length : 0);
  }
  const seen = game?.balls.slice(0, shown) ?? [];
  const runs = seen.reduce((a, o) => a + RUNS[o], 0);
  const over = game !== null && shown >= total;

  return (
    <div className="border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="font-display text-4xl leading-none font-black tnum">
          {runs}<span className="ml-2 font-mono text-xs font-normal text-muted-foreground">off {seen.length} of {duel.balls} balls</span>
        </div>
        <Button size="lg" onClick={bowl} disabled={game !== null && !over}>
          <PlayIcon />{game ? "Play it again" : "Play it out"}
        </Button>
      </div>
      <ol className="mt-4 flex flex-wrap gap-1.5" aria-label="Ball by ball">
        {Array.from({ length: duel.balls }, (_, i) => {
          const o = seen[i];
          return (
            <li key={i} className={cn(
              "grid size-8 place-items-center border font-mono text-xs font-semibold tnum",
              o === undefined ? "border-dashed text-transparent" : o === 0 ? "border-transparent bg-destructive text-white"
                : o >= 5 ? "border-transparent bg-signal text-signal-foreground" : "bg-background",
            )}>
              {o === undefined ? <span aria-hidden>·</span> : o === 0 ? "W" : o === 1 ? "•" : RUNS[o]}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 min-h-5 text-sm" aria-live="polite">
        {over && (game.how
          ? <><b>{duel.bowler.name} wins it.</b> {duel.batter.name} is out for {runs} ({game.how}).</>
          : <><b>{duel.batter.name} survives</b> with {runs} off {duel.balls} balls.</>)}
      </p>
    </div>
  );
}
