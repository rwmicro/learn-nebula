"use client";

import { useEffect, useRef, useState } from "react";
import { evalLabel, sanFor } from "@/lib/chess-play";
import { clock, lineSans } from "@/lib/chess-train";
import { POSITIONS, nextPosition, tasksDone, type Position } from "@/lib/chess-positions";
import { startPosition, winPosition, type PositionRecords } from "@/lib/chess-records";
import { updatePositions } from "@/lib/client/chess-positions";
import { recordActivity } from "@/lib/personal";
import { Chess } from "chess.js";
import { ChessBoard, PieceIcon } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import type { Notes } from "./ChessPuzzle";
import { MiniBoard } from "./ChessPositions";
import { usePosition } from "./use-position";

// One position to win or hold against Stockfish (use-position.ts plays it):
// what there is to do, whether the goal is still there after each move, the
// move that let it go, and at the end what there was to see.

type Tr = (k: string, v?: Record<string, string | number>) => string;

export const goalKey = (p: Position) =>
  `chessPos.play${p.fen.split(" ")[1] === "w" ? "W" : "B"}${p.goal === "hold" ? "h" : ""}`;

export function ChessPosition({
  p,
  notes,
  records,
  onRecords,
  tr,
  locale,
}: {
  p: Position;
  notes: Notes;
  records: PositionRecords;
  onRecords: (r: PositionRecords) => void;
  tr: Tr;
  locale: string;
}) {
  const top = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLHeadingElement>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    // Below the floating header on a phone, the board whole on the screen.
    if (window.innerWidth < 640) top.current?.scrollIntoView({ block: "start", behavior: "instant" });
    else window.scrollTo({ top: 0, behavior: "instant" });
  }, [round]);

  return (
    <div className="chess chess-run chess-position" ref={top} data-pagefind-ignore>
      <Game
        key={round}
        p={p}
        notes={notes}
        records={records}
        onRecords={onRecords}
        tr={tr}
        locale={locale}
        endRef={endRef}
        onAgain={() => setRound(round + 1)}
      />
    </div>
  );
}

