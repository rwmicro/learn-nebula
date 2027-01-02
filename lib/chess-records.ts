/**
 * What this browser keeps of the reader's chess: the rating in games
 * (`gkChessElo`), the training in problems (`gkChessTrain`) and the positions
 * played out (`gkChessPos`), with the merge rules for the account sync. Apart from lib/chess-play.ts and
 * lib/chess-train.ts because lib/progress-transfer.ts imports it, which every
 * page loads (the command palette): nothing here may import chess.js.
 */

import { addDays } from "./srs";

// ---------------------------------------------------------------------------
// The rating in games
// ---------------------------------------------------------------------------

export const ELO_KEY = "gkChessElo";
export const START_ELO = 800;

export interface EloRecord {
  elo: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** The rating after each of the last games, oldest first (at most
   *  HIST_MAX): the line on the setup screen. Older records have none. */
  hist: number[];
}

export const HIST_MAX = 30;

export function parseElo(raw: string | null): EloRecord {
  const base: EloRecord = {
    elo: START_ELO,
    games: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    hist: [],
  };
  try {
    const o = raw ? (JSON.parse(raw) as Partial<EloRecord>) : null;
    if (!o || typeof o !== "object") return base;
    const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : d);
    return {
      elo: Math.min(3200, Math.max(100, n(o.elo, START_ELO))),
      games: n(o.games, 0),
      wins: n(o.wins, 0),
      draws: n(o.draws, 0),
      losses: n(o.losses, 0),
      hist: Array.isArray(o.hist)
        ? o.hist
            .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
            .map((v) => Math.min(3200, Math.max(100, Math.round(v))))
            .slice(-HIST_MAX)
        : [],
    };
  } catch {
    return base;
  }
}

// ---------------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------------

/** The tactical motifs a problem is filed under. */
export const MOTIFS = [
  "fork",
  "pin",
  "mateIn1",
  "mateIn2",
  "skewer",
  "sacrifice",
  "discoveredAttack",
  "hangingPiece",
] as const;
export type Motif = (typeof MOTIFS)[number];
export const isMotif = (v: unknown): v is Motif => (MOTIFS as readonly unknown[]).includes(v);

export const TRAIN_KEY = "gkChessTrain";
export const TRAIN_START = 900;
const LOG_MAX = 400;
const DAYS_MAX = 400;
export const SERIES = 10;

/** 0: missed; 1: found alone; 2: found with a hint (no points either way). */
export type Outcome = 0 | 1 | 2;

export interface Attempt {
  /** When it was answered, in milliseconds. */
  t: number;
  id: string;
  m: Motif;
  /** The problem's rating. */
  r: number;
  ok: Outcome;
  /** Time taken, in milliseconds. */
  ms: number;
}

export interface MotifRecord {
  elo: number;
  /** Rated problems, and how many were solved in all. */
  n: number;
  ok: number;
}

export interface Series {
  /** Day it was drawn, "YYYY-MM-DD". */
  d: string;
  ids: string[];
  /** Rating of each, which tells the file it is in. */
  r: number[];
  res: Outcome[];
}

export interface Train {
  v: 1;
  elo: number;
  n: number;
  hist: number[];
  motifs: Partial<Record<Motif, MotifRecord>>;
  log: Attempt[];
  /** Problems tried and found, per day. */
  days: Record<string, [number, number]>;
  day: Series | null;
  /** Most problems solved in three minutes. */
  rush: number;
}

export function emptyTrain(): Train {
  return { v: 1, elo: TRAIN_START, n: 0, hist: [], motifs: {}, log: [], days: {}, day: null, rush: 0 };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
const isOutcome = (v: unknown): v is Outcome => v === 0 || v === 1 || v === 2;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function lastDays(days: Record<string, [number, number]>): Record<string, [number, number]> {
  return Object.fromEntries(
    Object.entries(days)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-DAYS_MAX),
  );
}

