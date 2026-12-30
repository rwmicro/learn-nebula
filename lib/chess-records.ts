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
