/**
 * The reader's public games on Lichess and Chess.com, as their open APIs give
 * them (/echecs/#importer, components/play/ChessImport.tsx): the pure part.
 * The requests go from the browser to the site (lib/client/chess-sites.ts),
 * our server never sees the name. A game becomes a GameRecord only when it is
 * picked: reading three hundred PGN for a count would be a waste.
 */
import { Chess } from "chess.js";
import { START } from "./chess-play";
import { GAME_ID, type GameRecord } from "./chess-records";
import { readPgn } from "./chess-review";

export const SITES = ["lichess", "chesscom"] as const;
export type Site = (typeof SITES)[number];
export const SITE_NAME: Record<Site, string> = { lichess: "Lichess", chesscom: "Chess.com" };

/** Longest first: the games where the mistakes say the most. */
export const SPEEDS = ["long", "rapid", "blitz", "bullet"] as const;
export type Speed = (typeof SPEEDS)[number];

export interface RemoteGame {
  /** Same game, same id: it is never added twice. */
  id: string;
  site: Site;
  /** When it ended, in seconds. */
  t: number;
  speed: Speed;
  white: string;
  black: string;
  white1: 0 | 0.5 | 1;
  /** Moves in SAN (Lichess), or the whole PGN (Chess.com). */
  moves?: string;
  pgn?: string;
}

export const PLAYER = /^[A-Za-z0-9][\w-]{1,29}$/;
/** What is asked for at once, and what can be added at once. */
export const FETCH_MAX = 300;
export const ADD_MAX = 100;

const SPEED_OF: Record<string, Speed> = {
  ultraBullet: "bullet",
  bullet: "bullet",
  blitz: "blitz",
  rapid: "rapid",
  classical: "long",
  correspondence: "long",
  daily: "long",
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Lichess ids tell capitals apart, a GameRecord id doesn't. */
const hex = (s: string) => [...s].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");

/** One line of Lichess's ndjson; null for a variant, or a game not played out. */
export function fromLichess(v: unknown): RemoteGame | null {
  if (!isObj(v) || v.variant !== "standard" || !/^\w{8}$/.test(str(v.id))) return null;
  const moves = str(v.moves).trim();
  const speed = SPEED_OF[str(v.speed)];
  if (!speed || moves.split(" ").length < 4) return null;
  if (["created", "started", "aborted", "noStart", "unknownFinish"].includes(str(v.status))) return null;
  const at = v.lastMoveAt ?? v.createdAt;
  if (typeof at !== "number") return null;
  const players = isObj(v.players) ? v.players : {};
  const name = (side: string) => {
    const p = players[side];
    return isObj(p) && isObj(p.user) ? str(p.user.name).slice(0, 60) : isObj(p) && typeof p.aiLevel === "number" ? `Stockfish ${p.aiLevel}` : "";
  };
  return {
    id: `li${hex(str(v.id))}`,
    site: "lichess",
    t: Math.round(at / 1000),
    speed,
    white: name("white"),
    black: name("black"),
    white1: v.winner === "white" ? 1 : v.winner === "black" ? 0 : 0.5,
    moves,
  };
}

/** The games of one of Chess.com's monthly archives, latest first. */
export function fromChessCom(v: unknown): RemoteGame[] {
  const out: RemoteGame[] = [];
  for (const g of isObj(v) && Array.isArray(v.games) ? v.games : []) {
    if (!isObj(g) || g.rules !== "chess" || !isObj(g.white) || !isObj(g.black)) continue;
    const m = /\/game\/([a-z])[a-z]*\/(\d{1,20})$/.exec(str(g.url));
    const speed = SPEED_OF[str(g.time_class)];
    if (!m || !speed || typeof g.end_time !== "number" || !str(g.pgn)) continue;
    const id = `c${m[1]}${m[2]}`;
    if (!GAME_ID.test(id)) continue;
    out.push({
      id,
      site: "chesscom",
      t: g.end_time,
      speed,
      white: str(g.white.username).slice(0, 60),
      black: str(g.black.username).slice(0, 60),
      white1: g.white.result === "win" ? 1 : g.black.result === "win" ? 0 : 0.5,
      pgn: str(g.pgn),
    });
  }
  return out.sort((a, b) => b.t - a.t);
}

/** The months to read, latest first, from the list of archives. */
export const monthsOf = (v: unknown): string[] =>
  (isObj(v) && Array.isArray(v.archives) ? v.archives : [])
    .filter((u): u is string => typeof u === "string" && /^https:\/\/api\.chess\.com\/pub\/player\/[\w-]+\/games\/\d{4}\/\d{2}$/.test(u))
    .reverse();

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A picked game as the reader's own; null when they aren't in it, or when
 *  its moves can't be played. */
export function toRecord(g: RemoteGame, me: string): GameRecord | null {
  const color = same(g.white, me) ? "w" : same(g.black, me) ? "b" : null;
  if (!color) return null;
  let start = START;
  let sans: string[] = [];
  if (g.pgn) {
    const r = readPgn(g.pgn, 1).games[0];
    if (!r) return null;
    start = r.start;
    sans = r.sans;
  } else {
    try {
      const c = new Chess();
      for (const m of (g.moves ?? "").split(" ")) c.move(m);
      sans = c.history();
    } catch {
      return null;
    }
  }
  if (sans.length < 4 || sans.length > 600) return null;
  const opp = color === "w" ? g.black : g.white;
  return {
    id: g.id,
    t: g.t,
    level: null,
    ...(opp ? { opp } : {}),
    src: g.site,
    color,
    score: (color === "w" ? g.white1 : 1 - g.white1) as 0 | 0.5 | 1,
    end: "chessGames.imported",
    start,
    sans,
    elo: null,
    d: null,
  };
}

export interface Pick {
  /** Days back, null for all of them. */
  days: number | null;
  speeds: Speed[];
}
/** What a choice adds: not the games already here, nor those deleted. */
export const picked = (games: readonly RemoteGame[], p: Pick, known: ReadonlySet<string>, now: number): RemoteGame[] =>
  games.filter((g) => !known.has(g.id) && (p.days === null || g.t > now - p.days * 86_400) && p.speeds.includes(g.speed)).slice(0, ADD_MAX);

/** What this device keeps of it. */
export const SITE_KEY = "gkChessSite";
export interface Follow {
  site: Site;
  name: string;
  speeds: Speed[];
  /** Add the next ones on each visit. */
  auto: boolean;
  /** End of the last game seen, and when we last looked, in seconds. */
  last: number;
  at: number;
}
export function parseFollow(raw: string | null): Follow | null {
  try {
    const o = raw ? (JSON.parse(raw) as Follow) : null;
    if (!o || !SITES.includes(o.site) || !PLAYER.test(o.name) || !Array.isArray(o.speeds)) return null;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
    return { site: o.site, name: o.name, speeds: SPEEDS.filter((s) => o.speeds.includes(s)), auto: o.auto === true, last: n(o.last), at: n(o.at) };
  } catch {
    return null;
  }
}
