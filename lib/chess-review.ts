/**
 * A finished game read again (/echecs/#partie=…): each move's worth, the
 * accuracy of both sides, the moments that decided it, and importing a game
 * from its PGN. Pure: the scores come from Stockfish through
 * components/play/chess-analysis.ts, the stored form is GameRecord
 * (lib/chess-records.ts).
 */

import { Chess, type Move } from "chess.js";
import { evalShare, openingOf, START, topicOf, verdict, whiteScore, type Verdict } from "./chess-play";
import type { GameRecord } from "./chess-records";

export const parts = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });
export const uciOf = (m: Pick<Move, "from" | "to" | "promotion">) => m.from + m.to + (m.promotion ?? "");
const cap = (v: number) => Math.max(-10000, Math.min(10000, Math.round(v)));

/** What the engine says of one position: its best move, and the score for
 *  the side to move. */
export interface PlyEval {
  best: string | null;
  score: number;
}

/** Every position of a game, the start first. */
export function positionsOf(g: Pick<GameRecord, "start" | "sans">): { fens: string[]; moves: Move[] } {
  const c = new Chess(g.start);
  const fens = [c.fen()];
  const moves = g.sans.map((s) => {
    const m = c.move(s);
    fens.push(c.fen());
    return m;
  });
  return { fens, moves };
}

/** Moves already made when `start` was reached: numbers stay the game's. */
export function plyOffset(start: string): number {
  const p = start.split(" ");
  return (Number(p[5]) - 1) * 2 + (p[1] === "b" ? 1 : 0);
}
/** "12." or "11…" for the move at `ply`. */
export function moveNumber(start: string, ply: number): string {
  const n = ply + plyOffset(start);
  return `${Math.floor(n / 2) + 1}${n % 2 ? "…" : "."}`;
}

/** The share of a game a score is worth (Lichess's published curve). */
const chances = (cp: number) => 100 / (1 + Math.exp(-0.00368208 * cp));

/** Accuracy of one side from the share lost at each move: the mean of the
 *  plain and the harmonic average, so one blunder shows. */
function accuracy(losses: readonly number[]): number {
  if (!losses.length) return 100;
  const each = losses.map((l) => Math.max(1, Math.min(100, 103.1668 * Math.exp(-0.04354 * l) - 3.1669)));
  const mean = each.reduce((a, b) => a + b, 0) / each.length;
  const harmonic = each.length / each.reduce((a, b) => a + 1 / b, 0);
  return Math.round((mean + harmonic) / 2);
}

export type Quality = "best" | Verdict;
export interface PlyReview {
  ply: number;
  mine: boolean;
  move: Move;
  /** Position before the move. */
  fen: string;
  best: string | null;
  /** The best move in notation, null when it is the one played. */
  better: string | null;
  quality: Quality;
  loss: number;
  /** White's score before and after. */
  before: number;
  after: number;
}

/** Scores of every position → what the record keeps. */
export function analysed(g: GameRecord, evals: readonly PlyEval[]): GameRecord {
  const { fens, moves } = positionsOf(g);
  const curve = evals.map((e, i) => cap(whiteScore(e.score, fens[i].split(" ")[1] as "w" | "b")));
  const next: GameRecord = { ...g, curve, best: evals.map((e) => e.best ?? "-").join(" ") };
  const offset = plyOffset(g.start);
  const lost: [number[], number[]] = [[], []];
  const errs: [number, string][] = [];
  let gift = false;
  moves.forEach((m, i) => {
    const mine = m.color === g.color;
    const before = evals[i].score;
    const after = -evals[i + 1].score;
    lost[mine ? 0 : 1].push(Math.max(0, chances(before) - chances(after)));
    const v = m.san.endsWith("#") ? "good" : verdict(before, after).verdict;
    const bad = v === "mistake" || v === "blunder";
    if (mine && bad) errs.push([i, topicOf(fens[i], Math.floor((i + offset) / 2) + 1, before, after, gift)]);
    gift = !mine && v === "blunder";
  });
  return { ...next, sum: { acc: [accuracy(lost[0]), accuracy(lost[1])], errs } };
}

/** Move by move, null before the analysis. */
export function reviewOf(g: GameRecord): PlyReview[] | null {
  if (!g.curve || !g.best) return null;
  const best = g.best.split(" ");
  const { fens, moves } = positionsOf(g);
  return moves.map((move, ply) => {
    const sign = move.color === "w" ? 1 : -1;
    const before = g.curve![ply];
    const after = g.curve![ply + 1];
    const v = verdict(sign * before, sign * after);
    const b = best[ply] === "-" ? null : best[ply];
    const played = b !== null && uciOf(move).slice(0, 5) === b;
    const mate = move.san.endsWith("#");
    let better: string | null = null;
    if (b && !played && !mate) {
      try {
        better = new Chess(fens[ply]).move(parts(b)).san;
      } catch {
        better = null;
      }
    }
    return {
      ply,
      mine: move.color === g.color,
      move,
      fen: fens[ply],
      best: b,
      better,
      quality: played || mate ? "best" : v.verdict,
      loss: played || mate ? 0 : v.loss,
      before,
      after,
    };
  });
}

/** How many moves of each worth the reader played. */
export function countOf(list: readonly PlyReview[], mine = true): Record<Quality, number> {
  const out: Record<Quality, number> = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  for (const p of list) if (p.mine === mine) out[p.quality]++;
  return out;
}

