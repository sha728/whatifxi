import { PageSide } from "@/components/gender-switch";
import type { Metadata } from "next";
import { jsonLd, pageMeta, SITE_URL } from "@/lib/site";
import Link from "next/link";
import { SortTable } from "@/components/sort-table";
import { ReportIssue } from "@/components/report-issue";
import { notFound } from "next/navigation";
import { Bar, FormatTabs, Nothing, PageHeader, Scoreboard, Section } from "@/components/blocks";
import {
  api, displayName, fmt, FORMAT_LABEL, FORMATS, formatsFor, genderOf, mainFormat, NotFound, overs, playerHref, type Format, type VenuePage,
} from "@/lib/api";
import { siteGender } from "@/lib/gender";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string; g?: string }> };

async function load(id: string, format?: Format): Promise<VenuePage> {
  try {
    return await api<VenuePage>(`/venues/${encodeURIComponent(id)}`, { format });
  } catch (e) {
    if (e instanceof NotFound) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const v = await load((await params).id);
  const { name, city, matches, first_match, last_match } = v.venue;
  const where = city && !name.includes(city) ? `${name}, ${city}` : name;
  const formats = v.formats.filter((f) => f.format !== "T20" && f.format !== "W-T20").map((f) => FORMAT_LABEL[f.format]).filter((x, i, all) => all.indexOf(x) === i);
  return pageMeta({
    title: `${where}: records, average scores and stats`,
    description: `${fmt(matches)} matches at ${where} since ${first_match.slice(0, 4)}${formats.length ? ` (${formats.join(", ")})` : ""}: average first-innings score, how often chasing wins, the toss, and the leading batters and bowlers. Last match ${last_match.slice(0, 4)}.`,
    path: `/venues/${(await params).id}`,
    ownImage: true,
  });
}


export default async function VenueView({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  // Tabs for the side the switch is on (or the one the linked format belongs to); a
  // ground that has only hosted the other side shows that instead.
  const asked = FORMATS.includes(sp.format as Format) ? (sp.format as Format) : undefined;
  // The format asked for loads alongside the ground, not after it (unused if not played here).
  const [base, askedPage] = await Promise.all([
    load(id),
    asked ? api<VenuePage>(`/venues/${encodeURIComponent(id)}`, { format: asked }).catch(() => null) : null,
  ]);
  const gender = asked ? genderOf(asked) : await siteGender(sp.g);
  const played = FORMATS.filter((f) => base.formats.some((x) => x.format === f));
  const mine = played.filter((f) => formatsFor(gender).includes(f));
  const available = mine.length ? mine : played;
  const busiest = mainFormat(base.formats.filter((x) => available.includes(x.format)));
  const format = available.includes(sp.format as Format) ? (sp.format as Format) : busiest;
  // Without a format the API already sends its busiest one's leaders: often the same.
  const baseFormat = (base.top_batters[0] ?? base.top_bowlers[0])?.format;
  const page = !format ? base
    : format === asked && askedPage ? askedPage
    : format === baseFormat ? base
    : await load(id, format);
  const cur = page.formats.find((f) => f.format === format);
  const { venue } = page;
  const recentDelta = cur?.avg_first_innings && cur.avg_first_innings_recent
    ? cur.avg_first_innings_recent - cur.avg_first_innings : null;

  return (
    <div className="space-y-12">
      {format && <PageSide gender={genderOf(format)} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
        "@context": "https://schema.org",
        "@type": "StadiumOrArena",
        name: venue.name,
        url: `${SITE_URL}/venues/${id}`,
        ...(venue.city ? { address: { "@type": "PostalAddress", addressLocality: venue.city } } : {}),
        sport: "Cricket",
      })} />
      <div>
        <PageHeader
          kicker={[venue.city, `${fmt(venue.matches)} matches`, `${venue.first_match.slice(0, 4)}–${venue.last_match.slice(0, 4)}`].filter(Boolean).join(" · ")}
          title={venue.name}
          className="mb-0"
        />
        {available.length > 0 && (
          <FormatTabs formats={available} active={format} hrefFor={(f) => `/venues/${venue.id}?format=${f}`} className="mt-6" />
        )}
      </div>

      {cur && (
        <div className="space-y-6">
          <Scoreboard items={[
            { label: "Matches", value: fmt(cur.matches), hint: `${cur.first_year}–${cur.last_year}` },
            { label: "Avg 1st innings", value: fmt(cur.avg_first_innings, 0), emphasis: true,
              hint: cur.avg_first_innings_recent != null
                ? `${fmt(cur.avg_first_innings_recent, 0)} lately (${recentDelta! >= 0 ? "+" : ""}${fmt(recentDelta, 0)})` : undefined },
            ...(cur.chasing_win_pct != null ? [{ label: "Chasing wins", value: `${fmt(cur.chasing_win_pct, 0)}%` }] : []),
            { label: "Toss winner wins", value: `${fmt(cur.toss_winner_wins_pct, 0)}%`, hint: `${fmt(cur.toss_choose_field_pct, 0)}% chose to field` },
            { label: "Highest total", value: fmt(cur.highest_total) },
            { label: "Lowest all out", value: fmt(cur.lowest_all_out_first_innings), hint: "batting first" },
          ]} />
          {cur.chasing_win_pct != null && (
            <div>
              <div className="mb-1.5 flex justify-between font-mono text-[11px] uppercase">
                <span>Batting first {fmt(100 - cur.chasing_win_pct, 0)}%</span>
                <span className="text-signal">Chasing {fmt(cur.chasing_win_pct, 0)}%</span>
              </div>
              <Bar value={cur.chasing_win_pct} className="h-2.5 [&>div]:ml-auto" />
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
        <Section n={1} title="Most runs here" aside={format && FORMAT_LABEL[format]}>
          {page.top_batters.length ? (
            <SortTable sorted={{ col: 3, dir: "desc" }}
              cols={[{ label: "#", fixed: true, cell: "text-muted-foreground" }, { label: "Player", cell: "font-sans" },
                { label: "Inns", numeric: true }, { label: "Runs", numeric: true }, { label: "HS", numeric: true, title: "Highest score" },
                { label: "Avg", numeric: true }, { label: "SR", numeric: true }]}
              rows={page.top_batters.map((p, i) => ({
                id: p.id,
                cells: [i + 1, <Link key="p" href={playerHref(p.id, p.format, p.main_format)} className="font-medium hover:text-signal">{displayName(p)}</Link>,
                  p.bat_innings, fmt(p.runs), p.highest ?? "–", fmt(p.bat_avg, 2), fmt(p.bat_sr, 1)],
                values: [i, displayName(p), p.bat_innings, p.runs, p.highest == null ? null : parseInt(String(p.highest), 10), p.bat_avg, p.bat_sr],
              }))} />
          ) : <Nothing title="No batting yet" />}
        </Section>
        <Section n={2} title="Most wickets here" aside={format && FORMAT_LABEL[format]}>
          {page.top_bowlers.length ? (
            <SortTable sorted={{ col: 3, dir: "desc" }}
              cols={[{ label: "#", fixed: true, cell: "text-muted-foreground" }, { label: "Player", cell: "font-sans" },
                { label: "Overs", numeric: true }, { label: "Wkts", numeric: true }, { label: "Runs", numeric: true, title: "Runs conceded" },
                { label: "Econ", numeric: true }]}
              rows={page.top_bowlers.map((p, i) => ({
                id: p.id,
                cells: [i + 1, <Link key="p" href={playerHref(p.id, p.format, p.main_format)} className="font-medium hover:text-signal">{displayName(p)}</Link>,
                  overs(p.balls_bowled), p.wickets, fmt(p.runs_conceded), fmt(p.bowl_econ, 2)],
                values: [i, displayName(p), p.balls_bowled, p.wickets, p.runs_conceded, p.bowl_econ],
              }))} />
          ) : <Nothing title="No bowling yet" />}
        </Section>
      </div>

      <p className="font-mono text-[11px] text-muted-foreground">
        Averages and chasing figures use uninterrupted matches only (no rain-rule results). Pace v spin shares arrive once bowling styles are in.
      </p>
      <ReportIssue page={`/venues/${id}${format ? `?format=${format}` : ""}`} />
    </div>
  );
}
