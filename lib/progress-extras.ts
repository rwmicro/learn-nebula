// The small extras of /progression/ and /defis/ (pure, tested in
// progress-extras.test.ts): the longest run with its dates, the next streak
// tier, when in the day the reader reads, their busiest weekday, the month's
// discipline, the reading paths finished in a month (the month's badge), the
// weekly goal and the week's specials. Everything is read from the records
// this browser already keeps (lib/personal.ts's activity, the reading store,
// the partner's history, the duel log); nothing here touches storage.

import { STREAK_MILESTONES } from "./avatar";
import { familyOfPrefix, type PathFamily } from "./path-family";

type Days = Record<string, { r: number; c: number }>;
type Store = Record<string, { p: number; t: number; r?: number }>;

const active = (days: Days, d: string) => !!days[d] && (days[d].r > 0 || days[d].c > 0);

const nextDay = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};

/** The longest run of active days, with its first and last day ("" when none).
 *  The latest of equal runs wins: "your record" reads best when recent. */
export function bestRunSpan(days: Days): { len: number; start: string; end: string } {
  const on = Object.keys(days)
    .filter((d) => active(days, d))
    .sort();
  let best = { len: 0, start: "", end: "" };
  let start = "";
  let len = 0;
  let prev = "";
  for (const d of on) {
    if (prev && nextDay(prev) === d) len++;
    else {
      len = 1;
      start = d;
    }
    if (len >= best.len) best = { len, start, end: d };
    prev = d;
  }
  return best;
}

/** Streak tiers: the server's (lib/avatar.ts STREAK_MILESTONES, coins for an
 *  account), in order. */
export const STREAK_TIERS = Object.keys(STREAK_MILESTONES)
  .map(Number)
  .sort((a, b) => a - b);

/** The next tier above `run` (null past the last one) and the coins it gives. */
export function nextTier(run: number, tiers: readonly number[] = STREAK_TIERS): { at: number; coins: number } | null {
  const at = tiers.find((t) => t > run);
  return at === undefined ? null : { at, coins: STREAK_MILESTONES[at] ?? 0 };
}

/** Notes finished per local hour of the day (24 counts). */
export function hourProfile(readTimes: readonly number[]): number[] {
  const h = Array<number>(24).fill(0);
  for (const t of readTimes) h[new Date(t * 1000).getHours()]++;
  return h;
}

export type DayPart = "morning" | "afternoon" | "evening" | "night";
/** [first hour, last hour + 1) of each part of the day. */
export const DAY_PARTS: Record<DayPart, [number, number]> = {
  morning: [5, 12],
  afternoon: [12, 18],
  evening: [18, 23],
  night: [23, 29],
};

/** When in the day most notes were finished, and the hours that frame it
 *  ("18"–"23"); null under three notes, too few to say. */
export function favouritePart(hours: readonly number[]): { part: DayPart; from: number; to: number } | null {
  if (hours.reduce((a, b) => a + b, 0) < 3) return null;
  let best: DayPart = "morning";
  let max = -1;
  for (const [part, [a, b]] of Object.entries(DAY_PARTS) as [DayPart, [number, number]][]) {
    let n = 0;
    for (let i = a; i < b; i++) n += hours[i % 24];
    if (n > max) {
      max = n;
      best = part;
    }
  }
  const [from, to] = DAY_PARTS[best];
  return { part: best, from, to: to % 24 };
}

/** The weekday (0 = Monday) with the most active days, and how many; null
 *  under four active days. */
export function busiestWeekday(days: Days): { day: number; n: number } | null {
  const per = Array<number>(7).fill(0);
  let total = 0;
  for (const d of Object.keys(days)) {
    if (!active(days, d)) continue;
    per[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7]++;
    total++;
  }
  if (total < 4) return null;
  const n = Math.max(...per);
  return { day: per.indexOf(n), n };
}

/** The family most read from `since` (seconds), with its count and the
 *  total read then; null when nothing was. */
export function monthFamily(store: Store, since: number): { family: PathFamily; n: number; total: number } | null {
  const by = new Map<PathFamily, number>();
  let total = 0;
  for (const [slug, e] of Object.entries(store)) {
    if (e.r == null || e.r < since) continue;
    total++;
    const f = familyOfPrefix(slug);
    if (f) by.set(f, (by.get(f) ?? 0) + 1);
  }
  let best: { family: PathFamily; n: number } | null = null;
  for (const [family, n] of by) if (!best || n > best.n) best = { family, n };
  return best && { ...best, total };
}

