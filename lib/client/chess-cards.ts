/**
 * Review cards made on /echecs/: a mistake from a game (ChessPlay.tsx) or a
 * problem (ChessPuzzle.tsx), saved as a question of the chess note that
 * teaches it. `task` makes it playable in the review
 * (components/review/ChessCard.tsx); the two pictures are what the lists show.
 */
import { boardSvg } from "../chess-play";
import { addQuestion, loadNoteDeck, removeQuestion, saveNoteDeck, type ChessTask } from "../note-quiz";

/** One card per position: the same mistake made twice is one card. */
export const chessCardId = (fen: string) => `chess-${fen.split(" ").slice(0, 2).join("-").replace(/\//g, "")}`;

/** False when storage is blocked. */
export function saveChessCard(card: {
  slug: string;
  note: { href: string; title: string };
  task: ChessTask;
  /** The question under the board, and the answer (HTML). */
  question: string;
  answer: string;
}): boolean {
  const { fen, line } = card.task;
  const flip = fen.split(" ")[1] === "b";
  try {
    const deck = loadNoteDeck(localStorage, card.slug);
    saveNoteDeck(
      localStorage,
      card.slug,
      addQuestion(
        deck,
        chessCardId(fen),
        {
          q: `${boardSvg(fen, { flip })}<p>${card.question}</p>`,
          a: `${boardSvg(fen, { flip, arrow: [line[0].slice(0, 2), line[0].slice(2, 4)] })}<p>${card.answer}</p>`,
          url: card.note.href,
          title: card.note.title,
          chess: card.task,
        },
        null,
      ),
    );
    window.dispatchEvent(new CustomEvent("gk:activity", { detail: { kind: "card" } }));
    return true;
  } catch {
    return false;
  }
}

export function hasChessCard(slug: string, fen: string): boolean {
  try {
    return !!loadNoteDeck(localStorage, slug).items[chessCardId(fen)];
  } catch {
    return false;
  }
}

export function removeChessCard(slug: string, fen: string): void {
  try {
    saveNoteDeck(localStorage, slug, removeQuestion(loadNoteDeck(localStorage, slug), chessCardId(fen)));
  } catch {
    /* storage blocked: there was no card */
  }
}
