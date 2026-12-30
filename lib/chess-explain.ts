/**
 * What a move does, in facts the board itself proves: no model writes these
 * (the coach of /echecs/, components/play/ChessWhy.tsx). Each fact is a
 * message key (`chessCoach.f_*`) and the pieces it names; the sentences live
 * in the messages. Stockfish says which moves to describe, chess.js what
 * they do.
 */

import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { sanFor } from "./chess-play";
import { parts } from "./chess-review";

export interface NamedPiece {
  piece: PieceSymbol;
  sq: string;
  color: Color;
}
export type Fact =
  | { k: "mate" | "castle" | "check" | "centre" }
  | { k: "fork"; a: NamedPiece; b: NamedPiece }
  | { k: "take" | "takeFree" | "trade" | "attack" | "guard" | "save"; a: NamedPiece }
  | { k: "promote" }
  | { k: "develop" | "place"; a: NamedPiece };

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

const other = (c: Color): Color => (c === "w" ? "b" : "w");

/** Would `by` win something by taking on `sq`? A cheap test: the piece is
 *  worth more than its cheapest attacker, or nothing protects it. */
function hanging(c: Chess, sq: Square, by: Color): boolean {
  const p = c.get(sq);
  if (!p || p.color === by) return false;
  const attackers = c.attackers(sq, by);
  if (!attackers.length) return false;
  if (!c.attackers(sq, p.color).length) return true;
  return Math.min(...attackers.map((a) => VALUE[c.get(a)!.type])) < VALUE[p.type];
}

/** What the move does, the most telling fact first (two at most). */
export function factsOf(fen: string, uci: string): Fact[] {
  const before = new Chess(fen);
  const c = new Chess(fen);
  let m;
  try {
    m = c.move(parts(uci));
  } catch {
    return [];
  }
  const them = other(m.color);
  const to = m.to as Square;
  const me: NamedPiece = { piece: m.promotion ?? m.piece, sq: m.to, color: m.color };
  if (c.isCheckmate()) return [{ k: "mate" }];
  const out: Fact[] = [];
  if (m.promotion) out.push({ k: "promote" });

  // Pieces the moved one attacks and could really win.
  const targets: NamedPiece[] = [];
  const safe = !hanging(c, to, them);
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.color !== them || p.type === "p") continue;
      if (!c.attackers(p.square, m.color).includes(to)) continue;
      const worth = p.type === "k" || VALUE[p.type] > VALUE[m.piece] || !c.attackers(p.square, them).length;
      if (worth) targets.push({ piece: p.type, sq: p.square, color: p.color });
    }
  targets.sort((a, b) => VALUE[b.piece] - VALUE[a.piece]);
  const taken: NamedPiece | null = m.captured
    ? { piece: m.captured, sq: m.isEnPassant() ? m.to[0] + m.from[1] : m.to, color: them }
    : null;

  // A piece worth far more than its protector still forks when taking it
  // back costs less than what it wins.
  if (targets.length > 1 && (safe || VALUE[targets[1].piece] > VALUE[m.piece]))
    out.push({ k: "fork", a: targets[0], b: targets[1] });
  if (taken) {
    const back = c.attackers(to, them).length > 0;
    const k = !back || VALUE[taken.piece] > VALUE[m.piece] ? "takeFree" : VALUE[taken.piece] === VALUE[m.piece] && m.piece !== "p" ? "trade" : "take";
    out.push({ k, a: taken });
  }
  if (out.length < 2 && c.inCheck() && !out.some((f) => f.k === "fork")) out.push({ k: "check" });
  if (m.isKingsideCastle() || m.isQueensideCastle()) out.push({ k: "castle" });
  if (!out.length && hanging(before, m.from as Square, them) && safe) out.push({ k: "save", a: me });
  if (out.length < 2 && !out.some((f) => f.k === "fork" || f.k === "check")) {
    const t = targets.find((x) => x.piece !== "k");
    if (t) out.push({ k: "attack", a: t });
  }
  if (!out.length) {
    // A piece of ours that was hanging and no longer is.
    for (const row of before.board())
      for (const p of row)
        if (p && p.color === m.color && p.type !== "k" && p.square !== m.from && !out.length && hanging(before, p.square, them) && !hanging(c, p.square, them))
          out.push({ k: "guard", a: { piece: p.type, sq: p.square, color: p.color } });
  }
  if (!out.length) {
    if (m.piece === "p" && /^[cdef][45]$/.test(m.to)) out.push({ k: "centre" });
    else if ("nb".includes(m.piece) && /[18]/.test(m.from[1])) out.push({ k: "develop", a: { ...me, sq: m.from } });
    else out.push({ k: "place", a: { ...me, sq: m.from } });
  }
  return out.slice(0, 2);
}