/** A stored record, with anything malformed dropped. */
export function parseTrain(raw: string | null): Train {
  const base = emptyTrain();
  let o: unknown;
  try {
    o = raw ? JSON.parse(raw) : null;
  } catch {
    return base;
  }
  if (!isObj(o) || o.v !== 1) return base;
  const motifs: Train["motifs"] = {};
  if (isObj(o.motifs))
    for (const m of MOTIFS) {
      const e = o.motifs[m];
      if (isObj(e))
        motifs[m] = { elo: num(e.elo, 400, 3000, TRAIN_START), n: num(e.n, 0, 1e6, 0), ok: num(e.ok, 0, 1e6, 0) };
    }
  const log = (Array.isArray(o.log) ? o.log : [])
    .filter(isObj)
    .filter((e) => typeof e.t === "number" && typeof e.id === "string" && isMotif(e.m) && isOutcome(e.ok))
    .map(
      (e): Attempt => ({
        t: num(e.t, 0, 1e14, 0),
        id: (e.id as string).slice(0, 12),
        m: e.m as Motif,
        r: num(e.r, 0, 4000, TRAIN_START),
        ok: e.ok as Outcome,
        ms: num(e.ms, 0, 3_600_000, 0),
      }),
    )
    .slice(-LOG_MAX);
  const days: Train["days"] = {};
  if (isObj(o.days))
    for (const [d, v] of Object.entries(o.days))
      if (DAY.test(d) && Array.isArray(v)) days[d] = [num(v[0], 0, 9999, 0), num(v[1], 0, 9999, 0)];
  return {
    v: 1,
    elo: num(o.elo, 400, 3000, TRAIN_START),
    n: num(o.n, 0, 1e6, 0),
    hist: (Array.isArray(o.hist) ? o.hist : []).filter((v) => typeof v === "number").map((v) => num(v, 400, 3000, TRAIN_START)).slice(-HIST_MAX),
    motifs,
    log,
    days: lastDays(days),
    day: parseSeries(o.day),
    rush: num(o.rush, 0, 999, 0),
  };
}

function parseSeries(v: unknown): Series | null {
  if (!isObj(v) || typeof v.d !== "string" || !DAY.test(v.d)) return null;
  const { ids, r, res } = v;
  if (!Array.isArray(ids) || !Array.isArray(r) || !Array.isArray(res)) return null;
  if (!ids.length || ids.length > 50 || r.length !== ids.length || res.length > ids.length) return null;
  if (!ids.every((x) => typeof x === "string") || !r.every((x) => typeof x === "number") || !res.every(isOutcome))
    return null;
  return { d: v.d, ids, r, res };
}

export const isEmptyTrain = (t: Train): boolean => !t.log.length && !t.n && !t.day && !t.rush;

/** The usual Elo update against the problem's rating; a hint changes nothing. */
function rate(elo: number, n: number, rating: number, ok: Outcome): number {
  if (ok === 2) return elo;
  const expected = 1 / (1 + 10 ** ((rating - elo) / 400));
  return Math.min(3000, Math.max(400, Math.round(elo + (n < 20 ? 40 : 20) * (ok - expected))));
}

/** Records one answer. `rated: false` (the three-minute race, a problem
 *  given again) leaves the levels alone. */
export function record(t: Train, a: Attempt, day: string, rated = true): Train {
  const [n, ok] = t.days[day] ?? [0, 0];
  const out: Train = {
    ...t,
    log: [...t.log, a].slice(-LOG_MAX),
    days: lastDays({ ...t.days, [day]: [n + 1, ok + (a.ok ? 1 : 0)] }),
  };
  const m = t.motifs[a.m] ?? { elo: t.elo, n: 0, ok: 0 };
  const counts = rated && a.ok !== 2;
  out.motifs = {
    ...t.motifs,
    [a.m]: {
      elo: counts ? rate(m.elo, m.n, a.r, a.ok) : m.elo,
      n: m.n + (counts ? 1 : 0),
      ok: m.ok + (a.ok ? 1 : 0),
    },
  };
  if (counts) {
    out.elo = rate(t.elo, t.n, a.r, a.ok);
    out.n = t.n + 1;
    out.hist = [...(t.hist.length ? t.hist : [t.elo]), out.elo].slice(-HIST_MAX);
  }
  return out;
}

