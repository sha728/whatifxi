import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { displayName, fmt, FORMAT_LABEL, mainFormat, overs, playerHref, type Format, type FormatStats, type PlayerProfile } from "@/lib/api";
import { kindsOf, sharedFormats, type Kind } from "@/lib/compare";
import { cn } from "@/lib/utils";

const COLS: Record<Kind, [string, (s: FormatStats) => string][]> = {
  bat: [
    ["Runs", (s) => fmt(s.runs)], ["Average", (s) => fmt(s.bat_avg, 2)],
    ["Strike rate", (s) => fmt(s.bat_sr, 1)], ["100s / 50s", (s) => `${s.hundreds} / ${s.fifties}`],
  ],
  bowl: [
    ["Overs", (s) => overs(s.balls_bowled)], ["Wickets", (s) => fmt(s.wickets)],
    ["Bowling avg", (s) => fmt(s.bowl_avg, 2)], ["Economy", (s) => fmt(s.bowl_econ, 2)],
  ],
};

/** Both careers in every format they share, the one the page is on marked. */
export function CareerTable({ a, b, active }: { a: PlayerProfile; b: PlayerProfile; active: Format }) {
  const cols: [string, (s: FormatStats) => string][] = [
    ["Matches", (s) => fmt(s.matches)], ...kindsOf(a, b).flatMap((k) => COLS[k]), ["Catches", (s) => fmt(s.catches)],
  ];
  return (
    <div className="border-y">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="label h-9">Format</TableHead>
            <TableHead className="label h-9">Player</TableHead>
            {cols.map(([label]) => <TableHead key={label} className="label h-9 text-right">{label}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody className="font-mono tnum">
          {sharedFormats(a, b, active).flatMap((r) => ([["a", a, r.a], ["b", b, r.b]] as const).map(([side, p, s]) => {
            const on = r.format === active;
            return (
              <TableRow key={`${r.format}-${side}`} className={cn(on && "bg-signal/10 hover:bg-signal/15")}>
                <TableCell className={on ? "font-bold text-signal" : "text-muted-foreground"}>{side === "a" ? FORMAT_LABEL[r.format] : ""}</TableCell>
                <TableCell className="font-sans font-medium">
                  <Link href={playerHref(p.player.id, r.format, mainFormat(p.formats))}
                    className={cn("hover:underline", side === "a" ? "text-chart-1" : "text-chart-2")}>{displayName(p.player)}</Link>
                </TableCell>
                {cols.map(([label, get]) => <TableCell key={label} className="text-right">{get(s)}</TableCell>)}
              </TableRow>
            );
          }))}
        </TableBody>
      </Table>
    </div>
  );
}
