/** The week's games in one theme (/echecs/#semaine): what the reader keeps
 *  missing, from what the better moves would have done. Pure. */
import { factsOf, type Fact } from "./chess-explain";
import { reviewOf, type PlyReview } from "./chess-review";
import type { GameRecord } from "./chess-records";

export type Theme = "fork" | "mate" | "take" | "check" | "guard" | "attack" | "place";
const THEME: Record<Fact["k"], Theme> = {
  fork: "fork",
  mate: "mate",
  takeFree: "take",
  take: "take",
  trade: "take",
  promote: "place",
  check: "check",
  guard: "guard",
  save: "guard",
  attack: "attack",
  castle: "place",
  centre: "place",
  develop: "place",
  place: "place",
};
export const WEEK = 7 * 86400;

export interface Week {
  theme: Theme;
  /** The mistakes of that theme, latest first. */
  list: { g: GameRecord; p: PlyReview }[];
  games: number;
  /** Mean accuracy this week, and the change from the week before. */
  acc: number;
  delta: number | null;
  /** Accuracy of each analysed game, oldest first (twelve at most). */
  curve: number[];
}

export function weekOf(games: readonly GameRecord[], now: number): Week | null {
  const read = games.filter((g) => g.sum);
  const mine = read.filter((g) => g.t > now - WEEK && g.t <= now);
  if (mine.length < 2) return null;
  const by = new Map<Theme, { g: GameRecord; p: PlyReview }[]>();
  for (const g of mine) {
    const list = reviewOf(g) ?? [];
    for (const [ply] of g.sum!.errs) {
      const p = list[ply];
      if (!p?.best || !p.better) continue;
      const theme = THEME[factsOf(p.fen, p.best)[0]?.k ?? "place"];
      by.set(theme, [...(by.get(theme) ?? []), { g, p }]);
    }
  }
  // "A better square" says nothing to work on: kept for last.
  const top = [...by].sort((a, b) => Number(a[0] === "place") - Number(b[0] === "place") || b[1].length - a[1].length)[0];
  if (!top || top[1].length < 2) return null;
  const mean = (l: readonly GameRecord[]) => Math.round(l.reduce((s, g) => s + g.sum!.acc[0], 0) / l.length);
  const before = read.filter((g) => g.t <= now - WEEK && g.t > now - 2 * WEEK);
  return {
    theme: top[0],
    list: top[1],
    games: mine.length,
    acc: mean(mine),
    delta: before.length ? mean(mine) - mean(before) : null,
    curve: read.slice(0, 12).reverse().map((g) => g.sum!.acc[0]),
  };
}