/** Two devices' records as one: attempts and days together, the levels of
 *  the side that answered last. */
export function mergeTrain(a: Train, b: Train): Train {
  const lastOf = (t: Train) => t.log.at(-1)?.t ?? 0;
  const [older, newer] = lastOf(b) > lastOf(a) ? [a, b] : [b, a];
  const seen = new Map<string, Attempt>();
  for (const e of [...older.log, ...newer.log]) seen.set(`${e.t} ${e.id}`, e);
  const days = { ...older.days };
  for (const [d, [n, ok]] of Object.entries(newer.days)) {
    const o = days[d] ?? [0, 0];
    days[d] = [Math.max(n, o[0]), Math.max(ok, o[1])];
  }
  const motifs: Train["motifs"] = { ...older.motifs, ...newer.motifs };
  for (const m of MOTIFS) {
    const o = older.motifs[m];
    const w = newer.motifs[m];
    if (o && w && o.n > w.n) motifs[m] = { ...o, ok: Math.max(o.ok, w.ok) };
  }
  let day = newer.day ?? older.day;
  if (older.day && newer.day) {
    if (older.day.d > newer.day.d) day = older.day;
    else if (older.day.d === newer.day.d && older.day.res.length > newer.day.res.length) day = older.day;
  }
  return {
    v: 1,
    elo: newer.elo,
    n: Math.max(older.n, newer.n),
    hist: newer.hist.length ? newer.hist : older.hist,
    motifs,
    log: [...seen.values()].sort((x, y) => x.t - y.t).slice(-LOG_MAX),
    days: lastDays(days),
    day,
    rush: Math.max(older.rush, newer.rush),
  };
}

export const seenIds = (t: Train): Set<string> => new Set(t.log.map((e) => e.id));

/** Problems whose last answer was a miss, latest first. */
export function missed(t: Train): Attempt[] {
  const last = new Map<string, Attempt>();
  for (const e of t.log) last.set(e.id, e);
  return [...last.values()].filter((e) => e.ok === 0).sort((a, b) => b.t - a.t);
}

// ---------------------------------------------------------------------------
// What the tab shows
// ---------------------------------------------------------------------------

/** Days in a row with a problem, today's still to come included. */
export function streak(t: Train, today: string): number {
  let d = t.days[today]?.[0] ? today : addDays(today, -1);
  let n = 0;
  while (t.days[d]?.[0]) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

const WINDOW = 30 * 86_400_000;
const pct = (a: readonly Attempt[]) => (a.length ? Math.round((100 * a.filter((e) => e.ok).length) / a.length) : null);

export interface MotifRow {
  motif: Motif;
  /** Share found over 30 days, null with no attempt in them. */
  pct: number | null;
  /** The later half of those attempts against the earlier one. */
  trend: "up" | "down" | "flat" | null;
  solved: number;
  /** Level in this motif, null before a rated problem. */
  level: number | null;
}

/** The figures of the tab: found over 30 days, average time, each motif. */
export function summary(t: Train, now: number): { pct: number | null; ms: number | null; rows: MotifRow[] } {
  const recent = t.log.filter((e) => e.t > now - WINDOW);
  const timed = recent.filter((e) => e.ok && e.ms > 0);
  return {
    pct: pct(recent),
    ms: timed.length ? Math.round(timed.reduce((s, e) => s + e.ms, 0) / timed.length) : null,
    rows: MOTIFS.map((motif) => {
      const own = recent.filter((e) => e.m === motif);
      let trend: MotifRow["trend"] = null;
      if (own.length >= 6) {
        const half = Math.floor(own.length / 2);
        const d = pct(own.slice(half))! - pct(own.slice(0, half))!;
        trend = d >= 10 ? "up" : d <= -10 ? "down" : "flat";
      }
      const r = t.motifs[motif];
      return { motif, pct: pct(own), trend, solved: r?.ok ?? 0, level: r?.n ? r.elo : null };
    }),
  };
}

/** "0:17", "2:05". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// The positions played out (lib/chess-positions.ts)
// ---------------------------------------------------------------------------

export const POSITIONS_KEY = "gkChessPos";

export interface PositionRecord {
  /** Times started, and won (or held). */
  tries: number;
  wins: number;
  /** Won at least once with no hint and no take-back. */
  alone: boolean;
  /** Fewest moves of a win; null before the first. */
  best: number | null;
}
/** By position id. */
export type PositionRecords = Record<string, PositionRecord>;

