import { PopularPairs } from "@/components/compare/popular-pairs";
import { PageSide } from "@/components/gender-switch";
import { RankList, SplitsPanel } from "@/components/splits";
import { ScalesIcon } from "@phosphor-icons/react/ssr";
import { ImpactPanel } from "@/components/player/impact";
import { BOARD_HELP } from "@/components/player/metrics";
import { Portrait } from "@/components/player/portrait";
import { Scouting, scout } from "@/components/player/scouting";
import { SectionNav } from "@/components/player/section-nav";
import { SortTable } from "@/components/sort-table";
import { ReportIssue } from "@/components/report-issue";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bar, FormatTabs, Nothing, PageHeader, Scoreboard, Section, type ScoreItem } from "@/components/blocks";
import { SeasonChart } from "@/components/charts";
import { RivalTable } from "@/components/head-to-head";
import { MatchupTable, PAR_NOTE } from "@/components/matchups";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  api, displayName, FAMILY, fmt, FORMAT_LABEL, FORMATS, headline, IMPACT_KEYS, mainFormat, NotFound, overs, ROLE_LABEL,
  type Format, type FormatStats, type PlayerProfile, type Ranks, type Rivals, type Splits, type VenueSplit,
} from "@/lib/api";
import { missingMatches } from "@/lib/afghanistan";
import { jsonLd, pageMeta, SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string }> };

// Only the format on screen: seasons, phases and grounds for every format at once are
// several times the data (the API falls back to their main format by itself).
const formatParam = (f?: string) => ((FORMATS as readonly string[]).includes(f ?? "") ? f! : "main");

async function load(id: string, format?: string): Promise<PlayerProfile> {
  try {
    return await api<PlayerProfile>(`/players/${encodeURIComponent(id)}`, { format: formatParam(format) });
  } catch (e) {
    if (e instanceof NotFound) notFound();
    throw e;
  }
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await load(id, (await searchParams).format);
  const name = displayName(p.player);
  const formats = p.formats.filter((f) => f.format !== "T20" && f.format !== "W-T20").map((f) => FORMAT_LABEL[f.format]);
  const line = headline(p);
  return pageMeta({
    // "Virat Kohli: Test, ODI, T20I and IPL stats"
    title: `${name}: ${formats.length ? `${formats.slice(0, -1).join(", ")}${formats.length > 1 ? " and " : ""}${formats.at(-1)} ` : ""}stats`,
    description: `${name}${p.player.country ? ` (${p.player.country})` : ""}${line ? `: ${line}` : ""}. Season by season, phases, against pace and spin, and head-to-heads, ball by ball.`,
    // Every format tab is the same page: one address for search.
    path: `/players/${id}`,
    ownImage: true,
  });
}

const PHASE = { PP: "Powerplay", middle: "Middle", death: "Death" } as const;
const OUT: Record<string, string> = {
  caught: "Caught", bowled: "Bowled", lbw: "LBW", "run out": "Run out", "caught and bowled": "Caught & bowled",
  stumped: "Stumped", "hit wicket": "Hit wicket", "obstructing the field": "Obstructing", "handled the ball": "Handled ball",
};

const th = "label h-9";

