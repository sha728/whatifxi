"use client";

import { PlayIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTeams } from "@/components/lab/teams-state";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FORMAT_LABEL } from "@/lib/api";
import { LAB_FORMATS, type LabFormat } from "@/lib/lab";
import { chosenKey, isFull, isOwn, readSide, sideKey, sideName, startSides, CLASSICS, newSeed, type GroundChoice, type TeamChoice } from "@/lib/lab-teams";
import { cn } from "@/lib/utils";

/** Two sides and a format, all in the address. A series is played once it has a seed. */
export function PickSides({ teams, grounds }: { teams: TeamChoice[]; grounds: GroundChoice[] }) {
  const { now, waiting, playing, go } = useTeams();
  const [more, setMore] = useState(!!now.at || !!now.first);
  const ready = isFull(now.a) && isFull(now.b);
  function pickFormat(format: LabFormat) {
    const [a, b] = startSides(format);
    // Players chosen one by one stay; a team starts again from this format's own.
    go({ format, a: now.a.startsWith("ids:") ? now.a : a, b: now.b.startsWith("ids:") ? now.b : b, at: undefined, seed: undefined });
  }
  return (
    <div className="border bg-card" aria-busy={waiting}>
      <div className="border-b p-4 sm:p-5">
        <ToggleGroup type="single" variant="outline" spacing={0} value={now.format} aria-label="Format"
          className="w-full sm:max-w-md" onValueChange={(v) => v && v !== now.format && pickFormat(v as LabFormat)}>
          {LAB_FORMATS.map((f) => (
            <ToggleGroupItem key={f} value={f} className="h-10 min-w-0 flex-1 text-xs data-[state=on]:bg-signal data-[state=on]:font-semibold data-[state=on]:text-signal-foreground">
              {FORMAT_LABEL[f]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-[1fr_auto_1fr] md:items-end">
        <SideSlot label="First side" tone="a" value={now.a} ownName={sideName(now, "a")} teams={teams} onPick={(a) => go({ a, an: undefined, seed: undefined })} />
        <span className="justify-self-center font-display text-3xl leading-none font-black text-muted-foreground uppercase md:pb-2.5">v</span>
        <SideSlot label="Second side" tone="b" value={now.b} ownName={sideName(now, "b")} teams={teams} onPick={(b) => go({ b, bn: undefined, seed: undefined })} />
      </div>
      <div className="border-t p-4 sm:p-5">
        {more && (
          <div className="mb-5 grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="min-w-0">
              <div className="label mb-1.5">Ground</div>
              <Select value={now.at ?? "any"} onValueChange={(v) => go({ at: v === "any" ? undefined : v, seed: undefined })}>
                <SelectTrigger aria-label="Ground" className="w-full bg-background text-sm data-[size=default]:h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="any" className="py-2.5 text-sm">An average ground</SelectItem>
                  {grounds.map((g) => (
                    <SelectItem key={g.id} value={g.id} className="py-2.5 text-sm">
                      {g.name}{g.city && !g.name.includes(g.city) ? `, ${g.city}` : ""}
                      {g.scoring && <span className="text-muted-foreground"> · {g.scoring}-scoring</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0">
              <div className="label mb-1.5">Bats first</div>
              <ToggleGroup type="single" variant="outline" spacing={0} value={now.first ?? "toss"} aria-label="Bats first" className="w-full"
                onValueChange={(v) => v && go({ first: v === "toss" ? undefined : (v as "a" | "b"), seed: undefined })}>
                {([["toss", "Toss decides"], ["a", sideName(now, "a")], ["b", sideName(now, "b")]] as const).map(([v, label]) => (
                  <ToggleGroupItem key={v} value={v} className="h-10 min-w-0 flex-1 text-xs data-[state=on]:bg-signal data-[state=on]:font-semibold data-[state=on]:text-signal-foreground">
                    <span className="truncate">{label}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>
        )}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <Button size="lg" className="h-12 w-full font-mono text-sm uppercase sm:w-auto sm:px-8" disabled={playing || !ready || now.a === now.b}
          onClick={() => go({ seed: newSeed() })}>
          <PlayIcon weight="fill" />{playing ? "One moment…" : !ready ? "Pick eleven each to play" : now.a === now.b ? "Pick two different sides" : now.seed ? "Play again" : "Play best of five"}
        </Button>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)}
          className="tap self-start font-mono text-xs uppercase underline underline-offset-4 hover:text-signal sm:self-auto">
          {more ? "Fewer choices" : "More choices"}
        </button>
        </div>
      </div>
      {!now.seed && (
        <div className="border-t p-4 sm:p-5">
          <div className="label mb-2">Or play a classic</div>
          {/* One line to swipe along on a phone. */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
            {CLASSICS.map((c) => (
              <button key={`${c.format}${c.a}${c.b}`} type="button" disabled={playing}
                onClick={() => go({ ...c, an: undefined, bn: undefined, at: undefined, first: undefined, seed: newSeed() })}
                className="tap h-11 shrink-0 border bg-background px-3 text-sm whitespace-nowrap hover:border-signal hover:text-signal">
                {sideName(c, "a")} <span className="text-muted-foreground">v</span> {sideName(c, "b")}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SideSlot({ label, tone, value, ownName, teams, onPick }: {
  label: string; tone: "a" | "b"; value: string; ownName: string; teams: TeamChoice[]; onPick: (key: string) => void;
}) {
  const { team, when } = readSide(value);
  const own = isOwn(value);
  const choice = teams.find((t) => t.team === team);
  function pickTeam(name: string) {
    if (name === "ids") return onPick(chosenKey([]));
    const t = teams.find((x) => x.team === name);
    if (!t) return;
    // Keep the year when the new team has it too.
    onPick(sideKey(name, when !== "best" && t.years.includes(Number(when)) ? when : t.best ? "best" : t.years[0]));
  }
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <div className="label mb-1.5 flex items-center gap-2">
        <span className={cn("size-2", tone === "a" ? "bg-chart-1" : "bg-chart-2")} />{label}
      </div>
      <div className="flex gap-2">
        <Select value={team} onValueChange={pickTeam}>
          <SelectTrigger aria-label={`${label}: team`} className="min-w-0 flex-1 bg-background font-display text-lg font-bold uppercase data-[size=default]:h-12 sm:text-xl">
            <SelectValue placeholder="Pick a team" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ids" className="py-2.5 text-sm font-semibold">{team === "ids" ? ownName : "Build your own XI"}</SelectItem>
            {team === "xi" && <SelectItem value="xi" className="py-2.5 text-sm">{ownName}</SelectItem>}
            {teams.map((t) => <SelectItem key={t.team} value={t.team} className="py-2.5 text-sm">{t.team}</SelectItem>)}
          </SelectContent>
        </Select>
        {!own && (
          <Select value={when} onValueChange={(w) => onPick(sideKey(team, w))}>
            <SelectTrigger aria-label={`${label}: year`} className="w-[6.75rem] shrink-0 bg-background font-mono text-xs data-[size=default]:h-12">
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {choice?.best && <SelectItem value="best" className="py-2.5 text-sm">All-time</SelectItem>}
              {choice?.years.map((y) => <SelectItem key={y} value={String(y)} className="py-2.5 text-sm">{y}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
    </div>
  );
}
