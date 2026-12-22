// Auction rooms: REST to create/join, one WebSocket per room for live state.
// The server owns the clock; the browser only draws a countdown from ends_at.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, type Role } from "@/lib/api";

/** mega: empty squads, every recent IPL player; mini: a real auction replayed;
 * squads: no auction, the real squads straight into the season. */
export type Mode = "mega" | "mini" | "squads";

/** Which IPL a replay or real squads come from. Rooms saved before 2027 was added have no year: 2026. */
export type Year = 2026 | 2027;
export const DEFAULT_YEAR: Year = 2026;
export const REAL_AUCTIONS: Record<Year, { where: string; sold: number }> = {
  2026: { where: "Abu Dhabi, 16 December 2025", sold: 77 },
  2027: { where: "Goa, 16 December 2026", sold: 68 },
};

export interface PoolPlayer {
  id: string;
  name: string;
  short_name: string;
  role: Role;
  country: string | null;
  overseas: boolean;
  capped: boolean;
  spinner: boolean;
  last_team: string | null;
  last_ipl: string | null;
  ipl_matches: number | null;
  category: string;
  fair: number;
  base: number;
  rank: number;
  record?: boolean;          // false: no ball-by-ball record (stats empty)
  form: { matches: number; runs: number; bat_avg: number | null; bat_sr: number | null; wickets: number; econ: number | null };
}

export interface FranchiseView {
  id: string;
  name: string;
  bot: boolean;
  owner: string | null;
  purse: number;
  start_purse: number;
  squad: SquadEntry[];
  size: number;
  overseas: number;
  roles: Record<Role, number>;
}

export interface SquadEntry { id: string; price: number; retained?: boolean; paid?: number }

export interface LogEntry {
  player: string;
  name: string;
  result: "sold" | "unsold";
  franchise?: string;
  price?: number;
  fair?: number;
  base?: number;
  bids?: number;
}

export interface RoomState {
  type: "state";
  server_now: number;
  code: string;
  mode: Mode;
  mode_name: string;
  year?: Year | null;
  phase: "lobby" | "live" | "ended";
  speed: "normal" | "fast";
  version: number;
  accelerated: boolean;
  presented: number;
  total: number;
  round: { n: number; of: number };
  result?: Summary;
  rules: { purse_lakh: number; squad_min: number; squad_max: number; overseas_max: number;
    increments: [number | null, number][]; overseas_fee_cap: number | null };
  franchises: FranchiseView[];
  lot: null | {
    player: PoolPlayer;
    set: string;
    set_label: string;
    price: number | null;
    leader: string | null;
    ends_at: number;
    next: number;
    bids: { franchise: string; amount: number; at: number }[];
    passed: string[];
  };
  // Players are drawn at random within a set: counts only, never who is next.
  draw: { left_in_set: number; next_set: string | null; next_set_size: number };
  log: LogEntry[];
  players: Record<string, PoolPlayer>;
  you?: string | null;
  host?: boolean;
}

export interface Summary {
  franchises: { id: string; name: string; bot: boolean; owner: string | null; spent: number; purse: number;
    squad: (SquadEntry & { player: PoolPlayer })[] }[];
  sold: number;
  unsold: number;
  best_value: LogEntry[];
  year?: Year | null;
  reality?: { player: string; name: string; real_team: string; real_price: number; team: string | null; price: number | null }[];
}

