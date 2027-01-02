/**
 * A game of chess with a friend (/echecs/#ami, components/play/ChessFriend.tsx):
 * the pure part. The two browsers are in direct contact (lib/client/
 * duo-rtc.ts); each keeps the whole game, checks every move it receives, and
 * on each connection both say where they are, so a lost network or a
 * reloaded page picks the game up. No server sees a move.
 */
import { Chess, type Color } from "chess.js";
import { isClockTime } from "./chess-clock";

export { CLOCK_MINUTES as MINUTES, CLOCK_ADDED as ADDED } from "./chess-clock";
export const SAY_MAX = 200;
const PLIES = 600;

export interface TimeControl {
  min: number;
  inc: number;
  /** The colour of the room's creator in the first game. */
  host: Color;
}
/** The room's reference: "10-5-w". */
export const timeRef = (t: TimeControl): string => `${t.min}-${t.inc}-${t.host}`;
export function parseTime(ref: string | null | undefined): TimeControl | null {
  const m = /^(\d{1,2})-(\d{1,2})-([wb])$/.exec(ref ?? "");
  if (!m) return null;
  const t = { min: Number(m[1]), inc: Number(m[2]), host: m[3] as Color };
  return isClockTime(t) ? t : null;
}

export type FriendEnd = "mate" | "draw" | "stalemate" | "agreed" | "resigned" | "flag" | "left";
export interface Over {
  /** White's points. */
  white: 0 | 0.5 | 1;
  how: FriendEnd;
}

export interface Friend {
  /** Number of the game in this room, from 0: colours swap each time. */
  n: number;
  me: Color;
  time: TimeControl;
  sans: string[];
  /** What each side had left when the current turn began, in milliseconds. */
  left: Record<Color, number>;
  /** When the current turn began on this device; null while the clocks are
   *  stopped (nobody has moved yet, or the other one is away). */
  since: number | null;
  offer: "mine" | "theirs" | null;
  over: Over | null;
  again: { mine: boolean; theirs: boolean };
  /** Points of the evening, and its games. */
  tally: [number, number];
  log: { n: number; me: Color; over: Over; plies: number }[];
}

export type FriendMsg =
  | { t: "hi"; n: number; sans: string[]; w: number; b: number; over: Over | null }
  | { t: "mv"; n: number; i: number; san: string; ms: number }
  | { t: "over"; n: number; over: Over }
  | { t: "draw"; n: number; what: "offer" | "no" }
  | { t: "again"; n: number }
  | { t: "say"; x: string }
  | { t: "bye" };

