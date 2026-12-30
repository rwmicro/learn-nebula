"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { fromLink } from "@/lib/chess-positions";
import { sanFor, verdict } from "@/lib/chess-play";
import { factsOf, sayFacts } from "@/lib/chess-explain";
import { moveNumber, parts, positionsOf, reviewOf, uciOf, type PlyReview } from "@/lib/chess-review";
import { editGame, isArea, toRedo, type GameRecord } from "@/lib/chess-records";
import { updateGames, useGames } from "@/lib/client/chess-games";
import { recordActivity } from "@/lib/personal";
import { reviewEngine } from "./chess-analysis";
import { ChessBoard } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import { CardButton } from "./ChessGame";
import type { Notes } from "./ChessPuzzle";
import { Mv, levelName, ltr, useTop, type Tr } from "./chess-ui";
import { useLine } from "./use-line";

// The reader's own mistakes, played again ("#erreurs", "#erreurs=<area>",
// "#erreurs=<game id>"): the position before each one, until a move as good
// as Stockfish's is found. Any such move counts, not only its first choice.

function One({ g, p, notes, tr, locale, last, onNext }: { g: GameRecord; p: PlyReview; notes: Notes; tr: Tr; locale: string; last: boolean; onNext: () => void }) {
  const [how, setHow] = useState<"found" | "shown" | null>(null);
  const [hint, setHint] = useState(0);
  const [line] = useState(() => [p.best!]);
  const prev = p.ply > 0 ? positionsOf(g).moves[p.ply - 1] : null;
  const nextRef = useRef<HTMLButtonElement>(null);
  const l = useLine({
    fen: p.fen,
    line,
    last: prev ? uciOf(prev).slice(0, 4) : undefined,
    label: tr("chess.boardAria"),
    squareLabel: squareName(tr),
    accept: async (pos, uci) => {
      const c = new Chess(pos);
      c.move(parts(uci));
      if (c.isCheckmate()) return true;
      if (c.isGameOver() || uci === uciOf(p.move)) return false;
      const e = await reviewEngine();
      const { score } = await e.go(c.fen(), { depth: 12, movetime: 1500 });
      const sign = g.color === "w" ? 1 : -1;
      return verdict(sign * p.before, -score).verdict === "good";
    },
    onSolved: () => {
      setHow("found");
      updateGames((s) => editGame(s, g.id, (x) => ({ ...x, redo: [...new Set([...(x.redo ?? []), p.ply])].sort((a, b) => a - b) })));
      try {
        recordActivity("c");
      } catch {
        /* storage blocked */
      }
    },
  });
  useEffect(() => {
    if (l.over) nextRef.current?.focus({ preventScroll: true });
  }, [l.over]);
  const played = l.played[0] ?? p.best!;
  const san = useMemo(() => new Chess(p.fen).move(parts(played)).san, [p.fen, played]);
  const num = moveNumber(g.start, p.ply);
  const had = ltr(`${num}${sanFor(p.move.san, locale)}`);
  return (
    <div className="chess-problem">
      <div className="chess-main">
        <ChessBoard {...l.board} />
      </div>
      <div className="chess-problem-side">
        {!l.over ? (
          <>
            <h2 className="chess-xl2">{tr("chessGames.findBetter", { m: had })}</h2>
            <p className={`chess-idea${l.wrong ? " is-ko" : ""}`} role="status">
              {l.wrong
                ? tr("chessGames.notBetter")
                : l.asking
                  ? tr("chessGames.checking")
                  : hint
                    ? tr(hint === 1 ? "chessTrain.hintPiece" : "chessTrain.hintMove")
                    : prev
                      ? tr("chessGames.justPlayed", { m: ltr(`${moveNumber(g.start, p.ply - 1)}${sanFor(prev.san, locale)}`) })
                      : tr("chessTrain.method")}
            </p>
            <div className="chess-pair">
              <button
                type="button"
                className="chess-btn"
                disabled={hint === 2}
                onClick={() => {
                  setHint(hint + 1);
                  l.setHint((hint + 1) as 1 | 2);
                }}
              >
                <ChessIcon name="bulb" />
                {tr(hint ? "chess.hintMore" : "chess.hint")}
              </button>
              <button
                type="button"
                className="chess-btn"
                onClick={() => {
                  setHow("shown");
                  l.show();
                }}
              >
                <ChessIcon name="eye" />
                {tr("chessTrain.solution")}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="chess-xl2" role="status">
              <Mv n={num} san={san} locale={locale} />
              {how === "found" && <span className="chess-sub">{tr("chessGames.fixed")}</span>}
            </h2>
            <p className="chess-idea">
              {tr("chessGames.thisMove", { x: sayFacts(factsOf(p.fen, played), g.color, tr) })}
              {played !== p.best && p.better && ` ${tr("chessGames.alsoBest", { m: ltr(sanFor(p.better, locale)) })}`}
              {how === "shown" && ` ${tr("chessGames.shownBack")}`}
            </p>
            <button ref={nextRef} type="button" className="chess-btn chess-btn--pri chess-wide" onClick={onNext}>
              {tr(last ? "chessTrain.finish" : "chessGames.nextError")}
              <ChessIcon name="next" />
            </button>
            <div className="chess-row chess-links">
              <a className="chess-link" href={fromLink(p.fen, [], { color: g.color, level: g.level })}>
                <ChessIcon name="play" />
                {tr("chessGames.goOn")}
              </a>
              <CardButton g={g} p={p} notes={notes} tr={tr} locale={locale} quiet />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ChessRedo({ only, notes, tr, locale }: { only: string | null; notes: Notes; tr: Tr; locale: string }) {
  const { games } = useGames();
  const area = isArea(only) ? only : undefined;
  // Drawn when the screen opens: a mistake found again leaves the list.
  const [list, setList] = useState<{ id: string; ply: number }[] | null>(null);
  const [i, setI] = useState(0);
  const top = useTop(i);
  useEffect(() => {
    // Client-only: the list comes from this browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!list && games.length) setList(toRedo(games, area ? { area } : { id: only ?? undefined }).slice(0, 10));
  }, [games, list, area, only]);

  const at = list?.[i];
  const g = at && games.find((x) => x.id === at.id);
  const p = useMemo(() => (g && at ? (reviewOf(g)?.[at.ply] ?? null) : null), [g, at]);
  const back = area ? `#plan=${area}` : only ? `#partie=${only}` : "#parties";
  useEffect(() => {
    // A position with nothing better to find (or a game gone): next.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (at && (!p || !p.best || !p.better)) setI(i + 1);
  }, [at, p, i]);
  const fixed = list?.filter((x) => games.find((y) => y.id === x.id)?.redo?.includes(x.ply)).length ?? 0;

  return (
    <div className="chess chess-run" ref={top} data-pagefind-ignore>
      <div className="chess-run-top">
        <a className="chess-round" href={back} aria-label={tr("chess.endClose")}>
          <ChessIcon name="x" />
        </a>
        {at && g && (
          <div>
            <b>{tr("chessGames.redoTitle")}</b>
            <small>
              {list!.length > 1 && `${i + 1} / ${list!.length} · `}
              {tr("chessGames.moveAgainst", { n: parseInt(moveNumber(g.start, at.ply)), l: levelName(g, tr) })}
            </small>
          </div>
        )}
      </div>
      {g && p?.best && p.better ? (
        <One key={`${g.id} ${p.ply}`} g={g} p={p} notes={notes} tr={tr} locale={locale} last={i + 1 >= list!.length} onNext={() => setI(i + 1)} />
      ) : (
        <div className="chess-run-end">
          <span className="chess-tile is-big">
            <ChessIcon name="ok" />
          </span>
          <h2>{list?.length ? tr("chessGames.fixedN", { a: fixed, b: list.length }) : tr("chessGames.noErrors")}</h2>
          <p>{tr(list && fixed < list.length ? "chessGames.leftOver" : "chessGames.allFixed")}</p>
          <div className="chess-btns">
            <a className="chess-btn chess-btn--pri" href={back}>
              {tr(area ? "chessGames.toPlan" : only ? "chessGames.review" : "chessGames.tab")}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
