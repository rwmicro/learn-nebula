"use client";

import { useEffect, useRef, useState } from "react";
import { sanFor } from "@/lib/chess-play";
import type { Grade } from "@/lib/srs";
import type { NoteQuestion } from "@/lib/note-quiz";
import { MOTIFS } from "@/lib/chess-records";
import { ChessBoard } from "@/components/play/ChessBoard";
import { ChessIcon } from "@/components/play/chess-icons";
import { squareName } from "@/components/play/chess-labels";
import { LineMoves } from "@/components/play/LineMoves";
import { useLine } from "@/components/play/use-line";
import "@/assets/css/chess-review.css";

// A chess card in a review session (ReviewSession.tsx, loaded on demand): the
// move is played on the board instead of pictured. Finding it shows the
// answer and suggests a grade: "Bien" at the first try, "Difficile" with a
// hint, "À revoir" after a wrong move. The reader still picks the grade.

type Tr = (k: string, v?: Record<string, string | number>) => string;

export default function ChessCard({
  item,
  revealed,
  onFound,
  tr,
  locale,
}: {
  item: NoteQuestion & { chess: NonNullable<NoteQuestion["chess"]> };
  revealed: boolean;
  /** The line was found: show the answer, with this grade suggested. */
  onFound: (suggested: Grade) => void;
  tr: Tr;
  locale: string;
}) {
  const { fen, line: moves, last, had, day, motif } = item.chess;
  const [missed, setMissed] = useState(false);
  const [hinted, setHinted] = useState(false);
  const [found, setFound] = useState(false);
  const line = useLine({
    fen,
    line: moves,
    last,
    label: tr("chess.boardAria"),
    squareLabel: squareName(tr),
    onWrong: () => setMissed(true),
    onSolved: () => {
      setFound(true);
      onFound(missed ? "again" : hinted ? "hard" : "good");
    },
  });

  // Shown without having been found: the line plays itself.
  const { show } = line;
  const shown = useRef(false);
  useEffect(() => {
    if (!revealed || found || shown.current) return;
    shown.current = true;
    show();
  }, [revealed, found, show]);

  const known = MOTIFS.find((m) => m === motif);
  const date = day
    ? new Date(`${day}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" })
    : null;
  return (
    <div className="chess chess-review-card">
      <p className="chess-review-meta">
        <span>
          <i className={`chess-dot is-${line.side}`} aria-hidden="true" />
          {tr(line.side === "w" ? "chessTrain.turnW" : "chessTrain.turnB")}
        </span>
        {date && (
          <span>
            <ChessIcon name="cal" />
            {tr("chessTrain.gameOf", { d: date })}
          </span>
        )}
      </p>
      <ChessBoard {...line.board} />
      {!revealed ? (
        <div className="chess-review-ask">
          <p role="status">
            {line.wrong || missed
              ? tr("chessTrain.notThat")
              : line.played.length
                ? tr("chessTrain.keepOn")
                : had
                  ? tr("chessTrain.cardHad", { m: sanFor(had, locale) })
                  : tr("chessTrain.find")}
          </p>
          <button
            type="button"
            className="chess-link"
            disabled={line.hint === 2}
            onClick={() => {
              setHinted(true);
              line.setHint(line.hint === 0 ? 1 : 2);
            }}
          >
            <ChessIcon name="bulb" />
            {tr(line.hint ? "chess.hintMore" : "chess.hint")}
          </button>
        </div>
      ) : (
        <div className="chess-review-answer">
          <p>
            <b>
              {tr(!found ? "chessTrain.cardShown" : missed ? "chessTrain.cardLate" : hinted ? "chessTrain.cardHinted" : "chessTrain.cardFound")}
            </b>
            {known && ` · ${tr(`chessTrain.m_${known}`)}`}
          </p>
          <LineMoves fen={fen} line={found ? line.played : moves} locale={locale} tr={tr} />
          {had && <p className="chess-review-had">{tr("chess.cardA", { m: sanFor(had, locale) })}</p>}
        </div>
      )}
    </div>
  );
}
