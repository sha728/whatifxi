import type { Metadata } from "next";
import Link from "next/link";
import { Nothing, PageHeader } from "@/components/blocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Pagination, PaginationContent, PaginationItem, PaginationNext, PaginationPrevious,
} from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  api, displayName, fmt, FORMAT_LABEL, FORMATS, formatsFor, playerHref, ROLE_LABEL, WOMEN_FORMATS, type Format, type Role, type SearchResult,
} from "@/lib/api";
import { pageMeta } from "@/lib/site";
import { siteGender } from "@/lib/gender";


type SP = Promise<{ g?: string; q?: string; format?: string; role?: string; country?: string; sort?: string; dir?: string; page?: string }>;
const PAGE = 25;
const SORTS = {
  matches: "Matches", runs: "Runs", bat_avg: "Batting average", bat_sr: "Strike rate",
  wickets: "Wickets", bowl_econ: "Economy",
} as const;
type Sort = keyof typeof SORTS;
type Dir = "asc" | "desc";
// Economy is better low, so it ranks lowest first; every other stat highest first.
const natural = (by: Sort): Dir => (by === "bowl_econ" ? "asc" : "desc");
// How each ranking reads in a page title.
const SORT_TITLE: Record<Sort, string> = {
  matches: "most matches", runs: "most runs", bat_avg: "best batting average",
  bat_sr: "best strike rate", wickets: "most wickets", bowl_econ: "best economy",
};
// Mirrors QUALIFY in the API (players.py): who counts when ranking by a rate.
const QUALIFY: Partial<Record<Sort, (f: Format) => string>> = {
  bat_avg: (f) => `${f === "Test" || f.includes("ODI") ? 20 : 10} innings`,
  bat_sr: (f) => `${f === "Test" ? 1000 : f.includes("ODI") ? 500 : 250} balls faced`,
  bowl_econ: (f) => `${f === "Test" ? 2000 : f.includes("ODI") ? 600 : 300} balls bowled`,
};

// A ranked list (IPL by runs, women's ODI by wickets…) is its own search result; a
// name search or a role or country filter folds into the list it narrows.
export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const f = (FORMATS as readonly string[]).includes(sp.format ?? "") ? (sp.format as Format) : undefined;
  const women = sp.g === "w" || (f ? (WOMEN_FORMATS as readonly string[]).includes(f) : false);
  const sort = f && sp.sort && sp.sort !== "matches" && sp.sort in SORTS ? (sp.sort as Sort) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const who = women ? "women's " : "";
  const q = new URLSearchParams({ ...(f ? { format: f } : {}), ...(sort ? { sort } : {}), ...(women ? { g: "w" } : {}), ...(page > 1 ? { page: String(page) } : {}) });
  const path = `/players${q.size ? `?${q}` : ""}`;
  const label = f ? `${women && f !== "WPL" ? "Women's " : ""}${FORMAT_LABEL[f]}` : "";
  return pageMeta(f
    ? {
        title: sort ? `${label} ${SORT_TITLE[sort]}: every player ranked` : `${label} players: matches, runs and wickets`,
        description: `Every ${f === "WPL" ? "" : who}${FORMAT_LABEL[f]} player in the records, ranked by ${SORTS[sort ?? "matches"].toLowerCase()}, with batting averages, strike rates, wickets and economy.`,
        path, noindex: !!sp.q || !!sp.dir,
      }
    : {
        title: women ? "Women's cricket players: stats and records" : "Cricket players: stats for every career since 2001",
        description: women
          ? "Search every woman who has batted or bowled in ODIs, T20Is and the WPL in the records, and rank them by any stat."
          : "Search every player who has batted or bowled in Tests, ODIs, T20Is and the IPL since 2001, and rank them by any stat.",
        path, noindex: !!sp.q,
      });
}