/** 30 → "₹30 L", 250 → "₹2.5 cr" (money is held in lakh). */
export function money(lakh: number | null | undefined): string {
  if (lakh == null) return "–";
  return lakh >= 100 ? `₹${(lakh / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })} cr` : `₹${lakh} L`;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, { ...init, cache: "no-store", headers: { "content-type": "application/json" } });
  } catch {
    throw new Error("Can't reach the game server. Check that the API is running and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : `Request failed (${res.status})`);
  return body as T;
}

export interface Seat { code: string; token: string; franchise: string }

export const auctionApi = {
  create: (b: { nickname: string; teams: number; humans: number; speed: "normal" | "fast"; mode: Mode; year?: Year }) =>
    call<Seat>("/rooms", { method: "POST", body: JSON.stringify(b) }),
  join: (code: string, nickname: string, franchise?: string) =>
    call<Seat>(`/rooms/${encodeURIComponent(code)}/join`, { method: "POST", body: JSON.stringify({ nickname, franchise }) }),
  get: (code: string) => call<RoomState & { live: boolean; result?: Summary }>(`/rooms/${encodeURIComponent(code)}`),
};

// Your seat in a room is remembered in this browser only.
const seatKey = (code: string) => `gully11:auction:${code.toUpperCase()}`;
export function saveSeat(seat: Seat) {
  try { localStorage.setItem(seatKey(seat.code), JSON.stringify(seat)); } catch { /* storage blocked */ }
}
export function loadSeat(code: string): Seat | null {
  try { const raw = localStorage.getItem(seatKey(code)); return raw ? (JSON.parse(raw) as Seat) : null; } catch { return null; }
}

/** Live room over a WebSocket, reconnecting with backoff. ``offset`` turns the
 * server's clock into this browser's (now + offset = server now). */
export function useRoom(code: string, token: string | null, enabled: boolean) {
  const [state, setState] = useState<RoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [gone, setGone] = useState(false);
  const ws = useRef<WebSocket | null>(null);
  const offset = useRef(0);
  const meta = useRef<{ you: string | null; host: boolean }>({ you: null, host: false });

  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const url = `${API_URL.replace(/^http/, "ws")}/ws/rooms/${encodeURIComponent(code)}${token ? `?token=${encodeURIComponent(token)}` : ""}`;

    function open() {
      const sock = new WebSocket(url);
      ws.current = sock;
      sock.onopen = () => { tries = 0; setConnected(true); };
      sock.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === "state") {
          offset.current = m.server_now - Date.now() / 1000;
          if ("you" in m) meta.current = { you: m.you ?? null, host: !!m.host };
          setState({ ...m, ...meta.current });
        } else if (m.type === "you") {
          // Picked another franchise in the lobby: same seat, new team id.
          meta.current = { ...meta.current, you: m.you };
          setState((prev) => (prev ? { ...prev, you: m.you } : prev));
        } else if (m.type === "error") {
          setError(m.message);
        }
      };
      sock.onclose = (ev) => {
        setConnected(false);
        if (ev.code === 4404) { setGone(true); return; }
        if (!stop) timer = setTimeout(open, Math.min(8000, 500 * 2 ** tries++));
      };
    }
    open();
    return () => { stop = true; clearTimeout(timer); ws.current?.close(); };
  }, [code, token, enabled]);

  // The API's free host puts it to sleep after 15 minutes without a web request,
  // and messages on an open WebSocket may not count. A long auction would then
  // stall (the room is brought back from its last save, but everyone waits for
  // the server to wake). A light request every few minutes keeps it up while the
  // auction is still on.
  const ended = state?.phase === "ended";
  useEffect(() => {
    if (!enabled || ended) return;
    const id = setInterval(() => { fetch(`${API_URL}/health`, { cache: "no-store" }).catch(() => {}); }, 4 * 60_000);
    return () => clearInterval(id);
  }, [enabled, ended]);

  const send = useCallback((msg: object) => {
    setError(null);
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg));
    else setError("Reconnecting to the room…");
  }, []);

  const serverNow = useCallback(() => Date.now() / 1000 + offset.current, []);
  return { state, error, setError, connected, gone, send, serverNow };
}

export const ROLE_ORDER: Role[] = ["BAT", "WK", "AR", "BOWL"];
export const ROLE_SHORT: Record<Role, string> = { BAT: "BAT", WK: "WK", AR: "AR", BOWL: "BOWL" };