const int = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
const SAN = /^[A-Za-z0-9+#=-]{2,10}$/;
const HOWS: readonly FriendEnd[] = ["mate", "draw", "stalemate", "agreed", "resigned", "flag", "left"];
const MS_MAX = 24 * 3_600_000;

const parseOver = (v: unknown): Over | null => {
  const o = v as Over | null;
  return o && (o.white === 0 || o.white === 0.5 || o.white === 1) && HOWS.includes(o.how) ? { white: o.white, how: o.how } : null;
};

/** A message from the other browser, or null when it isn't one we expect. */
export function parseFriend(raw: unknown): FriendMsg | null {
  if (typeof raw !== "string" || raw.length > 12_000) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object") return null;
  if (o.t === "bye") return { t: "bye" };
  if (o.t === "say") return typeof o.x === "string" && o.x.trim() ? { t: "say", x: o.x.trim().slice(0, SAY_MAX) } : null;
  if (!int(o.n, 0, 999)) return null;
  const n = o.n;
  switch (o.t) {
    case "hi":
      return Array.isArray(o.sans) && o.sans.length <= PLIES && o.sans.every((s) => typeof s === "string" && SAN.test(s)) && int(o.w, 0, MS_MAX) && int(o.b, 0, MS_MAX)
        ? { t: "hi", n, sans: o.sans as string[], w: o.w, b: o.b, over: parseOver(o.over) }
        : null;
    case "mv":
      return int(o.i, 0, PLIES) && typeof o.san === "string" && SAN.test(o.san) && int(o.ms, 0, MS_MAX) ? { t: "mv", n, i: o.i, san: o.san, ms: o.ms } : null;
    case "over": {
      const over = parseOver(o.over);
      return over && { t: "over", n, over };
    }
    case "draw":
      return o.what === "offer" || o.what === "no" ? { t: "draw", n, what: o.what } : null;
    case "again":
      return { t: "again", n };
    default:
      return null;
  }
}

const swap = (c: Color): Color => (c === "w" ? "b" : "w");

export function newFriend(time: TimeControl, role: "host" | "guest", n = 0, evening?: Pick<Friend, "tally" | "log">): Friend {
  const host = n % 2 ? swap(time.host) : time.host;
  const ms = time.min * 60_000;
  return {
    n,
    me: role === "host" ? host : swap(host),
    time,
    sans: [],
    left: { w: ms, b: ms },
    since: null,
    offer: null,
    over: null,
    again: { mine: false, theirs: false },
    tally: evening?.tally ?? [0, 0],
    log: evening?.log ?? [],
  };
}

export function boardOf(sans: readonly string[]): Chess {
  const c = new Chess();
  for (const s of sans) c.move(s);
  return c;
}
/** The board after these moves, null when one of them is impossible. */
function legal(sans: readonly string[]): Chess | null {
  try {
    return boardOf(sans);
  } catch {
    return null;
  }
}

export const turnOf = (f: Friend): Color => (f.sans.length % 2 ? "b" : "w");

/** What a side has left at `now`, in milliseconds. */
export const timeLeft = (f: Friend, side: Color, now: number): number =>
  Math.max(0, f.left[side] - (f.since !== null && !f.over && turnOf(f) === side ? now - f.since : 0));

/** The game stops: points for the evening, once. */
export function finish(f: Friend, over: Over): Friend {
  if (f.over) return f;
  const mine = f.me === "w" ? over.white : 1 - over.white;
  return {
    ...f,
    over,
    since: null,
    offer: null,
    tally: [f.tally[0] + mine, f.tally[1] + 1 - mine],
    log: [...f.log, { n: f.n, me: f.me, over, plies: f.sans.length }],
  };
}

/** How a finished position ended, null while the game goes on. */
export function ending(c: Chess): Over | null {
  if (!c.isGameOver()) return null;
  if (c.isCheckmate()) return { white: c.turn() === "w" ? 0 : 1, how: "mate" };
  return { white: 0.5, how: c.isStalemate() ? "stalemate" : "draw" };
}

/** A move by the side to move; `ms` is what they had left when they made it
 *  (their own clock says so). Unchanged when it can't be played. */
export function move(f: Friend, san: string, ms: number, now: number): Friend {
  if (f.over) return f;
  const c = legal(f.sans);
  if (!c) return f;
  const side = c.turn();
  let played: string;
  try {
    played = c.move(san).san;
  } catch {
    return f;
  }
  const next: Friend = {
    ...f,
    sans: [...f.sans, played],
    left: { ...f.left, [side]: Math.min(ms, f.left[side]) + (f.sans.length ? f.time.inc * 1000 : 0) },
    since: now,
    // Playing on answers a draw offer.
    offer: null,
  };
  const over = ending(c);
  return over ? finish(next, over) : next;
}

/** Out of time: lost, or a draw against a bare king. */
export function flagged(f: Pick<Friend, "sans">, side: Color): Over {
  const rest = boardOf(f.sans)
    .board()
    .flat()
    .filter((p) => p && p.color !== side && p.type !== "k").length;
  return { white: rest ? (side === "w" ? 0 : 1) : 0.5, how: "flag" };
}
export const resigned = (side: Color): Over => ({ white: side === "w" ? 0 : 1, how: "resigned" });

/** The other one went away: the clocks stop. */
export const pause = (f: Friend, now: number): Friend =>
  f.since === null ? f : { ...f, left: { ...f.left, [turnOf(f)]: timeLeft(f, turnOf(f), now) }, since: null };

export const hello = (f: Friend, now: number): FriendMsg => ({
  t: "hi",
  n: f.n,
  sans: f.sans,
  w: Math.round(timeLeft(f, "w", now)),
  b: Math.round(timeLeft(f, "b", now)),
  over: f.over,
});

const startsWith = (a: readonly string[], b: readonly string[]) => b.every((s, i) => a[i] === s);

/** Both said where they are: keep the longer game. When the two differ, the
 *  host's stands. */
export function resync(f: Friend, m: Extract<FriendMsg, { t: "hi" }>, role: "host" | "guest", now: number): Friend {
  let g = f;
  if (m.n > g.n) g = newFriend(f.time, role, m.n, f);
  else if (m.n < g.n) return start(g, now);
  const ahead = m.sans.length > g.sans.length && startsWith(m.sans, g.sans);
  const conflict = !startsWith(g.sans, m.sans) && !startsWith(m.sans, g.sans);
  if (!g.over && legal(m.sans) && (ahead || (conflict && role === "guest"))) {
    g = { ...g, sans: m.sans, left: { w: m.w, b: m.b } };
    const over = ending(boardOf(m.sans));
    if (over) return finish(g, over);
  }
  if (m.over && !g.over) return finish(g, m.over);
  return start(g, now);
}
/** Set the clocks going, from the second move on. */
const start = (f: Friend, now: number): Friend => (f.over || !f.sans.length ? f : { ...f, since: now });

/** One of the two wants another game; it begins when both do. */
export function again(f: Friend, who: "mine" | "theirs", role: "host" | "guest"): Friend {
  const next = { ...f.again, [who]: true };
  return next.mine && next.theirs ? newFriend(f.time, role, f.n + 1, f) : { ...f, again: next };
}

/** What the other browser sent, applied. `hi` needs the role (resync). */
export function receive(f: Friend, m: FriendMsg, role: "host" | "guest", now: number): Friend {
  if (m.t === "hi") return resync(f, m, role, now);
  if (m.t === "bye" || m.t === "say") return f;
  if (m.t === "again") return m.n === f.n && f.over ? again(f, "theirs", role) : f;
  if (m.n !== f.n || f.over) return f;
  if (m.t === "mv") return m.i === f.sans.length && turnOf(f) !== f.me ? move(f, m.san, m.ms, now) : f;
  if (m.t === "draw") return { ...f, offer: m.what === "offer" ? "theirs" : null };
  // The end, as the other one saw it: they can give the game up, claim the
  // time, or agree to the draw we offered. Never declare a win by hand.
  const mine = f.me === "w" ? m.over.white : 1 - m.over.white;
  if (m.over.how === "resigned") return mine === 1 ? finish(f, m.over) : f;
  if (m.over.how === "agreed") return f.offer === "mine" && m.over.white === 0.5 ? finish(f, m.over) : f;
  if (m.over.how === "flag") {
    if (mine > 0) return finish(f, m.over);
    return timeLeft(f, f.me, now) < 1500 ? finish(f, m.over) : f;
  }
  return f;
}

/** Kept on this device while the evening lasts, so a reload comes back. */
export const FRIEND_KEY = "gkChessFriend";
export interface SavedFriend {
  code: string;
  key: string | null;
  at: number;
  game: Friend | null;
  relay: boolean;
}
export function parseSaved(raw: string | null, now: number): SavedFriend | null {
  try {
    const o = raw ? (JSON.parse(raw) as SavedFriend) : null;
    if (!o || !/^[a-z2-7]{24}$/.test(o.code) || typeof o.at !== "number" || now - o.at > 3 * 3_600_000) return null;
    const g = o.game;
    const ok = g && Array.isArray(g.sans) && legal(g.sans) && Array.isArray(g.log) && Array.isArray(g.tally) && g.left && g.time;
    return { code: o.code, key: typeof o.key === "string" ? o.key : null, at: o.at, game: ok ? { ...g, since: null } : null, relay: o.relay === true };
  } catch {
    return null;
  }
}

/** "7:05", then "0:09.4" in the last ten seconds. */
export function clockText(ms: number): string {
  if (ms < 10_000) return `0:0${Math.floor(ms / 1000)}.${Math.floor((ms % 1000) / 100)}`;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