export default async function PlayerPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  // Rivals, splits and ranks load alongside the profile, not after it: "main" lets the
  // API pick the format the page opens on. They're optional; the page renders without them.
  const pid = encodeURIComponent(id);
  const extras = (f: string) => Promise.all([
    api<Rivals>(`/players/${pid}/rivals`, { format: f }).catch(() => null),
    api<Splits>(`/players/${pid}/splits`, { format: f }).catch(() => null),
    api<Ranks>(`/players/${pid}/ranks`, { format: f }).catch(() => null),
  ]);
  const [prof, early] = await Promise.all([load(id, sp.format), extras(formatParam(sp.format))]);
  const { player } = prof;
  const available = FORMATS.filter((f) => prof.formats.some((s) => s.format === f));
  const format: Format | undefined =
    available.includes(sp.format as Format) ? (sp.format as Format) : mainFormat(prof.formats);
  // A second round only if the first was for another format (or an API without "main").
  const [rivals, splits, ranks] = !format ? [null, null, null]
    : early.find((x) => x)?.format === format ? early : await extras(format);
  const cur = prof.formats.find((f) => f.format === format);
  const bowls = (cur?.balls_bowled ?? 0) >= 60;
  const bats = (cur?.bat_innings ?? 0) > 0;

  const seasons = prof.seasons.filter((s) => s.format === format);
  const phases = prof.phases.filter((p) => p.format === format);
  const dismissals = prof.dismissals.filter((d) => d.format === format);
  const venues = prof.venues.filter((v) => v.format === format);
  const fam = format ? FAMILY[format] : undefined;
  const matchups = (prof.matchups ?? []).filter((m) => m.fam === fam);
  const famLabel = fam === "T20" ? "all T20 cricket" : fam;
  const outs = dismissals.reduce((a, d) => a + d.n, 0);
  const batVenues = venues.filter((v) => v.bat_innings >= 3).sort((a, b) => b.runs - a.runs).slice(0, 6);
  const bowlVenues = venues.filter((v) => v.balls_bowled >= 60).sort((a, b) => b.wickets - a.wickets).slice(0, 6);

  // Lead with the player's main suit: bowlers show the ball first and only it is
  // highlighted; everyone else leads with the bat.
  const bowlerFirst = bowls && (player.role === "BOWL" || !bats);
  const roles = bowlerFirst ? (["bowl", "bat"] as const) : (["bat", "bowl"] as const);
  // Headline figures follow the player's role: a batter's occasional overs or a
  // wicketkeeper's odd spell stay in the tables below, not on the scoreboard.
  const bowlsMain = bowls && (player.role === "AR" || player.role === "BOWL" || bowlerFirst);
  const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;
  const board: ScoreItem[] = [];
  if (cur) {
    const batting: ScoreItem[] = bats ? [
      { label: "Runs", value: fmt(cur.runs), hint: `HS ${cur.highest ?? "–"}`, emphasis: !bowlerFirst },
      { label: "Average", value: fmt(cur.bat_avg, 2), hint: `${cur.hundreds}×100  ${cur.fifties}×50` },
      { label: "Strike rate", value: fmt(cur.bat_sr, 1),
        hint: `${plural(cur.fours, "four", "fours")} · ${plural(cur.sixes, "six", "sixes")}` },
    ] : [];
    const bowling: ScoreItem[] = bowlsMain ? [
      { label: "Wickets", value: fmt(cur.wickets), hint: cur.wickets ? `Best ${cur.best_bowling}` : undefined, emphasis: bowlerFirst },
      { label: "Economy", value: fmt(cur.bowl_econ, 2), hint: `Avg ${fmt(cur.bowl_avg, 2)}` },
      ...(bowlerFirst ? [{ label: "Balls per wicket", value: fmt(cur.bowl_sr, 1), hint: `${fmt(cur.bowl_dot_pct, 1)}% dots` }] : []),
    ] : [];
    board.push({ label: "Matches", value: fmt(cur.matches) });
    // A specialist bowler's batting shrinks to runs only.
    board.push(...(bowlerFirst ? [...bowling, ...batting.slice(0, 1)] : [...batting, ...bowling]));
    if (player.role === "WK") board.push({ label: "Dismissals", value: fmt(cur.catches + cur.stumpings), hint: `${cur.stumpings} stumpings` });
    for (const it of board) it.help = BOARD_HELP[it.label];
  }

  const sides = roles.filter((r) => (r === "bat" ? bats : bowlsMain));
  const ranked = ranks && ranks.format === format ? ranks : null;
  const limited = format !== "Test";
  // A specialist is scouted in their own suit; an all-rounder in both.
  const notes = scout({ ranks: ranked, sides: player.role === "AR" ? sides : sides.slice(0, 1), phases, matchups, dismissals, limited });
  const hasImpact = !!ranked && limited && ranked.metrics.some((m) => IMPACT_KEYS.has(m.key) && m.qualified);
  const hasPhases = phases.some((p) => (p.role === "bat" ? bats : bowls));
  const hasRivals = !!rivals && rivals.format === format && (bats || bowls) &&
    [rivals.nemeses, rivals.feasted_on, rivals.bunnies, rivals.punished_by].some((r) => r.length);
  const hasGrounds = (bats && batVenues.length > 0) || (bowls && bowlVenues.length > 0);
  const nav = cur ? [
    { id: "overview", label: "Overview" },
    ...(hasImpact ? [{ id: "impact", label: "Impact" }] : []),
    { id: "form", label: "Form" },
    ...(hasPhases || matchups.length ? [{ id: "matchups", label: "Matchups" }] : []),
    ...(splits && splits.format === format ? [{ id: "splits", label: "Splits" }] : []),
    ...(hasRivals ? [{ id: "rivals", label: "Rivals" }] : []),
    ...(hasGrounds ? [{ id: "grounds", label: "Grounds" }] : []),
    { id: "career", label: "Career" },
  ] : [];
  const missing = missingMatches(prof, format);
  // Sections are numbered in the order they appear, whichever show.
  let count = 0;
  const no = () => ++count;
  // "India 2008–2026/27 · Royal Challengers Bangalore 2007/08–2023"
  const teams = (prof.teams ?? []).filter((t) => t.format === format).slice(0, 3);
  const years = (a: string | number | null, b: string | number | null) => (a == null ? null : a === b || b == null ? String(a) : `${a}–${b}`);
  // `phone`: kept on small screens (the role and the main side).
  const meta: { text: string; years?: string | null; phone: boolean }[] = [{ text: ROLE_LABEL[player.role], phone: true }];
  // A franchise-only view (IPL) still says which country they're from.
  if (player.country && !teams.some((t) => t.team === player.country)) {
    meta.push({ text: player.country, years: teams.length ? null : years(player.era_start, player.era_end), phone: !teams.length });
  }
  meta.push(...teams.map((t, i) => ({ text: t.team, years: years(t.first, t.last), phone: i === 0 })));

  return (
    <div className="space-y-12">
      <PageSide gender={player.gender} />
      {/* Who this page is about, for search engines: a person, the sport, the country. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        url: `${SITE_URL}/players/${id}`,
        mainEntity: {
          "@type": "Person",
          name: displayName(player),
          ...(player.full_name && player.full_name !== displayName(player) ? { alternateName: player.full_name } : {}),
          ...(player.country ? { nationality: { "@type": "Country", name: player.country } } : {}),
          jobTitle: `${ROLE_LABEL[player.role]} (cricket)`,
          knowsAbout: "Cricket",
          description: headline(prof) || undefined,
        },
      })} />
      <div>
        <PageHeader
          media={prof.portrait && <Portrait portrait={prof.portrait} name={displayName(player)} />}
          title={displayName(player)}
          sub={
            <>
            {/* Who they are in one line: role, then the sides they played for in this format, with years. */}
            <p className="mb-2.5 text-[0.9375rem] leading-relaxed text-foreground/85">
              {meta.map((m, i) => (
                <span key={m.text} className={cn(!m.phone && "max-sm:hidden")}>
                  {i > 0 && <span className="text-muted-foreground"> · </span>}
                  {m.text}
                  {m.years && <span className="ml-1.5 font-mono text-xs text-muted-foreground tnum">{m.years}</span>}
                </span>
              ))}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {player.full_name && player.full_name !== player.name && (
                <span className="font-mono text-xs max-sm:hidden">{player.name} on the scorecard</span>
              )}
              <Badge variant="outline" className="font-mono text-[10px] uppercase">{player.capped ? "International" : "Uncapped"}</Badge>
              {player.batting_hand && <Badge variant="outline">{player.batting_hand === "L" ? "Left-hand bat" : "Right-hand bat"}</Badge>}
              {(player.bowling_type || player.bowling_style) && <Badge variant="outline">{bowlingText(player)}</Badge>}
            </div>
            </>
          }
          actions={format && (
            <Button asChild variant="outline" size="lg">
              <Link href={`/compare?a=${player.id}&format=${format}`} rel="nofollow"><ScalesIcon />Compare</Link>
            </Button>
          )}
          className="mb-0"
        />
        {available.length > 0 && (
          <FormatTabs formats={available} active={format} hrefFor={(f) => `/players/${player.id}${f === mainFormat(prof.formats) ? "" : `?format=${f}`}`} className="mt-6" />
        )}
      </div>

      {!cur ? (
        <Nothing title="No ball-by-ball record">This player has no deliveries in the Cricsheet data.</Nothing>
      ) : (
        <>
          <SectionNav items={nav} />

          <div id="overview" className="scroll-mt-8 space-y-12">
            <div>
              <Scoreboard items={board} />
              {missing && (
                <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                  {missing.what} aren&apos;t counted: our ball-by-ball source has no record of them{missing.affects && ", so figures here can differ from official ones"}.{" "}
                  <Link href="/methodology" className="underline underline-offset-4 hover:text-signal">Where the numbers come from</Link>
                </p>
              )}
            </div>
            {(notes.good.length > 0 || notes.watch.length > 0 || notes.profile.length > 0) && (
              <Section n={no()} title="Scouting notes" aside={`${FORMAT_LABEL[format!]} · career`}>
                <Scouting notes={notes} />
              </Section>
            )}
            {ranked && (
              <Section n={no()} title="Where they rank" aside={`${FORMAT_LABEL[format!]} · career`}>
                <RankList ranks={ranked} sides={sides} />
              </Section>
            )}
          </div>

          {hasImpact && (
            <Section id="impact" n={no()} title="Match impact" aside={`${FORMAT_LABEL[format!]} · career`}>
              <ImpactPanel ranks={ranked!} sides={sides} />
            </Section>
          )}

          <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1.7fr_1fr]">
            <Section id="form" n={no()} title="Season by season" aside={FORMAT_LABEL[format!]}>
              {seasons.length > 1 ? (
                <SeasonChart showBowling={bowls} initial={bowlerFirst ? "bowl" : "bat"}
                  data={seasons.map((s) => ({ season: s.season!, runs: s.runs, bat_avg: s.bat_avg,
                    bat_sr: s.bat_sr, wickets: s.wickets, bowl_econ: s.bowl_econ }))} />
              ) : <Nothing title="One season">Only one season in this format so far.</Nothing>}
            </Section>

            <Section n={no()} title="How they get out" aside={outs ? `${outs} dismissals` : undefined}>
              {dismissals.length ? (
                <ul className="space-y-3.5">
                  {dismissals.map((d, i) => (
                    <li key={d.kind}>
                      <div className="mb-1.5 flex items-baseline justify-between text-sm">
                        <span className={cn(i === 0 && "font-semibold")}>{OUT[d.kind] ?? d.kind}</span>
                        <span className="font-mono text-xs text-muted-foreground tnum">
                          {d.n} <span className="ml-1 text-foreground">{Math.round((100 * d.n) / outs)}%</span>
                        </span>
                      </div>
                      <Bar value={d.n} max={outs} tone={i === 0 ? "signal" : "muted"} />
                    </li>
                  ))}
                </ul>
              ) : <Nothing title="Never out">Not dismissed in this format.</Nothing>}
            </Section>
          </div>

          {(hasPhases || matchups.length > 0) && (
            <div id="matchups" className="scroll-mt-8 space-y-12">
          {phases.length > 0 && (
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
              {(bowlerFirst ? (["bowl", "bat"] as const) : (["bat", "bowl"] as const)).map((role) => {
                const rows = phases.filter((p) => p.role === role);
                if (!rows.length || (role === "bowl" && !bowls) || (role === "bat" && !bats)) return null;
                return (
                  <Section key={role} n={no()} title={role === "bat" ? "Batting by phase" : "Bowling by phase"} className="lg:only:col-span-2">
                    <div className="border-y">
                      <Table>
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead className={th}>Phase</TableHead>
                            <TableHead className={`${th} text-right`}>Balls</TableHead>
                            <TableHead className={`${th} text-right`}>{role === "bat" ? "Runs" : "Wkts"}</TableHead>
                            <TableHead className={`${th} text-right`}>{role === "bat" ? "SR" : "Econ"}</TableHead>
                            <TableHead className={`${th} text-right`}>Dot %</TableHead>
                            <TableHead className={`${th} text-right`}>4/6 %</TableHead>
                            <TableHead className={`${th} text-right`}>{role === "bat" ? "Balls/out" : "Balls/wkt"}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="font-mono tnum">
                          {rows.map((p) => (
                            <TableRow key={p.phase}>
                              <TableCell className="font-sans font-medium">{PHASE[p.phase]}</TableCell>
                              <TableCell className="text-right text-muted-foreground">{fmt(p.balls)}</TableCell>
                              <TableCell className="text-right">{role === "bat" ? fmt(p.runs) : fmt(p.wickets)}</TableCell>
                              <TableCell className="text-right font-semibold">{role === "bat" ? fmt(p.strike_rate, 1) : fmt(p.economy, 2)}</TableCell>
                              <TableCell className="text-right">{fmt((p.dot_pct ?? 0) * 100, 1)}</TableCell>
                              <TableCell className="text-right">{fmt(((p.four_pct ?? 0) + (p.six_pct ?? 0)) * 100, 1)}</TableCell>
                              <TableCell className="text-right">{p.wickets ? fmt(p.balls / p.wickets, 1) : "–"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </Section>
                );
              })}
            </div>
          )}

          {matchups.length > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
                {(bowlerFirst ? (["bowl", "bat"] as const) : (["bat", "bowl"] as const)).map((role) => {
                  const rows = matchups.filter((m) => m.role === role);
                  if (!rows.length || (role === "bowl" && !bowls) || (role === "bat" && !bats)) return null;
                  return (
                    <Section key={role} n={no()} title={role === "bat" ? "Against pace and spin" : "Against left- and right-handers"}
                      aside={famLabel} className="lg:only:col-span-2">
                      <MatchupTable rows={rows} />
                    </Section>
                  );
                })}
              </div>
              <p className="font-mono text-[11px] text-muted-foreground">{PAR_NOTE}</p>
            </div>
          )}

            </div>
          )}

          {splits && splits.format === format && (
            <Section id="splits" n={no()} title="Splits" aside={`${FORMAT_LABEL[format!]} · career`}>
              <SplitsPanel splits={splits} isTest={format === "Test"}
                sides={roles.filter((r) => (r === "bat" ? (cur.balls_faced ?? 0) >= 60 : bowls))} />
            </Section>
          )}

          {hasRivals && (
            <div id="rivals" className="scroll-mt-8">
          {rivals && rivals.format === format && (
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
              {(bowlerFirst ? (["bowl", "bat"] as const) : (["bat", "bowl"] as const)).map((role) => {
                const [first, second] = role === "bat"
                  ? [{ t: "Got out most by", rows: rivals.nemeses }, { t: "Scored most off", rows: rivals.feasted_on }]
                  : [{ t: "Dismissed most", rows: rivals.bunnies }, { t: "Scored most off them", rows: rivals.punished_by }];
                if ((!first.rows.length && !second.rows.length) || (role === "bowl" && !bowls) || (role === "bat" && !bats)) return null;
                return (
                  // Alone in the row (one role to show), its two lists sit side by side.
                  <Section key={role} n={no()} title={role === "bat" ? "Rivals · batting" : "Rivals · bowling"} aside="24+ balls"
                    className="group/rivals lg:only:col-span-2">
                    <div className="space-y-6 lg:group-only/rivals:grid lg:group-only/rivals:grid-cols-2 lg:group-only/rivals:gap-12 lg:group-only/rivals:space-y-0">
                      {[first, second].filter((x) => x.rows.length).map((x) => (
                        <div key={x.t}>
                          <div className="label mb-2">{x.t}</div>
                          <RivalTable rows={x.rows} side={role} format={format!} />
                        </div>
                      ))}
                    </div>
                  </Section>
                );
              })}
            </div>
          )}

            </div>
          )}

          {hasGrounds && (
            <div id="grounds" className="scroll-mt-8">
          {(batVenues.length > 0 || bowlVenues.length > 0) && (
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
              {bats && batVenues.length > 0 && (
                <Section n={no()} title="Best grounds · bat" aside="3+ innings" className="lg:only:col-span-2">
                  <VenueTable rows={batVenues} cols={["Inns", "Runs", "Avg", "SR"]} hot={1}
                    cells={(v) => [fmt(v.bat_innings), fmt(v.runs), fmt(v.bat_avg, 2), fmt(v.bat_sr, 1)]}
                    values={(v) => [v.bat_innings, v.runs, v.bat_avg, v.bat_sr]} />
                </Section>
              )}
              {bowls && bowlVenues.length > 0 && (
                <Section n={no()} title="Best grounds · ball" aside="10+ overs" className="lg:only:col-span-2">
                  <VenueTable rows={bowlVenues} cols={["Overs", "Wkts", "Econ"]} hot={1}
                    cells={(v) => [overs(v.balls_bowled), fmt(v.wickets), fmt(v.bowl_econ, 2)]}
                    values={(v) => [v.balls_bowled, v.wickets, v.bowl_econ]} />
                </Section>
              )}
            </div>
          )}
            </div>
          )}
        </>
      )}

      <Career formats={prof.formats} active={format} n={no} />
      <PopularPairs title={`Compare ${displayName(player)}`} player={player.id} />
      <ReportIssue page={`/players/${player.id}${format ? `?format=${format}` : ""}`} />
    </div>
  );
}

