"use client";

import { ArrowsLeftRightIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { PlayerSlot, type P } from "@/components/compare-picker";
import { FormatPick } from "@/components/lab/format-pick";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { genderOf } from "@/lib/api";
import { choices, KNOB_LABEL, labPath, readLab, type Knob, type LabFormat, type LabState } from "@/lib/lab";
import { cn } from "@/lib/utils";

// Tucked away at first: most people want the players and the moment.
const EXTRA = ["intent", "ground", "balls"] as const;

type Shown = LabState & { batter: P; bowler: P };

/** Who and in what situation. Every choice is in the address, so a scenario can be shared. */
export function Scenario({ state, batter, bowler }: { state: LabState; batter: P; bowler: P }) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  // The buttons answer at once; the figures follow when the API has them.
  const [now, setNow] = useOptimistic<Shown>({ ...state, batter, bowler });

  function go(next: Partial<Shown>) {
    const to = { ...now, ...next };
    to.bat = to.batter?.id;
    to.bowl = to.bowler?.id;
    start(() => {
      setNow(to);
      router.push(labPath(to), { scroll: false });
    });
  }
  // Men's and women's players don't mix: crossing over starts again.
  const pickFormat = (format: LabFormat) =>
    go(genderOf(format) === genderOf(now.format) ? { format } : { format, batter: null, bowler: null });
  const options = choices(now.format);
  const start0 = readLab({ format: now.format });
  const [more, setMore] = useState(EXTRA.some((k) => state[k] !== start0[k]));
  const knob = (k: Knob) => (
    <Choice key={k} label={KNOB_LABEL[k]} value={now[k]} options={options[k]} onPick={(v) => go({ [k]: v })} />
  );

  return (
    <div className="border bg-card" aria-busy={waiting}>
      <div className="border-b p-4 sm:p-5"><FormatPick value={now.format} onPick={pickFormat} /></div>
      <div className="grid grid-cols-1 gap-5 p-4 sm:p-5 md:grid-cols-[1fr_auto_1fr] md:items-start">
        <PlayerSlot label="Batter" tone="a" value={now.batter} onChange={(p) => go({ batter: p })} gender={genderOf(now.format)} />
        <Button variant="outline" size="icon" className="size-11 justify-self-center md:mt-6" aria-label="Swap batter and bowler"
          disabled={!now.batter && !now.bowler} onClick={() => go({ batter: now.bowler, bowler: now.batter })}>
          <ArrowsLeftRightIcon className="rotate-90 md:rotate-0" />
        </Button>
        <PlayerSlot label="Bowler" tone="b" value={now.bowler} onChange={(p) => go({ bowler: p })} gender={genderOf(now.format)} />
      </div>
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 border-t p-4 sm:p-5 md:grid-cols-2">
        {(["stage", "in"] as const).map(knob)}
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)}
          className="tap justify-self-start font-mono text-xs uppercase underline underline-offset-4 hover:text-signal md:col-span-full">
          {more ? "Fewer choices" : "More choices"}
        </button>
        {more && EXTRA.map(knob)}
      </div>
    </div>
  );
}

function Choice({ label, value, options, onPick }: {
  label: string; value: string; options: { value: string; label: string; hint?: string }[]; onPick: (v: string) => void;
}) {
  const hint = options.find((o) => o.value === value)?.hint;
  return (
    <div className="min-w-0">
      <div className="label mb-1.5">{label}{hint && <span className="tracking-normal normal-case"> · {hint}</span>}</div>
      <ToggleGroup type="single" variant="outline" spacing={0} value={value} aria-label={label}
        className="w-full" onValueChange={(v) => v && v !== value && onPick(v)}>
        {options.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value}
            className={cn("h-10 min-w-0 flex-1 text-xs whitespace-nowrap", "data-[state=on]:bg-signal data-[state=on]:font-semibold data-[state=on]:text-signal-foreground")}>
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
