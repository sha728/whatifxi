"""What the site's sitemap lists: player pages with enough cricket behind them to be
worth a search result, every ground, and the comparisons people look for."""

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from .db import get_conn
from .popular import Pair, popular_pairs

router = APIRouter(prefix="/sitemap", tags=["sitemap"])

# Fewer matches than this makes a thin page; those players stay reachable by links
# and search on the site, they just aren't put forward to search engines.
MIN_MATCHES = 10


class SitemapPlayer(BaseModel):
    id: str
    last_year: int | None


class Sitemap(BaseModel):
    players: list[SitemapPlayer]
    venues: list[str]
    comparisons: list[Pair]


@router.get("", response_model=Sitemap)
def sitemap(conn=Depends(get_conn)) -> Sitemap:
    players = conn.execute(
        "SELECT id, era_end AS last_year FROM players WHERE matches >= %s ORDER BY matches DESC",
        (MIN_MATCHES,)).fetchall()
    venues = conn.execute("SELECT id FROM venues ORDER BY matches DESC").fetchall()
    return Sitemap(players=[SitemapPlayer(**p) for p in players], venues=[v["id"] for v in venues],
                   comparisons=popular_pairs(conn))