function Game({
  p,
  notes,
  records,
  onRecords,
  tr,
  locale,
  endRef,
  onAgain,
}: {
  p: Position;
  notes: Notes;
  records: PositionRecords;
  onRecords: (r: PositionRecords) => void;
  tr: Tr;
  locale: string;
  endRef: React.RefObject<HTMLHeadingElement | null>;
  onAgain: () => void;
}) {
  const g = usePosition({
    p,
    label: tr("chess.boardAria"),
    squareLabel: squareName(tr),
    onStart: () => {
      onRecords(updatePositions((r) => startPosition(r, p.id)));
      try {
        recordActivity("c");
      } catch {
        /* storage blocked */
      }
    },
    onWon: (moves, alone) => onRecords(updatePositions((r) => winPosition(r, p.id, moves, alone))),
  });
  const note = notes[p.topic];
  const noteHref = note && `${note.href}#${encodeURIComponent(p.section)}`;
  const bot = p.side === "w" ? "b" : "w";
  const { slip, result } = g;

  useEffect(() => {
    if (slip || result) endRef.current?.focus({ preventScroll: true });
  }, [slip, result, endRef]);

  const done = tasksDone(p, g.state);
  const won = new Set(POSITIONS.filter((x) => records[x.id]?.wins).map((x) => x.id));
  const next = result === "won" ? nextPosition(p.id, won) : null;
  const score = (v: number) => evalLabel(v, locale);
  const san = (s: string) => sanFor(s, locale);
  /** "2. e6" or "2… Rd5", as numbered in the game. */
  const numbered = (s: string) => {
    const l = lineSans(p.fen, g.played).at(-1);
    return `${l?.n ? `${l.n} ` : ""}${san(s)}`;
  };
  const replySan = (() => {
    if (!slip?.reply) return null;
    try {
      return new Chess(g.state.fen).move({ from: slip.reply.slice(0, 2), to: slip.reply.slice(2, 4), promotion: slip.reply[4] ?? "q" }).san;
    } catch {
      return null;
    }
  })();

  const tasks = (
    <ul className="chess-tasks">
      {p.tasks.map((k) => (
        <li key={k} className={done[k] ? "is-done" : undefined}>
          <i aria-hidden="true">{done[k] && <ChessIcon name="ok" />}</i>
          {tr(`chessPos.t_${k}`, { n: p.moves ?? 0 })}
          {done[k] && <span className="sr-only"> ✓</span>}
        </li>
      ))}
    </ul>
  );
  const moves = g.played.length > 0 && (
    <p className="chess-line chess-line--scroll" dir="ltr">
      {lineSans(p.fen, g.played)
        .slice(-8)
        .map((m, i, all) => (
          <span key={g.played.length - all.length + i} className={(p.fen.split(" ")[1] === p.side) === m.mine ? "is-mine" : undefined}>
            {m.n && `${m.n} `}
            {san(m.san)}
          </span>
        ))}
    </p>
  );
  const lesson = (
    <section className="chess-card chess-lesson">
      <h3 className="chess-kicker">{tr("chessPos.toSee")}</h3>
      <p>{tr(`chessPos.i_${p.id}`)}</p>
      {noteHref && (
        <a href={noteHref}>
          <ChessIcon name="book" className="is-blue" />
          {tr("chessPos.reread", { t: note.title })}
        </a>
      )}
    </section>
  );

  return (
    <>
      <div className="chess-run-top">
        <a className="chess-round" href="#positions" aria-label={tr("chessTrain.close")}>
          <ChessIcon name="x" />
        </a>
        <div>
          <h2 className="chess-run-title">{tr(`chessPos.n_${p.id}`)}</h2>
          <small>{tr(goalKey(p))}</small>
        </div>
      </div>
      <div className="chess-problem">
        <div className="chess-main">
          <ChessBoard {...g.board} />
        </div>
        <div className="chess-problem-side">
          {g.engine === "error" ? (
            <p className="chess-error" role="alert">
              {tr("chessPos.loadError")}{" "}
              <button type="button" className="chess-link" onClick={onAgain}>
                {tr("chessTrain.retry")}
              </button>
            </p>
          ) : result ? (
            <>
              <div className="chess-found" role="status">
                <span className={`chess-tile${result === "won" ? "" : " is-ko"}`}>
                  <ChessIcon name={result === "won" ? "trophy" : "x"} />
                </span>
                <span>
                  <h2 ref={endRef} tabIndex={-1}>
                    {tr(result === "failed" ? "chessPos.failTitle" : p.goal === "win" ? "chessPos.wonTitle" : "chessPos.heldTitle")}
                  </h2>
                  <small>
                    {result === "failed"
                      ? tr("chessPos.failSub")
                      : `${tr("chessPos.inMoves", { n: g.state.mine })}${g.state.helped ? ` · ${tr("chessPos.withHelp")}` : ""}`}
                  </small>
                </span>
              </div>
              {result === "won" && (
                <>
                  {tasks}
                  <div className="chess-stats">
                    <span>
                      <ChessIcon name="rep" className="is-amber" />
                      <b>{records[p.id]?.tries ?? 1}</b>
                      <small>{tr("chessPos.tries")}</small>
                    </span>
                    <span>
                      <ChessIcon name="clock" className="is-blue" />
                      <b>{clock(g.ms)}</b>
                      <small>{tr("chessPos.thisTime")}</small>
                    </span>
                    <span>
                      <ChessIcon name="trophy" className="is-green" />
                      <b>
                        {won.size} / {POSITIONS.length}
                      </b>
                      <small>{tr("chessPos.positions")}</small>
                    </span>
                  </div>
                </>
              )}
              {lesson}
              {next ? (
                <a className="chess-card chess-next-position" href={`#position=${next.id}`}>
                  <MiniBoard p={next} />
                  <span>
                    <small className="chess-kicker">{tr("chessPos.next")}</small>
                    <b>{tr(`chessPos.n_${next.id}`)}</b>
                    <small>{tr(`chessPos.s_${next.id}`)}</small>
                  </span>
                  <span className="chess-btn chess-btn--pri">{tr("chessPos.play")}</span>
                </a>
              ) : (
                result === "won" && <p className="chess-problem-text">{tr("chessPos.allWon")}</p>
              )}
              <div className="chess-pair">
                <button type="button" className={`chess-btn${result === "failed" ? " chess-btn--pri" : ""}`} onClick={onAgain}>
                  <ChessIcon name="rep" />
                  {tr("chessPos.again")}
                </button>
                {result === "failed" && g.canTakeBack ? (
                  <button type="button" className="chess-btn" onClick={g.takeBack}>
                    <ChessIcon name="undo" />
                    {tr("chessPos.back")}
                  </button>
                ) : (
                  <a className="chess-btn" href="#positions">
                    {tr("chessPos.title")}
                  </a>
                )}
              </div>
            </>
          ) : slip ? (
            <>
              <div className="chess-found" role="status">
                <span className="chess-tile is-warn">
                  <ChessIcon name={p.goal === "win" ? "eq" : "down"} />
                </span>
                <span>
                  <h2 ref={endRef} tabIndex={-1}>
                    {tr(p.goal === "win" ? "chessPos.slipWin" : "chessPos.slipHold")}
                  </h2>
                  <small>{tr(p.goal === "win" ? "chessPos.slipWinSub" : "chessPos.slipHoldSub", { m: numbered(slip.san) })}</small>
                </span>
              </div>
              <ul className="chess-compare">
                <li>
                  <span className="chess-tile is-warn">
                    <ChessIcon name="x" />
                  </span>
                  <span>
                    <b>{tr("chessPos.yours", { m: numbered(slip.san) })}</b>
                    {replySan && <small>{tr("chessPos.replies", { m: san(replySan) })}</small>}
                  </span>
                  <em className="is-warn">{score(slip.score)}</em>
                </li>
                {slip.best && (
                  <li>
                    <span className="chess-tile">
                      <ChessIcon name="ok" />
                    </span>
                    <span>
                      <b>{tr("chessPos.better", { m: numbered(slip.best.san) })}</b>
                    </span>
                    {slip.best.score !== null && <em>{score(slip.best.score)}</em>}
                  </li>
                )}
              </ul>
              <p className="chess-idea">{tr(`chessPos.i_${p.id}`)}</p>
              <div className="chess-pair">
                <button type="button" className="chess-btn chess-btn--pri" onClick={g.takeBack}>
                  <ChessIcon name="undo" />
                  {tr("chessPos.back")}
                </button>
                <button type="button" className="chess-btn" onClick={g.carryOn}>
                  <ChessIcon name="play" />
                  {tr("chessPos.carryOn")}
                </button>
              </div>
              {!g.state.helped && <p className="chess-problem-foot">{tr("chessPos.backNote")}</p>}
            </>
          ) : (
            <>
              <div className="chess-player is-bot">
                <span className="chess-avatar" aria-hidden="true">
                  <PieceIcon piece={`${bot}k`} />
                </span>
                <span className="chess-player-name">
                  <b>{tr(p.goal === "win" ? "chessPos.defends" : "chessPos.attacks")}</b>
                  <small>{tr("chessPos.best")}</small>
                </span>
                <span className={`chess-chip${g.turn === "you" ? " is-ok" : ""}`} role="status">
                  {tr(g.engine === "loading" ? "chessPos.starting" : g.turn === "you" ? "chessPos.turnYou" : "chessPos.turnBot")}
                </span>
              </div>
              <div className={`chess-verdict${g.state.good ? "" : " is-gone"}`}>
                <span className={`chess-tile${g.state.good ? "" : " is-warn"}`}>
                  <ChessIcon name={g.state.good ? "ok" : "eq"} />
                </span>
                <span>
                  <b>{tr(!g.state.good ? "chessPos.gone" : p.goal === "win" ? "chessPos.stillWin" : "chessPos.stillHold")}</b>
                  <small>
                    {!g.state.good
                      ? tr("chessPos.goneSub")
                      : p.moves && !p.tasks.includes("within")
                        ? tr("chessPos.held", { n: g.state.mine, m: p.moves ?? 0 })
                        : tr(p.goal === "win" ? "chessPos.stillWinSub" : "chessPos.stillHoldSub")}
                  </small>
                </span>
                <ChessIcon name="chip" className="is-quiet" />
              </div>
              {g.hint > 0 && (
                <p className="chess-problem-text" role="status">
                  {tr(g.hint === 1 ? "chessPos.hint" : "chessPos.hintMove")}
                </p>
              )}
              {tasks}
              {moves}
              <div className="chess-trio">
                <button type="button" className="chess-btn" disabled={g.turn !== "you" || g.hintBusy || g.hint === 2 || g.engine !== "ok"} onClick={g.askHint}>
                  <ChessIcon name="bulb" />
                  {tr(g.hint ? "chess.hintMore" : "chess.hint")}
                </button>
                <button type="button" className="chess-btn" disabled={!g.canTakeBack} onClick={g.takeBack}>
                  <ChessIcon name="undo" />
                  {tr("chessPos.back")}
                </button>
                {noteHref && (
                  <a className="chess-btn" href={noteHref}>
                    <ChessIcon name="book" />
                    {tr("chessPos.note")}
                  </a>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