function VenueTable({ rows, cols, cells, values, hot }: {
  rows: VenueSplit[]; cols: string[]; cells: (r: VenueSplit) => string[];
  values: (r: VenueSplit) => (number | null)[]; hot: number;
}) {
  return (
    <SortTable
      cols={[{ label: "Ground", cell: "max-w-56 truncate font-sans" },
        ...cols.map((c, i) => ({ label: c, numeric: true, cell: i === hot ? "font-semibold" : undefined }))]}
      sorted={{ col: hot + 1, dir: "desc" }}
      rows={rows.map((r) => ({
        id: r.venue_id,
        cells: [<Link key="v" href={`/venues/${r.venue_id}`} className="font-medium hover:text-signal">{r.venue_name}</Link>, ...cells(r)],
        values: [r.venue_name, ...values(r)],
      }))}
    />
  );
}

function Career({ formats, active, n }: { formats: FormatStats[]; active?: Format; n: () => number }) {
  if (!formats.length) return null;
  const bowled = formats.filter((f) => f.balls_bowled > 0);
  const row = (f: FormatStats) => cn(f.format === active && "bg-signal-soft hover:bg-signal-soft");
  return (
    <div id="career" className="scroll-mt-8 space-y-10">
      <Section n={n()} title="Career · batting">
        <div className="border-y">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {["Format", "Mat", "Inns", "NO", "Runs", "HS", "Avg", "SR", "100", "50", "4s", "6s", "Ct", "St"].map((h, i) => (
                  <TableHead key={h} className={cn(th, i > 0 && "text-right")}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody className="font-mono tnum">
              {formats.map((f) => (
                <TableRow key={f.format} className={row(f)}>
                  <TableCell className="font-sans font-semibold">{FORMAT_LABEL[f.format]}</TableCell>
                  {[fmt(f.matches), fmt(f.bat_innings), fmt(f.not_outs), fmt(f.runs), String(f.highest ?? "–"),
                    fmt(f.bat_avg, 2), fmt(f.bat_sr, 1), String(f.hundreds), String(f.fifties), fmt(f.fours),
                    fmt(f.sixes), String(f.catches), String(f.stumpings)].map((v, i) => (
                    <TableCell key={i} className={cn("text-right", i === 3 && "font-semibold")}>{v}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>
      {bowled.length > 0 && (
        <Section n={n()} title="Career · bowling">
          <div className="border-y">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {["Format", "Inns", "Overs", "Runs", "Wkts", "Best", "Avg", "Econ", "SR", "Dot %", "5w"].map((h, i) => (
                    <TableHead key={h} className={cn(th, i > 0 && "text-right")}>{h}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody className="font-mono tnum">
                {bowled.map((f) => (
                  <TableRow key={f.format} className={row(f)}>
                    <TableCell className="font-sans font-semibold">{FORMAT_LABEL[f.format]}</TableCell>
                    {[fmt(f.bowl_innings), overs(f.balls_bowled), fmt(f.runs_conceded), fmt(f.wickets),
                      f.wickets ? f.best_bowling ?? "–" : "–", fmt(f.bowl_avg, 2), fmt(f.bowl_econ, 2),
                      fmt(f.bowl_sr, 1), fmt(f.bowl_dot_pct, 1), String(f.five_wkts)].map((v, i) => (
                      <TableCell key={i} className={cn("text-right", i === 3 && "font-semibold")}>{v}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Section>
      )}
      <p className="font-mono text-[11px] text-muted-foreground">
        Source: Cricsheet ball-by-ball records. Figures cover the matches Cricsheet holds and can sit below official career totals.
      </p>
    </div>
  );
}

/** "Right-arm fast-medium", "Slow left-arm orthodox", "Leg-spin"; else "Pace" / "Spin". */
function bowlingText(p: { bowling_type?: string | null; bowling_arm?: string | null; bowling_style: string | null }): string {
  const t = p.bowling_type;
  if (!t) return p.bowling_style === "spin" ? "Spin" : "Pace";
  if (t.startsWith("left-arm")) return t === "left-arm orthodox" ? "Slow left-arm orthodox" : "Left-arm wrist-spin";
  if (t === "off-spin" || t === "leg-spin") return t === "off-spin" ? "Off-spin" : "Leg-spin";
  return `${p.bowling_arm === "L" ? "Left" : "Right"}-arm ${t}`;
}