export function parsePositions(raw: string | null): PositionRecords {
  let o: unknown;
  try {
    o = raw ? JSON.parse(raw) : null;
  } catch {
    return {};
  }
  if (!isObj(o)) return {};
  const out: PositionRecords = {};
  for (const [id, e] of Object.entries(o)) {
    if (!/^[a-z]{1,20}$/.test(id) || !isObj(e)) continue;
    const wins = num(e.wins, 0, 1e6, 0);
    const tries = Math.max(wins, num(e.tries, 0, 1e6, 0));
    if (!tries) continue;
    out[id] = { tries, wins, alone: wins > 0 && e.alone === true, best: wins ? num(e.best, 1, 500, 500) : null };
  }
  return out;
}

export function mergePositions(a: PositionRecords, b: PositionRecords): PositionRecords {
  const out = { ...a };
  for (const [id, y] of Object.entries(b)) {
    const x = out[id];
    out[id] = x
      ? {
          tries: Math.max(x.tries, y.tries),
          wins: Math.max(x.wins, y.wins),
          alone: x.alone || y.alone,
          best: x.best === null ? y.best : y.best === null ? x.best : Math.min(x.best, y.best),
        }
      : y;
  }
  return out;
}

const NO_RECORD: PositionRecord = { tries: 0, wins: 0, alone: false, best: null };

export function startPosition(all: PositionRecords, id: string): PositionRecords {
  const r = all[id] ?? NO_RECORD;
  return { ...all, [id]: { ...r, tries: r.tries + 1 } };
}

export function winPosition(all: PositionRecords, id: string, moves: number, alone: boolean): PositionRecords {
  const r = all[id] ?? NO_RECORD;
  const wins = r.wins + 1;
  return {
    ...all,
    [id]: { tries: Math.max(r.tries, wins), wins, alone: r.alone || alone, best: Math.min(r.best ?? Infinity, moves) },
  };
}

// ---------------------------------------------------------------------------
// The games played and imported (lib/chess-review.ts reads them)
// ---------------------------------------------------------------------------

export const GAMES_KEY = "gkChessGames";
export const GAMES_MAX = 400;
const GONE_MAX = 200;
const PLIES_MAX = 600;

/** What an analysis found, beside the raw scores: kept so the list never
 *  replays a hundred games to show an accuracy. */
export interface GameSummary {
  /** Accuracy of the reader and of the opponent, 0–100. */
  acc: [number, number];
  /** The reader's mistakes: ply of the move, and the note it points to. */
  errs: [number, string][];
}

export interface GameRecord {
  id: string;
  /** When it ended, in seconds. */
  t: number;
  /** The bot's level id; null for a friend's game or an imported one. */
  level: string | null;
  /** The opponent's name, when it isn't the bot. */
  opp?: string;
  /** Where it was played, when it came from there (lib/chess-sites.ts). */
  src?: "lichess" | "chesscom";
  color: "w" | "b";
  score: 0 | 0.5 | 1;
  /** Message key of how it ended ("chess.wonMate"), "" when unknown. */
  end: string;
  start: string;
  sans: string[];
  /** The rating after the game and its change; null when unrated. */
  elo: number | null;
  d: number | null;
  note?: string;
  /** White's score after each ply (index 0: the start), in centipawns. */
  curve?: number[];
  /** The best move at each ply, in UCI, "-" where there is none. */
  best?: string;
  sum?: GameSummary;
  /** Plies of the mistakes found again since. */
  redo?: number[];
}

