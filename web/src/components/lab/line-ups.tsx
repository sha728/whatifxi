"use client";

import { ArrowsClockwiseIcon, DotsSixVerticalIcon, PencilSimpleIcon, PlusIcon, SortAscendingIcon, XIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { Section } from "@/components/blocks";
import { move, useReorder } from "@/components/lab/reorder";
import { useTeams } from "@/components/lab/teams-state";
import { playerMeta, useLookup } from "@/components/search-palette";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { displayName, genderOf, ROLE_LABEL } from "@/lib/api";
import { chosenKey, isOwn, NAME_LENGTH, sideName, type LabPlayer as Player, type LabSide } from "@/lib/lab-teams";
import { cn } from "@/lib/utils";

/** Both elevens, every player open to change. Any change makes the side the visitor's own. */
export function LineUps({ sides }: { sides: [LabSide, LabSide] }) {
  const { now, waiting, go } = useTeams();
  const [, start] = useTransition();
  // Changes show at once; the API answers after.
  const [xis, setXis] = useOptimistic<[Player[], Player[]]>([sides[0].xi, sides[1].xi]);

  function change(i: 0 | 1, xi: Player[]) {
    const key = chosenKey(xi);
    start(() => {
      setXis(i ? [xis[0], xi] : [xi, xis[1]]);
      go(i ? { b: key, seed: undefined } : { a: key, seed: undefined });
    });
  }
  return (
    <Section title="The teams" aside="batting order">
      <div className="grid grid-cols-1 gap-px border bg-border md:grid-cols-2" aria-busy={waiting}>
        {([0, 1] as const).map((i) => (
          <Eleven key={i} side={sides[i]} xi={xis[i]} tone={i ? "b" : "a"} onChange={(xi) => change(i, xi)}
            name={i ? now.bn : now.an} place={sideName({ ...now, an: undefined, bn: undefined }, i ? "b" : "a")}
            onName={isOwn(i ? now.b : now.a) ? (n) => go(i ? { bn: n } : { an: n }) : undefined} />
        ))}
      </div>
    </Section>
  );
}

function Eleven({ side, xi, tone, name, place, onName, onChange }: {
  side: LabSide; xi: Player[]; tone: "a" | "b"; onChange: (xi: Player[]) => void;
  /** A side of the visitor's own can be named; ``place`` is what it's called until then. */
  name?: string; place: string; onName?: (name?: string) => void;
}) {
  const taken = new Set(xi.map((p) => p.id));
  const full = xi.length >= 11;
  // Someone joining a side from one year comes as they were that year, if they played then.
  const years = new Set(xi.flatMap((p) => p.year ?? []));
  const year = years.size === 1 ? [...years][0] : undefined;
  const order = useReorder(xi, onChange);
  const sorted = [...xi].sort((p, q) => (p.usual ?? 11) - (q.usual ?? 11));
  const inUsualOrder = xi.some((p) => p.usual === undefined) || sorted.every((p, i) => p.id === xi[i].id);
  const bowlers = xi.filter((p) => p.role === "BOWL" || p.role === "AR").length;
  return (
    <div role="group" aria-label={side.name} className="min-w-0 bg-card p-4 sm:p-5">
      <h3 className="flex min-h-10 items-center gap-2 font-display text-2xl font-bold uppercase">
        <span className={cn("size-2.5 shrink-0", tone === "a" ? "bg-chart-1" : "bg-chart-2")} />
        {onName ? <SideName key={name ?? ""} name={name} place={place} onName={onName} /> : <span className="min-w-0 truncate">{side.name}</span>}
        {!full && <span className="ml-auto font-mono text-xs font-normal text-muted-foreground tnum">{xi.length} of 11</span>}
      </h3>
      {/* Above the list, so it (and its search) stays put as the list grows. */}
      {!full && (
        <FindPlayer taken={taken} stay={xi.length < 10} onPick={(x) => onChange([...xi, { ...x, year }])}>
          <Button variant="outline" className="mt-3 h-11 w-full justify-start font-mono text-xs uppercase"><PlusIcon />Add a player</Button>
        </FindPlayer>
      )}
      <ol ref={order.list} className="mt-3 text-sm">
        {xi.map((p, n) => (
          <li key={p.id} style={order.style(n)} className={cn("flex h-12 items-center gap-2 border-b bg-card", order.from === n && "relative z-10 border-t shadow-md")}>
            <span {...order.handle(n)} aria-hidden="true" title="Drag to reorder"
              className="-ml-2 flex h-full w-8 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground select-none hover:text-foreground active:cursor-grabbing">
              <DotsSixVerticalIcon className="size-5" />
            </span>
            <Select value={String(n + 1)} onValueChange={(v) => onChange(move(xi, n, Number(v) - 1))}>
              <SelectTrigger aria-label={`${p.name} bats at`} className="w-10 shrink-0 justify-center bg-background px-0 font-mono text-xs tnum data-[size=default]:h-9 [&>svg]:hidden">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {xi.map((_, k) => <SelectItem key={k} value={String(k + 1)} className="py-2 font-mono">{k + 1}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="min-w-0 flex-1 truncate">
              {p.id.startsWith("L-") ? p.name : <Link href={`/players/${p.id}`} className="hover:text-signal">{p.name}</Link>}
              <span className="ml-2 text-xs text-muted-foreground">{/* A side from one year says so in its name. */ onName && p.year ? `${p.year} · ` : ""}{p.id === side.keeper ? "Keeper" : p.role === "WK" ? "Batter" : ROLE_LABEL[p.role as keyof typeof ROLE_LABEL]}</span>
            </span>
            <FindPlayer taken={taken} onPick={(x) => onChange(xi.map((q) => (q.id === p.id ? { ...x, year } : q)))}>
              <Button variant="ghost" size="icon" className="size-10" aria-label={`Swap ${p.name}`}><ArrowsClockwiseIcon /></Button>
            </FindPlayer>
            {!full && (
              <Button variant="ghost" size="icon" className="-ml-3 size-10" aria-label={`Remove ${p.name}`}
                onClick={() => onChange(xi.filter((q) => q.id !== p.id))}><XIcon /></Button>
            )}
          </li>
        ))}
      </ol>
      {xi.length > 1 && !inUsualOrder && (
        <Button variant="ghost" size="sm" className="mt-3 -ml-2 h-9 font-mono text-xs uppercase" onClick={() => onChange(sorted)}>
          <SortAscendingIcon />Use their usual order
        </Button>
      )}
      {full && bowlers < 5 && <p className="mt-3 text-xs text-muted-foreground">Only {bowlers} who bowl: the batters will have to help.</p>}
    </div>
  );
}

/** The heading of a side of your own, to type over. Saved on leaving it, or with Enter. */
function SideName({ name, place, onName }: { name?: string; place: string; onName: (name?: string) => void }) {
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2 border-b border-dashed border-muted-foreground/50 focus-within:border-signal">
      <input defaultValue={name} placeholder={place} maxLength={NAME_LENGTH} aria-label={`Name ${place}`} autoComplete="off"
        className="h-10 w-full min-w-0 bg-transparent uppercase outline-none placeholder:text-foreground focus:placeholder:text-muted-foreground"
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const to = e.target.value.replace(/\s+/g, " ").trim() || undefined;
          if (to !== name) onName(to);
        }} />
      <PencilSimpleIcon className="size-4 shrink-0 text-muted-foreground" />
    </label>
  );
}

/** A name search in a popover. ``stay``: keep it open for the next pick. */
function FindPlayer({ taken, stay, onPick, children }: {
  taken: Set<string>; stay?: boolean; onPick: (p: Player) => void; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const { players, loading } = useLookup(q, false, genderOf(useTeams().now.format));
  const free = players.filter((p) => !taken.has(p.id));
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(""); }}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-0" align="end">
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder="Type a name…" />
          <CommandList>
            {q.trim().length >= 2 && <CommandEmpty>{loading ? "Looking…" : players.length ? "Already in this side." : "No one by that name."}</CommandEmpty>}
            {free.length > 0 && (
              <CommandGroup>
                {free.map((p) => (
                  <CommandItem key={p.id} value={p.id} onSelect={() => {
                    onPick({ id: p.id, name: displayName(p), role: p.role });
                    setQ("");
                    if (!stay) setOpen(false);
                  }}>
                    <div className="min-w-0">
                      <div className="font-medium">{displayName(p)}</div>
                      <div className="truncate text-[11px] text-muted-foreground">{playerMeta(p)}</div>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