export default async function PlayersPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const gender = await siteGender(sp.g);
  const formats = formatsFor(gender);
  const format = formats.includes(sp.format as Format) ? (sp.format as Format) : undefined;
  const role = ["BAT", "BOWL", "AR", "WK"].includes(sp.role ?? "") ? (sp.role as Role) : undefined;
  const sort: Sort = format && sp.sort && sp.sort in SORTS ? (sp.sort as Sort) : "matches";
  const dir: Dir = sp.dir === "asc" || sp.dir === "desc" ? sp.dir : natural(sort);
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q && sp.q.trim().length >= 2 ? sp.q.trim() : undefined;
  // Only countries with players in this format are offered; anything else (the form's
  // "any", or a country left over from another format) means no country filter.
  const countries = await api<string[]>("/players/countries", { gender, format });
  const country = sp.country && countries.includes(sp.country) ? sp.country : undefined;
  const res = await api<SearchResult>("/players", {
    q, format, role, country, sort, order: dir, gender, limit: PAGE, offset: (page - 1) * PAGE,
  });
  const pages = Math.ceil(res.total / PAGE);
  const link = (p: number, by: Sort = sort, d: Dir = dir) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({
      g: gender === "female" ? "w" : undefined, q, format, role, country,
      sort: by === "matches" ? undefined : by, dir: d === natural(by) ? undefined : d,
    })) {
      if (v) u.set(k, v);
    }
    if (p > 1) u.set("page", String(p));
    return `/players?${u}`;
  };
  // Every stat header re-ranks the whole list (the server sorts, page by page). Clicks
  // cycle: the stat's natural order, then the reverse, then back to the normal list
  // (most matches first). For Mat the normal list is its natural order, so it toggles.
  // The arrow sits left of the label so the label's right edge lines up with the numbers.
  const reversed = dir !== natural(sort);
  const next = (by: Sort) =>
    sort !== by ? link(1, by, natural(by))
    : !reversed ? link(1, by, natural(by) === "asc" ? "desc" : "asc")
    : link(1, "matches", "desc");
  const SortHead = ({ by, label }: { by: Sort; label: string }) => {
    const on = sort === by;
    const arrow = (on ? dir : natural(by)) === "asc" ? "▲" : "▼";
    const action = !on ? `Rank by ${SORTS[by].toLowerCase()}` : !reversed ? "Reverse the order" : "Back to the normal list";
    return (
      <TableHead className="label text-right" aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
        {format || by === "matches" ? (
          <Link href={next(by)} scroll={false} title={action}
            className={on ? "text-foreground" : "hover:text-foreground"}>
            <span aria-hidden className={on ? "mr-1 text-[9px]" : "mr-1 text-[9px] opacity-0"}>{arrow}</span>{label}
          </Link>
        ) : label}
      </TableHead>
    );
  };
  const hot = (by: Sort) => (sort === by ? "font-semibold text-signal" : "");
  const qualify = format && QUALIFY[sort]?.(format);

  return (
    <div>
      <PageHeader
        kicker={`${fmt(res.total)} ${gender === "female" ? "women's" : "men's"} players${format ? ` · ${FORMAT_LABEL[format]}` : ""}`}
        title={q ? <>“{q}”</> : "Players"}
        sub={format
          ? `Ranked by ${SORTS[sort].toLowerCase()} in ${FORMAT_LABEL[format]}${dir === "asc" ? ", lowest first" : natural(sort) === "asc" ? ", highest first" : ""}.${qualify ? ` Qualification: at least ${qualify}.` : ""}`
          : `Everyone with a ball bowled or faced in the records, ${dir === "asc" ? "fewest" : "most"} matches first.`}
      />

      {/* Plain GET form: no JavaScript needed, every filter lives in the URL. */}
      <form key={gender} action="/players" className="mb-6 grid grid-cols-1 gap-3 border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_auto] lg:items-end">
        {gender === "female" && <input type="hidden" name="g" value="w" />}
        <label className="grid gap-1.5">
          <span className="label">Name</span>
          <Input name="q" defaultValue={q} placeholder="Any" className="h-10" />
        </label>
        <label className="grid gap-1.5">
          <span className="label">Format</span>
          <Select name="format" defaultValue={format ?? "any"}>
            <SelectTrigger className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any format</SelectItem>
              {formats.map((f) => <SelectItem key={f} value={f}>{FORMAT_LABEL[f]}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1.5">
          <span className="label">Role</span>
          <Select name="role" defaultValue={role ?? "any"}>
            <SelectTrigger className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any role</SelectItem>
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1.5">
          <span className="label">Country</span>
          <Select name="country" defaultValue={country ?? "any"}>
            <SelectTrigger className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any country</SelectItem>
              {countries.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1.5">
          <span className="label">Rank by</span>
          <Select name="sort" defaultValue={sort}>
            <SelectTrigger className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(SORTS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <Button type="submit" className="h-10 px-5">Search</Button>
      </form>

      {res.items.length === 0 ? (
        <Nothing title="No one matches">Try fewer filters, or just a surname.</Nothing>
      ) : (
        <div className="border-y">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-10 label">#</TableHead>
                <TableHead className="label">Player</TableHead>
                <TableHead className="label">Role</TableHead>
                <TableHead className="label">Years</TableHead>
                <SortHead by="matches" label="Mat" />
                {format && <>
                  <SortHead by="runs" label="Runs" />
                  <SortHead by="bat_avg" label="Avg" />
                  <SortHead by="bat_sr" label="SR" />
                  <SortHead by="wickets" label="Wkts" />
                  <SortHead by="bowl_econ" label="Econ" />
                </>}
              </TableRow>
            </TableHeader>
            <TableBody className="font-mono tnum">
              {res.items.map((p, i) => (
                <TableRow key={p.id}>
                  <TableCell className="text-muted-foreground">{(page - 1) * PAGE + i + 1}</TableCell>
                  <TableCell className="font-sans">
                    <Link href={playerHref(p.id, format, p.main_format)} className="font-semibold hover:text-signal">
                      {displayName(p)}
                    </Link>
                    <span className="ml-2 text-xs text-muted-foreground">{p.country ?? ""}</span>
                  </TableCell>
                  <TableCell><Badge variant="outline" className="font-mono text-[10px] uppercase">{ROLE_LABEL[p.role]}</Badge></TableCell>
                  <TableCell className="text-muted-foreground">{p.era_start}–{p.era_end}</TableCell>
                  <TableCell className={`text-right ${format ? hot("matches") : ""}`}>{fmt(format ? p.format_matches : p.matches)}</TableCell>
                  {format && <>
                    <TableCell className={`text-right ${hot("runs")}`}>{fmt(p.runs)}</TableCell>
                    <TableCell className={`text-right ${hot("bat_avg")}`}>{fmt(p.bat_avg, 2)}</TableCell>
                    <TableCell className={`text-right ${hot("bat_sr")}`}>{fmt(p.bat_sr, 1)}</TableCell>
                    <TableCell className={`text-right ${hot("wickets")}`}>{fmt(p.wickets)}</TableCell>
                    <TableCell className={`text-right ${hot("bowl_econ")}`}>{fmt(p.bowl_econ, 2)}</TableCell>
                  </>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {pages > 1 && (
        <Pagination className="mt-6">
          <PaginationContent className="w-full justify-between">
            <PaginationItem>
              {page > 1 ? <PaginationPrevious href={link(page - 1)} /> : <span />}
            </PaginationItem>
            <PaginationItem className="label">Page {page} / {fmt(pages)}</PaginationItem>
            <PaginationItem>
              {page < pages ? <PaginationNext href={link(page + 1)} /> : <span />}
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}
