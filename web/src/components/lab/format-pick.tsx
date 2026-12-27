"use client";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FORMAT_LABEL, genderOf, type Gender } from "@/lib/api";
import { labFormats, type LabFormat } from "@/lib/lab";

const ITEM = "h-10 min-w-0 flex-1 text-xs data-[state=on]:bg-signal data-[state=on]:font-semibold data-[state=on]:text-signal-foreground";

/** Men or women, then the format. Women have one format, so it is named rather than offered. */
export function FormatPick({ value, onPick }: { value: LabFormat; onPick: (f: LabFormat) => void }) {
  const gender = genderOf(value);
  const formats = labFormats(gender);
  return (
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
      <ToggleGroup type="single" variant="outline" spacing={0} value={gender} aria-label="Men or women" className="w-full sm:w-48"
        onValueChange={(g) => g && g !== gender && onPick(labFormats(g as Gender)[0])}>
        <ToggleGroupItem value="male" className={ITEM}>Men</ToggleGroupItem>
        <ToggleGroupItem value="female" className={ITEM}>Women</ToggleGroupItem>
      </ToggleGroup>
      {formats.length > 1 ? (
        <ToggleGroup type="single" variant="outline" spacing={0} value={value} aria-label="Format" className="w-full sm:max-w-md"
          onValueChange={(f) => f && f !== value && onPick(f as LabFormat)}>
          {formats.map((f) => <ToggleGroupItem key={f} value={f} className={ITEM}>{FORMAT_LABEL[f]}</ToggleGroupItem>)}
        </ToggleGroup>
      ) : <p className="text-sm text-muted-foreground">T20 internationals</p>}
    </div>
  );
}