/** Paths whose every note is read and whose last read falls in [from, to)
 *  (seconds): the ones finished in that month. */
export function pathsFinishedIn(store: Store, paths: readonly { slugs: string[] }[], from: number, to: number): number {
  return paths.filter((p) => {
    if (!p.slugs.length) return false;
    let last = 0;
    for (const s of p.slugs) {
      const r = store[s]?.r;
      if (r == null) return false;
      last = Math.max(last, r);
    }
    return last >= from && last < to;
  }).length;
}

/** The month's goal: finish this many paths. */
export const MONTH_GOAL = 2;

/** The months, among the `n` before `now`'s, whose goal was met, newest
 *  first, as "YYYY-MM". */
export function monthBadges(store: Store, paths: readonly { slugs: string[] }[], now: Date, n = 12): string[] {
  const out: string[] = [];
  for (let i = 1; i <= n; i++) {
    const a = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const b = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    if (pathsFinishedIn(store, paths, a.getTime() / 1000, b.getTime() / 1000) >= MONTH_GOAL)
      out.push(`${a.getFullYear()}-${String(a.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export type Season = "winter" | "spring" | "summer" | "autumn";
/** The season of a month (0 = January), northern hemisphere: a badge's picture. */
export function seasonOf(month: number): Season {
  return (["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"] as const)[month];
}

/** Weekly goal, in notes read to the end: the choices and the default. */
export const WEEK_GOALS = [3, 5, 7, 10] as const;
export const WEEK_GOAL_DEFAULT = 5;
export function parseWeekGoal(raw: string | null): number {
  const n = Number(raw);
  return (WEEK_GOALS as readonly number[]).includes(n) ? n : WEEK_GOAL_DEFAULT;
}

/** A discipline family read for the first time from `since` (seconds): a
 *  note of it read then, none before. Null when there is none. */
export function newFamilySince(store: Store, since: number): PathFamily | null {
  const before = new Set<PathFamily>();
  const after: PathFamily[] = [];
  for (const [slug, e] of Object.entries(store)) {
    if (e.r == null) continue;
    const f = familyOfPrefix(slug);
    if (!f) continue;
    if (e.r < since) before.add(f);
    else after.push(f);
  }
  return after.find((f) => !before.has(f)) ?? null;
}

/** The duel log (localStorage `gk-duels`): finished duels, newest first. */
export const DUELS_KEY = "gk-duels";
export const DUELS_MAX = 30;
export interface DuelRecord {
  /** ISO date. */
  at: string;
  won: boolean;
}
export function parseDuels(raw: string | null): DuelRecord[] {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((r): r is DuelRecord => !!r && typeof r === "object" && typeof (r as DuelRecord).at === "string")
      .map((r) => ({ at: r.at, won: !!r.won }))
      .slice(0, DUELS_MAX);
  } catch {
    return [];
  }
}
export function addDuel(list: readonly DuelRecord[], rec: DuelRecord): DuelRecord[] {
  return [rec, ...list].slice(0, DUELS_MAX);
}

/** The last export of this browser's progress (localStorage, ms). */
export const LAST_EXPORT_KEY = "gk-last-export";
/** "1" when the reader asked to be reminded to export every month. */
export const EXPORT_REMIND_KEY = "gk-export-remind";
export const EXPORT_EVERY_DAYS = 30;

/** Whether a reminder is due: asked for, something to save, and no export
 *  in the last 30 days. */
export function exportDue(remind: boolean, last: number | null, hasData: boolean, now = Date.now()): boolean {
  return remind && hasData && (last == null || now - last > EXPORT_EVERY_DAYS * 86_400_000);
}

/** lib/partner.ts's HISTORY_KEY, repeated so /defis/ needn't load the
 *  scenes (progress-extras.test.ts checks they agree). */
export const PARTNER_HISTORY_KEY = "gk-partner-history";

/** Whether the language partner's history (lib/partner.ts HISTORY_KEY, read
 *  loosely here so /defis/ needn't load the scenes) holds a scene passed
 *  from `since` (ms). */
export function scenePassedSince(raw: string | null, since: number): boolean {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(v) && v.some((r) => !!r && typeof r === "object" && (r as { passed?: unknown }).passed === true && Date.parse(String((r as { at?: unknown }).at)) >= since);
  } catch {
    return false;
  }
}
