import argparse
import time

from .aggregate import build
from .download import DATASETS, download_dataset, download_register, download_snapshot
from .parse import iter_zip_matches, write_parquet
from .paths import DB_PATH, PARQUET_DIR, RAW_DIR


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="gully-pipeline")
    sub = p.add_subparsers(dest="cmd", required=True)

    d = sub.add_parser("download", help="Download a Cricsheet archive and the people register")
    d.add_argument("--dataset", choices=DATASETS, default="all")
    d.add_argument("--source", choices=["cricsheet", "snapshot"], default="cricsheet",
                   help="snapshot: newest data-* GitHub Release of --repo (for CI)")
    d.add_argument("--repo", default="sha728/whatifxi", help="owner/name for --source snapshot")

    sn = sub.add_parser("snapshot", help="Publish downloaded Cricsheet files as a GitHub Release (for CI)")
    sn.add_argument("--repo", default="sha728/whatifxi")

    s = sub.add_parser("parse", help="Parse a downloaded archive into Parquet")
    s.add_argument("--dataset", choices=DATASETS, default="all")
    s.add_argument("--gender", default="any", help="male / female / any (women's cricket has its own formats)")

    b = sub.add_parser("build", help="Build player tables in DuckDB from parsed Parquet")
    b.add_argument("--dataset", choices=DATASETS, default="all")

    sub.add_parser("load", help="Load the DuckDB player tables into Postgres")

    sc = sub.add_parser("spotcheck", help="Recount players from raw JSON and compare with tables")
    sc.add_argument("names", nargs="*", help="Cricsheet unique names (default: 10 preset players)")

    sub.add_parser("legends", help="Rebuild reference/legends.csv from Wikipedia infoboxes")
    for name, what in (("simbase", "base_rates.json from parsed data"),
                       ("simwickets", "set_and_dismissals.json (getting set, wicket kinds)")):
        sm = sub.add_parser(name, help=f"Write the simulator's {what}")
        sm.add_argument("--women", action="store_true", help="only the women's part, leaving the men's as it is")
    sub.add_parser("names", help="Fetch full names + Wikipedia titles from Wikidata")
    sub.add_parser("portraits", help="Player photos from Wikimedia Commons (free licences only), with credits")
    sub.add_parser("auction2026", help="IPL 2026 auction + retentions from Wikipedia (mini mode)")
    sub.add_parser("auction2027", help="The same for the IPL 2027 auction")
    sub.add_parser("auction-history", help="Who was sold for how much at the 2024 and 2025 auctions (Wikipedia)")
    sub.add_parser("captains", help="Captaincy records from Wikipedia (Test/ODI/T20I/IPL)")
    sub.add_parser("styles", help="Batting hand + bowling style from Wikipedia infoboxes (needs a build)")

    args = p.parse_args(argv)

    if args.cmd == "portraits":
        from .load import database_url, load_portraits
        from .portraits import PORTRAITS_CSV, fetch_portraits
        res = fetch_portraits()
        print(f"{res['free']:,} freely licensed of {res['with_image']:,} with a photo -> {PORTRAITS_CSV}")
        print(f"{load_portraits(database_url()):,} matched to players in Postgres")
        return
    if args.cmd == "captains":
        from collections import Counter
        from .captains import OUT, build as build_captains
        res = build_captains()
        rows = res["rows"]
        print(f"{len(rows)} captain-format rows -> {OUT}")
        print("  per format:", dict(Counter(r["format"] for r in rows)))
        print("  matched to a player id:", dict(Counter(r["format"] for r in rows if r["player_id"])))
        print("  matched to a legend:", dict(Counter(r["format"] for r in rows if r["legend_id"])))
        for r in res["dropped"]:
            print(f"  dropped (results exceed matches): {r['format']} {r['name']} {r['matches']} "
                  f"W{r['won']} L{r['lost']} T{r['tied']} D{r['drawn']} NR{r['nr']}")
        return

    if args.cmd == "auction-history":
        from collections import Counter
        from .auction_wiki import HISTORY_CSV, build_history
        res = build_history()
        print(f"{len(res['rows'])} sales -> {HISTORY_CSV}: {dict(Counter(r['year'] for r in res['rows']))}")
        if res["missing"]:
            print(f"  not matched to a player id ({len(res['missing'])}): {res['missing']}")
        return

    if args.cmd in ("auction2026", "auction2027"):
        from collections import Counter
        from .auction_wiki import build as build_auction
        res = build_auction(int(args.cmd[-4:]))
        print(f"{len(res['retained'])} retained -> {res['retained_csv']}")
        print(f"{len(res['sold'])} sold -> {res['auction_csv']} (revision {res['revid']})")
        print("  per team retained:", dict(Counter(r["team"] for r in res["retained"])))
        print("  per team bought:", dict(Counter(r["team"] for r in res["sold"])))
        if res["missing"]:
            print(f"  not matched to a player id ({len(res['missing'])}): {res['missing']}")
        return

    if args.cmd == "styles":
        from .styles import STYLES_CSV, fetch_styles
        if not DB_PATH.exists():
            p.error(f"{DB_PATH} not found; run `build` first")
        res = fetch_styles(DB_PATH)
        print(f"{res['with_styles']:,} players from {res['articles']:,} articles -> {STYLES_CSV}")
        print(f"  batting hand: {res['batting_hand']:,} · bowling type: {res['bowling_type']:,}")
        return

    if args.cmd == "names":
        from .wikidata import NAMES_CSV, fetch_names
        print(f"{fetch_names():,} players -> {NAMES_CSV}")
        return

    if args.cmd == "simbase":
        from .simbase import OUT_PATH, build_simbase, build_womens_simbase
        t0 = time.perf_counter()
        res = (build_womens_simbase if args.women else build_simbase)(PARQUET_DIR / "all", DB_PATH)
        for name, env in res["envs"].items():
            fi = env["first_innings"]
            print(f"{name:11} first innings n={fi['innings']:5} mean={fi['mean']:6} "
                  f"sd={fi['sd']:5} wkts={fi['mean_wickets']}")
        print(f"-> {OUT_PATH} ({time.perf_counter() - t0:.1f}s)")
        return

    if args.cmd == "simwickets":
        from .simwickets import OUT_PATH as WK_PATH
        from .simwickets import build_simwickets, build_womens_simwickets
        t0 = time.perf_counter()
        res = (build_womens_simwickets if args.women else build_simwickets)(PARQUET_DIR / "all", DB_PATH)
        for fam, cur in res["set"].items():
            for phase, fs in cur["factors"].items():
                print(f"{fam:5} {phase:7} getting set, W / 6 by balls faced: "
                      + " ".join(f"{f[0]:.2f}/{f[6]:.2f}" for f in fs))
        print(f"-> {WK_PATH} ({time.perf_counter() - t0:.1f}s)")
        return

    if args.cmd == "legends":
        from .legends import LEGENDS_CSV, build_legends
        rows = build_legends()
        players = {r["name"] for r in rows}
        print(f"{len(players)} players, {len(rows)} player-format rows -> {LEGENDS_CSV}")
        for col in ("role", "batting_hand", "bowling_type", "format_end"):
            missing = sorted({r["name"] for r in rows if r[col] is None})
            if missing:
                print(f"  missing {col}: {missing}")
        return

    if args.cmd == "spotcheck":
        from .spotcheck import DEFAULT_PLAYERS, run
        t0 = time.perf_counter()
        rows = run(RAW_DIR / DATASETS["all"], DB_PATH, args.names or DEFAULT_PLAYERS)
        bad = [r for r in rows if r["table"] != r["raw"]]
        pairs = {(r["player"], r["format"]) for r in rows}
        print(f"{len(pairs)} player-formats, {len(rows)} values checked "
              f"({time.perf_counter() - t0:.0f}s)")
        for r in bad:
            print(f"  MISMATCH {r['player']:16} {r['format']:5} {r['field']:14} "
                  f"table={r['table']} raw={r['raw']}")
        print("OK: all match" if not bad else f"{len(bad)} mismatches")
        raise SystemExit(1 if bad else 0)

    if args.cmd == "load":
        from .load import database_url, load
        if not DB_PATH.exists():
            p.error(f"{DB_PATH} not found; run `build` first")
        t0 = time.perf_counter()
        for table, n in load(DB_PATH, database_url()).items():
            print(f"{table:22} {n:>10,}")
        print(f"-> Postgres ({time.perf_counter() - t0:.1f}s)")
        return

    if args.cmd == "build":
        src = PARQUET_DIR / args.dataset
        if not (src / "deliveries.parquet").exists():
            p.error(f"{src} has no Parquet; run `parse --dataset {args.dataset}` first")
        t0 = time.perf_counter()
        counts = build(src, RAW_DIR / "people.csv", DB_PATH)
        for table, n in counts.items():
            print(f"{table:22} {n:>10,}")
        print(f"-> {DB_PATH} ({time.perf_counter() - t0:.1f}s)")
        return

    if args.cmd == "download" and args.source == "snapshot":
        if args.dataset != "all":
            p.error("snapshots hold the full dataset; use --dataset all")
        tag, paths = download_snapshot(args.repo)
        print(f"Snapshot {tag} from {args.repo}")
        for path in paths:
            print("  ->", path)
    elif args.cmd == "download":
        print("Downloading", DATASETS[args.dataset], "...")
        print("  ->", download_dataset(args.dataset))
        print("  ->", download_register())
    elif args.cmd == "snapshot":
        from .snapshot import publish
        print("Published", publish(args.repo))
    elif args.cmd == "parse":
        zip_path = RAW_DIR / DATASETS[args.dataset]
        if not zip_path.exists():
            p.error(f"{zip_path} not found; run `download --dataset {args.dataset}` first")
        out = PARQUET_DIR / args.dataset
        t0 = time.perf_counter()
        gender = None if args.gender == "any" else args.gender
        n_m, n_d = write_parquet(iter_zip_matches(zip_path), out, gender=gender)
        print(f"{n_m:,} matches, {n_d:,} deliveries -> {out} "
              f"({time.perf_counter() - t0:.1f}s)")


if __name__ == "__main__":
    main()
