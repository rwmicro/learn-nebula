/**
 * The clock of a game against Stockfish (/echecs/, components/play/
 * ChessPlay.tsx): pure, no chess.js. It starts with the first move, like the
 * one between friends (lib/chess-friend.ts), and the engine, which answers at
 * once, is given a thinking time so that it spends its own as a player would.
 */

export const CLOCK_MINUTES = [3, 5, 10, 15, 30] as const;
export const CLOCK_ADDED = [0, 5, 10] as const;

type Side = "w" | "b";

export interface ClockTime {
  min: number;
  /** Seconds added after each move. */
  inc: number;
}
export interface Clock extends ClockTime {
  /** What each side had when the current turn began, in milliseconds. */
  left: Record<Side, number>;
  turn: Side;
  /** When the current turn began; null while the clock is stopped. */
  since: number | null;
}

export const isClockTime = (t: unknown): t is ClockTime =>
  !!t &&
  typeof t === "object" &&
  (CLOCK_MINUTES as readonly unknown[]).includes((t as ClockTime).min) &&
  (CLOCK_ADDED as readonly unknown[]).includes((t as ClockTime).inc);

export const newClock = (t: ClockTime): Clock => ({
  min: t.min,
  inc: t.inc,
  left: { w: t.min * 60_000, b: t.min * 60_000 },
  turn: "w",
  since: null,
});

/** What a side has left at `now`. */
export const clockLeft = (c: Clock, side: Side, now: number): number =>
  Math.max(0, c.left[side] - (c.since !== null && c.turn === side ? now - c.since : 0));

/** The side to move has moved. The first move only starts the clock. */
export function pressClock(c: Clock, now: number): Clock {
  const running = c.since !== null;
  return {
    ...c,
    left: { ...c.left, [c.turn]: clockLeft(c, c.turn, now) + (running ? c.inc * 1000 : 0) },
    turn: c.turn === "w" ? "b" : "w",
    since: now,
  };
}
/** Stopped: the page is left, or the game is over. */
export const stopClock = (c: Clock, now: number): Clock =>
  c.since === null ? c : { ...c, left: { ...c.left, [c.turn]: Math.round(clockLeft(c, c.turn, now)) }, since: null };
/** Going again where it stopped. */
export const startClock = (c: Clock, now: number): Clock => (c.since === null ? { ...c, since: now } : c);

/** A clock kept with a game in progress; null when malformed. */
export function parseClock(v: unknown, turn: Side): Clock | null {
  const o = v as Clock | null;
  if (!isClockTime(o) || !o.left) return null;
  const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 24 * 3_600_000;
  if (!ok(o.left.w) || !ok(o.left.b)) return null;
  return { min: o.min, inc: o.inc, left: { w: o.left.w, b: o.left.b }, turn, since: null };
}

/**
 * How long Stockfish takes over a move, in milliseconds: about a fortieth of
 * what it has left plus most of the increment, more or less by chance, little
 * in the opening and for a move that is forced. It never spends more than an
 * eighth of its time, nor keeps the reader waiting more than 20 seconds.
 */
export function botDelay(left: number, inc: number, ply: number, forced: boolean, chance: number): number {
  if (forced) return Math.min(500, left / 8);
  const usual = left / 40 + inc * 600;
  const opening = ply < 10 ? 0.35 : 1;
  return Math.round(Math.max(0, Math.min(usual * opening * (0.4 + 1.2 * chance), left / 8, 20_000)));
}
