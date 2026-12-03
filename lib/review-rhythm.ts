import { addDays } from "./srs";
import type { ReviewLog } from "./srs-log";

/** One day of Réviser's rhythm chart: reviews done (from the daily log),
 *  reviews still due (today's rest, then the forecast). */
export interface RhythmDay {
  day: string;
  /** Days from today: negative before, 0 today. */
  offset: number;
  done: number;
  due: number;
}

/**
 * The fortnight around today, for components/review/RvRhythm.tsx: the
 * `past` days before it as logged, today as done + still to do (`todayLeft`,
 * new cards included, the figure on today's card), then `ahead` days of
 * `next` (lib/srs.ts `forecast`, index 0 = today, ignored here: new cards are
 * not planned ahead).
 */
export function rhythm(
  log: ReviewLog,
  next: readonly number[],
  today: string,
  todayLeft: number,
  past = 7,
  ahead = 6,
): RhythmDay[] {
  const out: RhythmDay[] = [];
  for (let o = -past; o <= ahead; o++) {
    const day = addDays(today, o);
    const done = o <= 0 ? (log[day]?.[0] ?? 0) : 0;
    const due = o < 0 ? 0 : o === 0 ? Math.max(0, todayLeft) : (next[o] ?? 0);
    out.push({ day, offset: o, done, due });
  }
  return out;
}

/** Share of today's session already done, 0–100 (0 with nothing at all). */
export function todayShare(done: number, left: number): number {
  return done + left > 0 ? Math.round((100 * done) / (done + left)) : 0;
}
