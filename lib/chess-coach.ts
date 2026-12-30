/**
 * The question asked to the coach about one move (/echecs/#pourquoi=…): the
 * prompt, made of what Stockfish found and what the board shows, and the
 * check of the answer. A small model invents moves and figures: an answer
 * naming a move nobody can play, or a score Stockfish never gave, is not
 * shown (`doubtOf`). Pure.
 */
import { evalLabel } from "./chess-play";
import { impossibleMove } from "./chess-explain";
import { ASK_LANG_NAMES } from "./ask-prompts";

export interface CoachFacts {
  /** The position the question is about. */
  fen: string;
  side: "w" | "b";
  /** "5…Cxd5", with what it does; the same for the two others. */
  played: string;
  allows: string | null;
  better: string;
  /** White's score, in centipawns, after the move and after the better one. */
  after: number;
  before: number;
  /** The game's moves up to there, in the reader's notation. */
  moves: string;
}

export const COACH_MAX = 220;

export function coachSystem(f: CoachFacts, locale: string): string {
  const who = f.side === "w" ? "les Blancs" : "les Noirs";
  return [
    "Tu es un entraîneur d'échecs patient. Tu réponds à un joueur débutant sur un coup de sa partie.",
    `Le joueur a ${who}.`,
    `Coups de la partie : ${f.moves || "aucun"}.`,
    `Position avant son coup (FEN) : ${f.fen}`,
    `Son coup : ${f.played}.`,
    f.allows ? `Ce que ce coup permet à l'adversaire : ${f.allows}.` : "",
    `Le meilleur coup selon Stockfish : ${f.better}.`,
    `Évaluation : ${evalLabel(f.before, "en")} avant, ${evalLabel(f.after, "en")} après son coup (positif : les Blancs sont mieux).`,
    "Règles :",
    "- Deux ou trois phrases courtes, sans liste ni titre.",
    "- Appuie-toi seulement sur ces faits. N'invente ni coup, ni variante, ni chiffre.",
    "- Si tu ne sais pas, dis-le.",
    `- Réponds en ${ASK_LANG_NAMES[locale] ?? "français"}, avec la même notation des coups.`,
  ]
    .filter(Boolean)
    .join("\n");
}

const SCORE = /[+\-−–]\s?\d{1,2}[.,]\d{1,2}(?!\d)/g;

export type Doubt = { why: "move"; move: string } | { why: "score" };

/** What is wrong with an answer, null when nothing is. `fens`: every
 *  position it may talk about; `scores`: White's, in centipawns. */
export function doubtOf(answer: string, fens: readonly string[], scores: readonly number[], locale: string): Doubt | null {
  const move = impossibleMove(answer, fens, locale);
  if (move) return { why: "move", move };
  for (const m of answer.matchAll(SCORE)) {
    const v = Number(m[0].replace(/[−–]/g, "-").replace(/\s/g, "").replace(",", "."));
    // Either side's point of view is a fair way to put it.
    if (!scores.some((s) => Math.abs(Math.abs(s / 100) - Math.abs(v)) < 0.15)) return { why: "score" };
  }
  return null;
}
