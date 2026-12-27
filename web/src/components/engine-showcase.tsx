import { ArrowRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A real close finish from GET /xi/showcase: the chase's last over. */
export interface Showcase {
  slug: string; match_no: number; env: string;
  batting_first: string; chasing: string; first_innings: string; target: number | null;
  winner: string; margin: string; chase_before: number;
  balls: { ball: string; text: string; kind: "runs" | "wicket" | "wide" | "noball"; runs: number; score: string | null; chase_wins: number }[];
}

function chip(b: Showcase["balls"][number]) {
  if (b.kind === "wicket") return { label: "W", cls: "bg-signal text-signal-foreground" };
  if (b.kind === "wide") return { label: "wd", cls: "border text-muted-foreground" };
  if (b.kind === "noball") return { label: "nb", cls: "border text-muted-foreground" };
  if (b.runs >= 4) return { label: String(b.runs), cls: "bg-foreground text-background" };
  return { label: b.runs ? String(b.runs) : "·", cls: "border" };
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** The match engine, shown by one real over rather than a picture of the game. */
export function EngineShowcase({ n, show }: { n: number; show: Showcase | null }) {
  return (
    <section className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_1.15fr] lg:items-start">
      <div>
        <div className="label mb-2"><span className="text-signal">{String(n).padStart(2, "0")}</span> · The match engine</div>
        <h2 className="font-display text-5xl leading-[0.9] font-black uppercase sm:text-6xl">
          Every ball,<br />played from <span className="text-signal">real ones.</span>
        </h2>
        <p className="mt-4 max-w-md text-sm text-muted-foreground">
          Our games play every delivery, from the players&apos; real records.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
          <Button asChild size="lg" className="h-11 font-mono uppercase"><Link href="/lab/teams">Pit any two teams<ArrowRightIcon /></Link></Button>
          <Link href="/methodology#engine" className="font-mono text-xs uppercase underline underline-offset-4 hover:text-signal">How it works</Link>
        </div>
      </div>

      {show && (
        <figure className="border bg-card">
          <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b px-5 py-4">
            <span className="label">Last over · {show.env} · played by the engine</span>
            <span className="font-mono text-xs text-muted-foreground">
              {show.chasing} need {show.target ?? "–"} · {show.batting_first} {show.first_innings}
            </span>
          </figcaption>
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 border-b px-4 sm:gap-x-4 sm:px-5 py-3 font-mono text-[11px] text-muted-foreground uppercase">
            <span>Ball</span><span>What happened</span><span className="w-12 text-right sm:w-24">{show.chasing} win</span>
          </div>
          <ol>
            <li className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 border-b px-4 sm:gap-x-4 sm:px-5 py-2.5 text-muted-foreground">
              <span className="w-8 font-mono text-xs">{show.balls[0]?.ball.split(".")[0]}.0</span>
              <span className="text-xs">Before the over</span>
              <WinCell p={show.chase_before} />
            </li>
            {show.balls.map((b) => {
              const c = chip(b);
              return (
                <li key={b.ball + b.text} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 border-b px-4 sm:gap-x-4 sm:px-5 py-2.5 last:border-b-0">
                  <span className="flex w-8 items-center font-mono text-xs tnum">
                    <span className={cn("grid size-6 shrink-0 place-items-center font-mono text-[11px] font-bold", c.cls)}>{c.label}</span>
                  </span>
                  <span className="min-w-0 text-sm">
                    <span className="mr-2 font-mono text-[11px] text-muted-foreground">{b.ball}</span>
                    {b.text.replace(/^\d+\.\d+\s+/, "")}
                    {b.score && <span className="ml-2 font-mono text-[11px] text-muted-foreground tnum">{b.score}</span>}
                  </span>
                  <WinCell p={b.chase_wins} />
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4">
            <span className="font-display text-2xl font-bold uppercase">{show.winner} {show.margin}</span>
            <Link href={`/xi/c/${show.slug}/match/${show.match_no}`}
              className="inline-flex items-center gap-1.5 font-mono text-xs uppercase hover:text-signal">
              Watch the whole match <ArrowRightIcon className="size-3.5" />
            </Link>
          </div>
        </figure>
      )}
    </section>
  );
}

/** The chasing side's chance after this ball, as a figure and a short bar. */
function WinCell({ p }: { p: number }) {
  return (
    <span className="flex w-12 items-center justify-end gap-2 sm:w-24">
      <span className="hidden h-1.5 w-12 bg-foreground/10 sm:block">
        <span className="block h-full bg-signal" style={{ width: pct(p) }} />
      </span>
      <span className="w-9 text-right font-mono text-xs tnum">{pct(p)}</span>
    </span>
  );
}