export interface Games {
  v: 1;
  /** Latest first. */
  games: GameRecord[];
  /** Ids of deleted games: another device must not bring them back. */
  gone: string[];
}

export const GAME_ID = /^[a-z0-9]{4,24}$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const plies = (v: unknown, n: number): number[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is number => Number.isInteger(x) && x >= 0 && x < n))].sort((a, b) => a - b) : [];

function parseGame(v: unknown): GameRecord | null {
  if (!isObj(v) || typeof v.id !== "string" || !GAME_ID.test(v.id)) return null;
  if (v.color !== "w" && v.color !== "b") return null;
  if (v.score !== 0 && v.score !== 0.5 && v.score !== 1) return null;
  const { sans } = v;
  if (!Array.isArray(sans) || !sans.length || sans.length > PLIES_MAX) return null;
  if (!sans.every((s) => typeof s === "string" && /^[A-Za-z0-9+#=-]{2,10}$/.test(s))) return null;
  if (typeof v.start !== "string" || !/^[a-zA-Z1-8/]+ [wb] [KQkq-]+ [a-h1-8-]+ \d+ \d+$/.test(v.start)) return null;
  const g: GameRecord = {
    id: v.id,
    t: num(v.t, 0, 1e11, 0),
    level: typeof v.level === "string" && /^[a-z]{1,20}$/.test(v.level) ? v.level : null,
    color: v.color,
    score: v.score,
    end: typeof v.end === "string" && /^chess(Friend|Games)?\.\w{1,24}$/.test(v.end) ? v.end : "",
    start: v.start,
    sans: sans as string[],
    elo: typeof v.elo === "number" ? num(v.elo, 100, 3200, START_ELO) : null,
    d: typeof v.d === "number" ? num(v.d, -100, 100, 0) : null,
  };
  if (typeof v.opp === "string" && v.opp) g.opp = text(v.opp, 60);
  if (v.src === "lichess" || v.src === "chesscom") g.src = v.src;
  if (typeof v.note === "string" && v.note.trim()) g.note = text(v.note, 500);
  // An analysis is whole or absent: the screens index it by ply.
  const { curve, best, sum } = v;
  if (
    Array.isArray(curve) &&
    curve.length === sans.length + 1 &&
    curve.every((x) => typeof x === "number" && Number.isFinite(x)) &&
    typeof best === "string" &&
    best.split(" ").length === curve.length &&
    best.split(" ").every((m) => m === "-" || /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) &&
    isObj(sum) &&
    Array.isArray(sum.acc) &&
    Array.isArray(sum.errs)
  ) {
    g.curve = curve.map((x: number) => num(x, -10000, 10000, 0));
    g.best = best;
    g.sum = {
      acc: [num(sum.acc[0], 0, 100, 0), num(sum.acc[1], 0, 100, 0)],
      errs: sum.errs
        .filter((e): e is [number, string] => Array.isArray(e) && Number.isInteger(e[0]) && e[0] >= 0 && e[0] < sans.length && typeof e[1] === "string" && /^\w{1,24}$/.test(e[1]))
        .map(([p, k]) => [p, k]),
    };
    const redo = plies(v.redo, sans.length);
    if (redo.length) g.redo = redo;
  }
  return g;
}

const latest = (a: GameRecord, b: GameRecord) => b.t - a.t || (a.id < b.id ? -1 : 1);

export function parseGames(raw: string | null): Games {
  let o: unknown;
  try {
    o = raw ? JSON.parse(raw) : null;
  } catch {
    o = null;
  }
  if (!isObj(o) || o.v !== 1) return { v: 1, games: [], gone: [] };
  const gone = (Array.isArray(o.gone) ? o.gone : [])
    .filter((x): x is string => typeof x === "string" && GAME_ID.test(x))
    .slice(-GONE_MAX);
  const byId = new Map<string, GameRecord>();
  for (const e of Array.isArray(o.games) ? o.games : []) {
    const g = parseGame(e);
    if (g && !gone.includes(g.id)) byId.set(g.id, g);
  }
  return { v: 1, games: [...byId.values()].sort(latest).slice(0, GAMES_MAX), gone };
}

/** Both devices' games; the analysis, the remark and the mistakes found
 *  again are kept from whichever has them. */
export function mergeGames(a: Games, b: Games): Games {
  const gone = [...new Set([...a.gone, ...b.gone])].sort().slice(-GONE_MAX);
  const byId = new Map(a.games.map((g) => [g.id, g]));
  for (const y of b.games) {
    const x = byId.get(y.id);
    if (!x) {
      byId.set(y.id, y);
      continue;
    }
    const seen = x.sum ? x : y;
    const redo = [...new Set([...(x.redo ?? []), ...(y.redo ?? [])])].sort((p, q) => p - q);
    byId.set(y.id, {
      ...x,
      ...(seen.sum ? { curve: seen.curve, best: seen.best, sum: seen.sum } : {}),
      ...((x.note ?? y.note) ? { note: x.note ?? y.note } : {}),
      ...(redo.length ? { redo } : {}),
    });
  }
  return { v: 1, games: [...byId.values()].filter((g) => !gone.includes(g.id)).sort(latest).slice(0, GAMES_MAX), gone };
}

export const addGame = (s: Games, g: GameRecord): Games => ({
  ...s,
  games: [g, ...s.games.filter((x) => x.id !== g.id)].sort(latest).slice(0, GAMES_MAX),
});
export const removeGame = (s: Games, id: string): Games => ({
  ...s,
  games: s.games.filter((g) => g.id !== id),
  gone: [...s.gone.filter((x) => x !== id), id].slice(-GONE_MAX),
});
export const editGame = (s: Games, id: string, f: (g: GameRecord) => GameRecord): Games => ({
  ...s,
  games: s.games.map((g) => (g.id === id ? f(g) : g)),
});

/** What the mistakes are about, in the five groups the tab shows. */
export const AREAS = ["rooks", "endgames", "tactics", "openings", "strategy"] as const;
export type Area = (typeof AREAS)[number];
export const isArea = (v: unknown): v is Area => (AREAS as readonly unknown[]).includes(v);
const AREA_OF: Record<string, Area> = {
  rookEndgames: "rooks",
  pawnEndgames: "endgames",
  endgames: "endgames",
  tactics: "tactics",
  puzzles: "tactics",
  kingAttack: "tactics",
  openings: "openings",
  strategy: "strategy",
};
export const areaOf = (topic: string): Area => AREA_OF[topic] ?? "strategy";

/** Mistakes per group over the last `n` analysed games, most first. */
export function weakAreas(games: readonly GameRecord[], n = 20): { area: Area; n: number }[] {
  const count = new Map<Area, number>();
  for (const g of games.filter((x) => x.sum).slice(0, n))
    for (const [, topic] of g.sum!.errs) count.set(areaOf(topic), (count.get(areaOf(topic)) ?? 0) + 1);
  return AREAS.map((area) => ({ area, n: count.get(area) ?? 0 }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n);
}

/** The mistakes not found again yet, latest game first; in one group, or in
 *  one game. */
export function toRedo(games: readonly GameRecord[], only?: { area?: Area; id?: string }): { id: string; ply: number }[] {
  return games
    .filter((g) => !only?.id || g.id === only.id)
    .flatMap((g) =>
      (g.sum?.errs ?? [])
        .filter(([ply, topic]) => !g.redo?.includes(ply) && (!only?.area || areaOf(topic) === only.area))
        .map(([ply]) => ({ id: g.id, ply })),
    );
}

export interface GameFilter {
  score: (0 | 0.5 | 1) | null;
  color: "w" | "b" | null;
  /** A level id, or "other": a friend, or an imported game. */
  level: string | null;
  redo: boolean;
}
export const NO_FILTER: GameFilter = { score: null, color: null, level: null, redo: false };
export const filterGames = (games: readonly GameRecord[], f: GameFilter): GameRecord[] =>
  games.filter(
    (g) =>
      (f.score === null || g.score === f.score) &&
      (f.color === null || g.color === f.color) &&
      (f.level === null || (g.level ?? "other") === f.level) &&
      (!f.redo || toRedo([g]).length > 0),
  );

// ---------------------------------------------------------------------------
// The opening lines learnt (lib/chess-openings.ts)
// ---------------------------------------------------------------------------

export const LINES_KEY = "gkChessLines";
/** Days before a line comes back, after each time it is found in a row. */
export const LINE_STEPS = [1, 3, 9, 21, 60] as const;

export interface LineState {
  /** Times found in a row, from 0 (just missed) to LINE_STEPS.length. */
  s: number;
  /** Day it comes back, "YYYY-MM-DD". */
  due: string;
  /** Last time it was played, in milliseconds. */
  t: number;
}
export interface Lines {
  v: 1;
  /** Openings of the repertoire, and when each was added or removed. */
  on: Record<string, { on: boolean; t: number }>;
  lines: Record<string, LineState>;
}

const LINE_ID = /^[a-z0-9-]{1,40}$/;

export function parseLines(raw: string | null): Lines {
  let o: unknown;
  try {
    o = raw ? JSON.parse(raw) : null;
  } catch {
    o = null;
  }
  const out: Lines = { v: 1, on: {}, lines: {} };
  if (!isObj(o) || o.v !== 1) return out;
  if (isObj(o.on))
    for (const [id, e] of Object.entries(o.on))
      if (LINE_ID.test(id) && isObj(e)) out.on[id] = { on: e.on === true, t: num(e.t, 0, 1e14, 0) };
  if (isObj(o.lines))
    for (const [id, e] of Object.entries(o.lines))
      if (LINE_ID.test(id) && isObj(e) && typeof e.due === "string" && DAY.test(e.due))
        out.lines[id] = { s: num(e.s, 0, LINE_STEPS.length, 0), due: e.due, t: num(e.t, 0, 1e14, 0) };
  return out;
}

export const isEmptyLines = (l: Lines): boolean => !Object.keys(l.on).length && !Object.keys(l.lines).length;

function newest<T extends { t: number }>(a: Record<string, T>, b: Record<string, T>): Record<string, T> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (!out[k] || v.t > out[k].t) out[k] = v;
  return out;
}
export const mergeLines = (a: Lines, b: Lines): Lines => ({ v: 1, on: newest(a.on, b.on), lines: newest(a.lines, b.lines) });

/** A line played to its end: found without a mistake it goes one step
 *  further, otherwise it comes back tomorrow. */
export function playLine(l: Lines, id: string, clean: boolean, today: string, t: number): Lines {
  const s = clean ? Math.min(LINE_STEPS.length, (l.lines[id]?.s ?? 0) + 1) : 0;
  return { ...l, lines: { ...l.lines, [id]: { s, due: addDays(today, LINE_STEPS[Math.max(0, s - 1)]), t } } };
}
export const setOpening = (l: Lines, id: string, on: boolean, t: number): Lines => ({ ...l, on: { ...l.on, [id]: { on, t } } });

export type LineStatus = "new" | "due" | "known";
export const lineStatus = (l: Lines, id: string, today: string): LineStatus => {
  const e = l.lines[id];
  // Missed last time: to learn again, once it is back.
  return !e ? "new" : e.due <= today ? "due" : e.s ? "known" : "new";
};
