/**
 * Tactical training on /echecs/ (components/play/ChessTraining.tsx): the
 * problems (public/echecs/niveau-*.json, made by scripts/update-puzzles.py
 * from the Lichess database), judging a move, and which ones to give. The
 * reader's record of them is lib/chess-records.ts. Pure: the fetching is
 * lib/client/chess-puzzles.ts, the board components/play/use-line.ts.
 */

import { Chess, type Square } from "chess.js";
import { captured } from "./chess-play";
import { isMotif, type Motif } from "./chess-records";

export * from "./chess-records";

/** Lower bound of each 200-point file. */
export const BANDS = [400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200] as const;
export const bandOf = (rating: number): number =>
  Math.min(2200, Math.max(400, Math.floor(rating / 200) * 200));
export const bandFile = (band: number): string => `/echecs/niveau-${String(band).padStart(4, "0")}.json`;

/** The files that hold problems between two ratings. */
export function bandsBetween(lo: number, hi: number): number[] {
  return BANDS.filter((b) => b >= bandOf(lo) && b <= bandOf(hi));
}

export interface Puzzle {
  id: string;
  /** Before the opponent's move that sets the problem up (`moves[0]`). */
  fen: string;
  /** UCI: theirs, ours, theirs… */
  moves: string[];
  rating: number;
  motif: Motif;
}

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** "id;fen;moves;rating;motif" rows; a malformed one is left out. */
export function parsePuzzles(rows: unknown): Puzzle[] {
  if (!Array.isArray(rows)) return [];
  const out: Puzzle[] = [];
  for (const row of rows) {
    if (typeof row !== "string") continue;
    const [id, fen, line, r, motif] = row.split(";");
    const moves = line?.split(" ") ?? [];
    const rating = Number(r);
    if (!id || !fen || moves.length < 2 || !moves.every((m) => UCI.test(m)) || !rating || !isMotif(motif)) continue;
    out.push({ id, fen, moves, rating, motif });
  }
  return out;
}

const parts = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });

/** What the reader is given: the position after the opponent's move, that
 *  move, and the line to find (ours, theirs, ours…). */
export function problemOf(p: Puzzle): { fen: string; last: string; line: string[] } {
  const c = new Chess(p.fen);
  c.move(parts(p.moves[0]));
  return { fen: c.fen(), last: p.moves[0], line: p.moves.slice(1) };
}

/** Is `uci` the move to find? Any mate is right too, as on Lichess: a
 *  problem can end in several. Null when the move isn't legal. */
export function judge(fen: string, expected: string, uci: string): "right" | "wrong" | null {
  const c = new Chess(fen);
  try {
    c.move(parts(uci));
  } catch {
    return null;
  }
  return uci === expected || c.isCheckmate() ? "right" : "wrong";
}

export interface LineMove {
  /** "27." before a white move, "27…" before a black one that opens the
   *  line; empty otherwise. */
  n: string;
  san: string;
  mine: boolean;
}

/** The line in notation, the reader's moves told apart. */
export function lineSans(fen: string, line: readonly string[]): LineMove[] {
  const c = new Chess(fen);
  const out: LineMove[] = [];
  line.forEach((uci, i) => {
    const [, turn, , , , full] = c.fen().split(" ");
    const n = turn === "w" ? `${full}.` : i === 0 ? `${full}…` : "";
    out.push({ n, san: c.move(parts(uci)).san, mine: i % 2 === 0 });
  });
  return out;
}

/** Material the line wins for the side that starts it, in pawns. */
export function gainOf(fen: string, line: readonly string[]): number {
  const c = new Chess(fen);
  const side = c.turn();
  const before = captured(fen).lead;
  for (const m of line) c.move(parts(m));
  const d = captured(c.fen()).lead - before;
  return side === "w" ? d : -d;
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** The pieces a fork attacks after its move, most valuable first. Pawns are
 *  left out: they are attacked all the time. */
export function forkTargets(fen: string, uci: string): { piece: string; sq: string }[] {
  const c = new Chess(fen);
  const m = c.move(parts(uci));
  const out: { piece: string; sq: string }[] = [];
  for (const row of c.board())
    for (const p of row)
      if (p && p.color !== m.color && p.type !== "p" && c.attackers(p.square, m.color).includes(m.to as Square))
        out.push({ piece: p.type, sq: p.square });
  return out.sort((a, b) => VALUE[b.piece] - VALUE[a.piece]);
}

/** One to three stars: how hard a problem is for a reader of this level. */
export function stars(rating: number, level: number): 1 | 2 | 3 {
  return rating < level - 60 ? 1 : rating <= level + 60 ? 2 : 3;
}

// ---------------------------------------------------------------------------
// Which problems to give
// ---------------------------------------------------------------------------

/** A small seeded generator: the same day and level draw the same series on
 *  the reader's phone and computer. */
export function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far from the level problems are drawn. */
export const SPREAD = 90;

/**
 * `n` problems around `level`, easiest first: not seen lately if possible,
 * the closest ratings (with some chance in it), and as many different motifs
 * as there are unless `motif` asks for one.
 */
export function draw(
  pool: readonly Puzzle[],
  opts: { level: number; n: number; seen?: ReadonlySet<string>; motif?: Motif; rng: () => number },
): Puzzle[] {
  const ranked = pool
    .filter((p) => !opts.motif || p.motif === opts.motif)
    .map((p) => {
      const off = Math.abs(p.rating - opts.level);
      // Inside the spread, chance alone decides; outside, distance does.
      const far = off <= SPREAD ? opts.rng() * SPREAD : off;
      return { p, score: far + (opts.seen?.has(p.id) ? 10_000 : 0) };
    })
    .sort((a, b) => a.score - b.score);
  const out: Puzzle[] = [];
  const used = new Map<Motif, number>();
  while (out.length < opts.n && ranked.length) {
    // The best-placed problem among the motifs used least so far.
    const least = Math.min(...ranked.map((x) => used.get(x.p.motif) ?? 0));
    const i = ranked.findIndex((x) => (used.get(x.p.motif) ?? 0) === least);
    // …but not one far off the level only for the sake of variety.
    const j = ranked[i].score > ranked[0].score + 2 * SPREAD ? 0 : i;
    const [{ p }] = ranked.splice(j, 1);
    used.set(p.motif, (used.get(p.motif) ?? 0) + 1);
    out.push(p);
  }
  return out.sort((a, b) => a.rating - b.rating);
}

/** The three-minute race: from easy to hard, a little more each time. */
export function drawRush(pool: readonly Puzzle[], level: number, rng: () => number, n = 40): Puzzle[] {
  const left = [...pool];
  const out: Puzzle[] = [];
  for (let i = 0; i < n && left.length; i++) {
    const want = Math.max(420, level - 350) + i * 25;
    let best = 0;
    let bestScore = Infinity;
    left.forEach((p, k) => {
      const s = Math.abs(p.rating - want) + rng() * 50;
      if (s < bestScore) {
        best = k;
        bestScore = s;
      }
    });
    out.push(left.splice(best, 1)[0]);
  }
  return out;
}