type Tr = (k: string, v?: Record<string, string | number>) => string;

/** The facts as a verb phrase ("attacks your queen d8 and gives check"),
 *  to follow the move's name; pieces are "your" or plain from the reader's
 *  side. */
export function sayFacts(facts: readonly Fact[], reader: Color, tr: Tr): string {
  const name = (p: NamedPiece) => `${tr(`chessCoach.${p.color === reader ? "your" : "their"}_${p.piece}`)} \u2066${p.sq}\u2069`;
  const said = facts.map((f) => tr(`chessCoach.f_${f.k}`, { a: "a" in f ? name(f.a) : "", b: "b" in f ? name(f.b) : "" }));
  return said.length > 1 ? tr("chessCoach.and", { x: said[0], y: said[1] }) : (said[0] ?? "");
}

/** How a score reads, for the reader's side: words, never a number. */
export type Standing = "won" | "better" | "even" | "worse" | "lost";
export function standing(white: number, reader: Color): Standing {
  const v = reader === "w" ? white : -white;
  return v >= 300 ? "won" : v >= 70 ? "better" : v > -70 ? "even" : v > -300 ? "worse" : "lost";
}

// ---------------------------------------------------------------------------
// The answers of a model, checked against the board
// ---------------------------------------------------------------------------

const LETTERS: Record<string, Record<string, string>> = {
  fr: { R: "K", D: "Q", T: "R", F: "B", C: "N" },
  es: { R: "K", D: "Q", T: "R", A: "B", C: "N" },
};
const MOVE = /(?:\b\d+\s*(?:\.{1,3}|…)\s*)?\b(O-O-O|O-O|0-0-0|0-0|[KQRBNDTFCA]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBNDTFCA])?)[+#]?(?![\w])/g;

/** Moves a text names (a bare square such as "f7" counts as a pawn move
 *  only when it is written after a move number). */
export function movesIn(text: string, locale: string): string[] {
  const map = LETTERS[locale];
  const out = new Set<string>();
  for (const m of text.matchAll(MOVE)) {
    const s = m[1].replace(/0/g, "O");
    const numbered = /^\d+\s*(?:\.|…)/.test(m[0]);
    if (/^[a-h][1-8]$/.test(s) && !numbered) continue;
    out.add(map && !s.startsWith("O") ? s.replace(/[A-Z]/g, (c) => map[c] ?? c) : s);
  }
  return [...out];
}

/** The first move named that can't be played from any of the positions the
 *  answer is about; null when all can. */
export function impossibleMove(text: string, fens: readonly string[], locale: string): string | null {
  const legal = new Set<string>();
  const strip = (s: string) => s.replace(/[+#x]/g, "");
  for (const fen of fens) {
    // Both sides: a text often says what the opponent threatens.
    for (const f of [fen, turned(fen)]) {
      if (!f) continue;
      try {
        for (const s of new Chess(f).moves()) legal.add(strip(s));
      } catch {
        /* the other side to move leaves a king in check: skipped */
      }
    }
  }
  for (const s of movesIn(text, locale)) {
    const k = strip(s);
    // "Nbd2" where "Nd2" is enough, or the reverse, is the same move.
    const loose = (x: string) => x.replace(/^([KQRBN])[a-h]?[1-8]?(?=[a-h][1-8])/, "$1");
    if (!legal.has(k) && ![...legal].some((x) => loose(x) === loose(k))) return sanFor(s, locale);
  }
  return null;
}

function turned(fen: string): string | null {
  const p = fen.split(" ");
  if (p.length !== 6) return null;
  return [p[0], p[1] === "w" ? "b" : "w", p[2], "-", p[4], p[5]].join(" ");
}