export interface Moment extends PlyReview {
  /** `yours`: a mistake of the reader; `gift`: one of the opponent;
   *  `mate`: the move that ended it. */
  kind: "yours" | "gift" | "mate";
}

/** The few moves that decided the game, in order: the reader's costliest
 *  mistakes, then the opponent's, then the mate. */
export function momentsOf(list: readonly PlyReview[], max = 5): Moment[] {
  const bad = (p: PlyReview) => p.quality === "mistake" || p.quality === "blunder";
  const byLoss = (a: PlyReview, b: PlyReview) => b.loss - a.loss;
  const last = list.at(-1);
  const mate: Moment[] = last?.move.san.endsWith("#") ? [{ ...last, kind: "mate" }] : [];
  const yours = list.filter((p) => p.mine && bad(p)).sort(byLoss).slice(0, max - mate.length);
  const gifts = list.filter((p) => !p.mine && bad(p)).sort(byLoss).slice(0, Math.max(0, Math.min(2, max - mate.length - yours.length)));
  return [
    ...yours.map((p): Moment => ({ ...p, kind: "yours" })),
    ...gifts.map((p): Moment => ({ ...p, kind: "gift" })),
    ...mate,
  ].sort((a, b) => a.ply - b.ply);
}

/** The game's curve as points in a `w`×`h` box, from the reader's side. */
export function curvePoints(g: Pick<GameRecord, "color">, curve: readonly number[], w: number, h: number): [number, number][] {
  const sign = g.color === "w" ? 1 : -1;
  return curve.map((v, i) => [curve.length > 1 ? (i / (curve.length - 1)) * w : 0, h - (evalShare(sign * v) / 100) * h]);
}

/** The opening's name, or null for a game started elsewhere. */
export const gameOpening = (g: Pick<GameRecord, "start" | "sans">, locale: string): string | null =>
  g.start === START ? openingOf(g.sans, locale) : null;

/** The position around the action, for a small cropped board: the corner
 *  (column and row on the board as shown) of an `n`×`n` window that holds
 *  the squares given. */
export function cropAt(squares: readonly string[], flip: boolean, n = 4): [number, number] {
  const at = squares.map((s) => {
    const f = "abcdefgh".indexOf(s[0]);
    const r = Number(s[1]);
    return flip ? [7 - f, r - 1] : [f, 8 - r];
  });
  const corner = (k: number) => {
    const v = at.map((p) => p[k]);
    // The last square given (where the move lands) is the one kept when the
    // move is longer than the window.
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const mid = hi - lo < n ? (lo + hi) / 2 : v[v.length - 1];
    return Math.max(0, Math.min(8 - n, Math.round(mid - (n - 1) / 2)));
  };
  return [corner(0), corner(1)];
}

// ---------------------------------------------------------------------------
// PGN
// ---------------------------------------------------------------------------

export interface ImportedGame {
  start: string;
  sans: string[];
  white: string;
  black: string;
  /** White's points, null for a game with no result. */
  white1: 0 | 0.5 | 1 | null;
  /** When it was played, in seconds; null without a full date. */
  t: number | null;
}

export const PGN_MAX = 200_000;

/** The games of a PGN text, at most `max`; those chess.js refuses are
 *  counted in `bad`. */
export function readPgn(text: string, max = 50): { games: ImportedGame[]; bad: number } {
  const clean = text.slice(0, PGN_MAX).replace(/\r\n?/g, "\n").trim();
  if (!clean) return { games: [], bad: 0 };
  // A new game starts at a tag line that follows moves.
  const chunks = clean.split(/\n(?=\[Event )/);
  const games: ImportedGame[] = [];
  let bad = 0;
  for (const chunk of chunks.slice(0, max)) {
    const c = new Chess();
    try {
      c.loadPgn(chunk);
    } catch {
      bad++;
      continue;
    }
    const sans = c.history();
    if (!sans.length || sans.length > 600) {
      bad++;
      continue;
    }
    const h = c.getHeaders();
    const name = (s: string | undefined) => (!s || s === "?" ? "" : s.slice(0, 60));
    const d = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(h.UTCDate && !/\?/.test(h.UTCDate) ? h.UTCDate : (h.Date ?? ""));
    const when = d ? Date.UTC(+d[1], +d[2] - 1, +d[3], 12) / 1000 : NaN;
    const mated = c.isCheckmate() ? (c.turn() === "w" ? 0 : 1) : null;
    const res: Record<string, 0 | 0.5 | 1> = { "1-0": 1, "0-1": 0, "1/2-1/2": 0.5 };
    games.push({
      start: h.FEN ? new Chess(h.FEN).fen() : START,
      sans,
      white: name(h.White),
      black: name(h.Black),
      white1: mated ?? res[h.Result ?? ""] ?? (c.isDraw() ? 0.5 : null),
      t: Number.isFinite(when) ? when : null,
    });
  }
  return { games, bad };
}

/** A game as PGN text. */
export function toPgn(g: GameRecord, names: { you: string; opp: string }): string {
  const c = new Chess(g.start);
  const day = new Date(g.t * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
  const white = g.color === "w" ? g.score : 1 - g.score;
  c.setHeader("Event", "The Gardener");
  c.setHeader("Date", day);
  c.setHeader("White", g.color === "w" ? names.you : names.opp);
  c.setHeader("Black", g.color === "b" ? names.you : names.opp);
  c.setHeader("Result", white === 1 ? "1-0" : white === 0 ? "0-1" : "1/2-1/2");
  for (const m of g.sans) c.move(m);
  return c.pgn();
}
