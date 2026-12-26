# What If XI

[![CI](https://github.com/sha728/whatifxi/actions/workflows/ci.yml/badge.svg)](https://github.com/sha728/whatifxi/actions/workflows/ci.yml)
[![Live site](https://img.shields.io/badge/live-whatifxi.com-d62828)](https://whatifxi.com)

A cricket stats site and game, live at **[whatifxi.com](https://whatifxi.com)**. Look up any
player or ground, then draft an all-time XI, run an IPL auction with friends, or take a real
squad through a season. Every match is simulated ball by ball from the players' real records.

[![What If XI home page](docs/images/home.jpg)](https://whatifxi.com)

| | |
| --- | --- |
| [![A player page](docs/images/player.jpg)](https://whatifxi.com/players/ba607b88) | [![A simulated IPL match, ball by ball](docs/images/match.jpg)](https://whatifxi.com) |
| Player pages: every format, matchups, splits and form | A simulated match, replayed ball by ball |

## Highlights

- **Data pipeline.** 10M+ deliveries from [Cricsheet](https://cricsheet.org) become one row
  per ball in Parquet, are aggregated in DuckDB and loaded into PostgreSQL. A spot-check
  recounts players from the raw files, and a weekly GitHub Actions job rebuilds and retests
  the whole thing.
- **Match simulator.** Each ball is decided from the batter's and bowler's ratings (log5),
  adjusted for phase, chase and conditions. On 72 IPL 2026 matches it never saw, simulated
  first-innings totals come within 1.7% of the real ones, and boundaries and wickets within 2%.
  It picks winners only about half the time, which matches how close IPL seasons really are;
  [docs/simulator.md](docs/simulator.md) explains the validation and its limits.
- **Real-time games.** Multiplayer IPL auction rooms over WebSockets with real purse and
  squad rules and bots for empty seats, then a full season with impact players and playoffs.
- **Tested.** 163 API tests (pytest) and Playwright browser tests on desktop and phone sizes.
  Fast checks run on every pull request; the full suites run weekly against freshly rebuilt data.

<img src="docs/images/phone-draft.jpg" alt="The XI draft on a phone" width="240" align="right" />

**Stack:** Python, FastAPI, PostgreSQL, DuckDB, Next.js, React, TypeScript, Tailwind CSS,
WebSockets, Playwright, GitHub Actions. Hosted on Render (API), Aiven (PostgreSQL) and
Hostinger (web).

Full design plan: [docs/PLAN.md](docs/PLAN.md).

<br clear="right" />

## Layout

| Folder | What | Stack |
| --- | --- | --- |
| `pipeline/` | Cricsheet download → one-row-per-delivery Parquet → DuckDB aggregates → Postgres | Python, DuckDB, PyArrow |
| `api/` | REST + WebSocket API, simulator, auction engine | FastAPI |
| `web/` | Frontend | Next.js, TypeScript, Tailwind |
| `docs/` | Plan and design notes | |

## Getting started

Requires Docker, Node 22+, and [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env
docker compose up -d            # Postgres 16 (+pg_trgm) and Redis

# Data pipeline
cd pipeline
uv sync
uv run gully-pipeline download --dataset all     # ~150 MB; or: ipl / tests / odis / t20s
uv run gully-pipeline parse --dataset all        # -> data/parquet/all (~4 min)
uv run gully-pipeline build --dataset all        # -> data/gully.duckdb player tables
uv run gully-pipeline load                       # -> Postgres (drops + reloads player tables)
uv run gully-pipeline spotcheck                  # recount 10 players from raw JSON, diff vs tables
uv run gully-pipeline legends                    # rebuild reference/legends.csv (needs WIKIMEDIA_CONTACT)
uv run gully-pipeline names                      # full names + nationality from Wikidata -> reference/ (needs WIKIMEDIA_CONTACT)
uv run gully-pipeline styles                     # batting hand + bowling style from Wikipedia -> reference/ (needs a build; rebuild after)
uv run gully-pipeline simbase                    # simulator base rates -> api/src/gully_api/sim/data/
uv run gully-pipeline auction2026                 # IPL 2026 auction + retentions from Wikipedia (needs WIKIMEDIA_CONTACT)
uv run gully-pipeline auction2027                 # the same for IPL 2027, with corrections from Wisden
uv run pytest

# Nightly update (from the repo root): new matches from Cricsheet, changed rows to the live site
.\scripts\refresh-data.ps1             # refresh this PC's database only; log in pipeline/data/refresh-logs/
.\scripts\refresh-data.ps1 -SaveLink   # once: save the live database's address, encrypted
.\scripts\refresh-data.ps1 -Nightly    # update the live site now
.\scripts\refresh-data.ps1 -Register   # the same every day at 06:00 via Windows Task Scheduler (-Unregister to stop)

# API
cd ../api
uv sync
uv run uvicorn gully_api.main:app --reload       # http://localhost:8000/docs
uv run pytest                                    # player tests skip if Postgres isn't loaded
uv run python scripts/validate_sim.py --fit 2024 2025 --years 2026 2026   # simulator vs real IPL

# Web
cd ../web
npm run dev                                      # http://localhost:3001: search, player, compare, venue pages
npm run preview                                  # production build + server: much faster for just using the app
npm run e2e                                      # browser tests (Playwright) against the API and loaded Postgres
```

**End-to-end tests** (`web/e2e`) drive the real app in Chromium: every top-level page on a
desktop and a phone screen (loads, no errors, no sideways scroll), player search, an XI
draft through to a played series and its share link, the 4-per-spin and locking rules, a
Great refused in a spin, a friend chasing your XI on the same spins, and an auction room a
friend joins. They start their own API on port 8010 and a production build of the web app
on 3010 (in `.next-e2e`), so a dev server on 8000/3001 is left alone; if something is
already on 8010/3010 they reuse it. First time only: `npx playwright install chromium`.

**Nationality.** A player's country is the side they played internationals for in
Cricsheet. Where there's none (uncapped players, and Afghanistan, which Cricsheet
has no men's matches for), it falls back to, in order: hand-checked fixes in
`pipeline/reference/nationality_fixes.csv`; Wikidata's country for sport, then
citizenship, as a cricket team name (`gully-pipeline names`); and India for anyone
who has played the Syed Mushtaq Ali Trophy. About 1,900 of 10,252 players, mostly
lower-profile county and associate players, still have none.


Dev mode compiles each page on first visit and doesn't cache, so it's slow to click
around in; `npm run preview` serves pages in tens of milliseconds. The web app calls the
API at `http://127.0.0.1:8000` (override with `NEXT_PUBLIC_API_URL`): on Windows,
`localhost` tries IPv6 first and every call waits ~0.2 s before falling back to the
IPv4 address Uvicorn listens on.

## Deploying

The dev site runs on Vercel (web), Render (API) and Aiven (Postgres), all on free plans, plus Hostinger (web): see [docs/deploy.md](docs/deploy.md).

## CI

- **CI** (`.github/workflows/ci.yml`, every PR and push to `main`): pipeline tests, API +
  simulator tests (database tests skip), web type check, lint and production build. No
  data downloads, so it stays fast.
- **Integration** (`.github/workflows/integration.yml`, weekly and on demand): runs the
  whole pipeline into a Postgres service, then the API tests with `REQUIRE_DB=1` (missing
  data fails instead of skipping), the end-to-end browser tests (report uploaded on
  failure) and an informational simulator check against the latest IPL season.
  - cricsheet.org challenges CI servers, so the workflow reads the newest `data-YYYY-MM-DD`
    [release](https://github.com/sha728/whatifxi/releases) of this repo: the same two
    Cricsheet files, published from a normal machine.
  - To refresh it, run `gully-pipeline download --dataset all` then `gully-pipeline snapshot`.

Work happens on feature branches merged into `main` through pull requests.

## Data credits

Match data from [Cricsheet](https://cricsheet.org/), licensed under the [Open Data Commons Attribution License](https://cricsheet.org/licensing/). Full player names from Wikidata (CC0). Pre-2001 legends' career figures and player batting/bowling styles from Wikipedia (CC BY-SA 4.0); each row of `pipeline/reference/legends.csv` links the exact article revision it was read from.
