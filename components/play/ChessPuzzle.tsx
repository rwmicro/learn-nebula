"use client";

import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { CHESS_NOTES, sanFor, type ChessTopic } from "@/lib/chess-play";
import { hasChessCard, removeChessCard, saveChessCard } from "@/lib/client/chess-cards";
import {
  clock,
  forkTargets,
  lineSans,
  problemOf,
  stars,
  summary,
  type Motif,
  type Outcome,
  type Puzzle,
  type Train,
} from "@/lib/chess-train";
import { ChessBoard } from "./ChessBoard";
import { ChessIcon, MOTIF_ICON } from "./chess-icons";
import { squareName } from "./chess-labels";
import { LineMoves } from "./LineMoves";
import { useLine } from "./use-line";

// A run of problems on /echecs/ (ChessTraining.tsx picks them): one problem
// at a time, its motif hidden until answered, then what there was to see.
// The first wrong move, or asking for the solution, makes it a miss: it
// becomes a playable card in the review. The three-minute race has no
// explanations: right or wrong, the next one comes, until the third miss.

export type RunKind = "series" | "mixed" | "motif" | "mates" | "misses" | "rush";
export interface Run {
  kind: RunKind;
  items: Puzzle[];
  /** Already answered (the day's series, picked up again). */
  done: Outcome[];
}
export type Notes = Partial<Record<ChessTopic, { href: string; title: string }>>;
type Tr = (k: string, v?: Record<string, string | number>) => string;

const RUSH_MS = 180_000;
const RUSH_MISSES = 3;
/** A problem left open doesn't count for hours in the average. */
const MAX_MS = 600_000;

const topicOfMotif = (m: Motif): ChessTopic => (m.startsWith("mate") ? "kingAttack" : "tactics");

export function Steps({ n, res, current }: { n: number; res: readonly Outcome[]; current?: number }) {
  return (
    <span className="chess-steps" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={res[i] === undefined ? (i === current ? "is-cur" : "") : res[i] ? "is-ok" : "is-ko"}>
          {res[i] !== undefined && <ChessIcon name={res[i] ? "ok" : "x"} />}
        </i>
      ))}
    </span>
  );
}

export function Stars({ n, tr }: { n: number; tr: Tr }) {
  return (
    <span className="chess-stars" role="img" aria-label={tr("chessTrain.stars", { n })}>
      {[1, 2, 3].map((i) => (
        <ChessIcon key={i} name="star" className={i <= n ? "is-on" : undefined} />
      ))}
    </span>
  );
}

/** Seconds since the problem appeared, until `stopped`. */
function Timer({ start, stopped }: { start: number; stopped: number | null }) {
  const [now, setNow] = useState(start);
  useEffect(() => {
    if (stopped !== null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [stopped]);
  return (
    <span className="chess-time">
      <ChessIcon name="clock" />
      {clock(stopped ?? Math.min(MAX_MS, now - start))}
    </span>
  );
}

function Problem({
  p,
  train,
  rush,
  final,
  notes,
  tr,
  locale,
  onAnswer,
  onNext,
}: {
  p: Puzzle;
  train: Train;
  rush: boolean;
  /** The last one of the run: the button leads to the end screen. */
  final: boolean;
  notes: Notes;
  tr: Tr;
  locale: string;
  /** Once per problem; `ms` is the time it took. */
  onAnswer: (ok: Outcome, ms: number) => void;
  onNext: () => void;
}) {
  const [{ fen, last, line: moves }] = useState(() => problemOf(p));
  const [start] = useState(() => Date.now());
  const [level] = useState(train.elo);
  const [result, setResult] = useState<{ ok: Outcome; ms: number } | null>(null);
  const [hint, setHint] = useState(0);
  const topic = topicOfMotif(p.motif);
  const note = notes[topic];
  const slug = CHESS_NOTES[topic];
  const [card, setCard] = useState<"none" | "made" | "auto">(() => (hasChessCard(slug, fen) ? "made" : "none"));
  const nextRef = useRef<HTMLButtonElement>(null);

  const keep = (how: "made" | "auto") => {
    if (!note || card !== "none") return;
    const side = tr(fen.split(" ")[1] === "w" ? "chess.whiteToPlay" : "chess.blackToPlay");
    const sans = lineSans(fen, moves).map((m) => `${m.n && `${m.n} `}${sanFor(m.san, locale)}`);
    const ok = saveChessCard({
      slug,
      note,
      task: { fen, line: moves, last, motif: p.motif },
      question: `${side} ${tr("chess.cardQ")}`,
      answer: `<b>${sans.join(" ")}</b> · ${tr(`chessTrain.m_${p.motif}`)}`,
    });
    if (ok) setCard(how);
  };

  const settle = (ok: Outcome) => {
    if (result) return;
    const ms = Math.min(MAX_MS, Date.now() - start);
    setResult({ ok, ms });
    onAnswer(ok, ms);
    if (ok === 0 && !rush) keep("auto");
  };
  const line = useLine({
    fen,
    line: moves,
    last,
    label: tr("chess.boardAria"),
    squareLabel: squareName(tr),
    onWrong: () => settle(0),
    onSolved: () => settle(hint ? 2 : 1),
  });

  // In the race the next problem comes by itself.
  const answered = result !== null;
  useEffect(() => {
    if (!rush || !answered) return;
    const id = setTimeout(onNext, result?.ok ? 500 : 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rush, answered]);
  useEffect(() => {
    if (line.over && !rush) nextRef.current?.focus({ preventScroll: true });
  }, [line.over, rush]);

  const askHint = () => {
    const n = Math.min(3, hint + 1);
    setHint(n);
    line.setHint(n === 2 ? 1 : n === 3 ? 2 : 0);
  };

  const status = line.wrong
    ? tr("chessTrain.notThat")
    : result?.ok === 0
      ? tr("chessTrain.missed")
      : hint === 1
        ? tr("chessTrain.hintMotif", { m: tr(`chessTrain.a_${p.motif}`) })
        : hint === 2
          ? tr("chessTrain.hintPiece")
          : hint === 3
            ? tr("chessTrain.hintMove")
            : line.played.length
              ? tr("chessTrain.keepOn")
              : tr("chessTrain.method");

  const row = result && summary(train, start + result.ms).rows.find((r) => r.motif === p.motif);
  const forked = p.motif === "fork" ? forkTargets(fen, moves[0]) : [];
  const delta = train.elo - level;

  return (
    <div className="chess-problem">
      <div className="chess-main">
        <ChessBoard {...line.board} />
      </div>
      <div className="chess-problem-side">
        {!line.over || rush ? (
          <>
            <p className="chess-problem-meta">
              <span>
                <i className={`chess-dot is-${line.side}`} aria-hidden="true" />
                <b>{tr(line.side === "w" ? "chessTrain.turnW" : "chessTrain.turnB")}</b>
              </span>
              {!rush && (
                <span>
                  <Stars n={stars(p.rating, level)} tr={tr} />
                  <Timer start={start} stopped={result?.ms ?? null} />
                </span>
              )}
            </p>
            <h2>{tr("chessTrain.find")}</h2>
            <p className={`chess-problem-text${line.wrong ? " is-ko" : ""}`} role="status">
              {rush && !line.wrong ? tr("chessTrain.rushText") : status}
            </p>
            {!rush && (
              <>
                <div className="chess-pair">
                  <button type="button" className="chess-btn" disabled={hint === 3} onClick={askHint}>
                    <ChessIcon name="bulb" />
                    {tr(hint ? "chess.hintMore" : "chess.hint")}
                  </button>
                  <button
                    type="button"
                    className="chess-btn"
                    onClick={() => {
                      settle(0);
                      line.show();
                    }}
                  >
                    <ChessIcon name="eye" />
                    {tr("chessTrain.solution")}
                  </button>
                </div>
                <p className="chess-problem-foot">
                  <span>
                    <ChessIcon name="eye" />
                    {tr("chessTrain.hidden")}
                  </span>
                  <span>{tr("chessTrain.rating", { n: p.rating })}</span>
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <div className="chess-found" role="status">
              <span className={`chess-tile${result?.ok ? "" : " is-ko"}`}>
                <ChessIcon name={MOTIF_ICON[p.motif]} />
              </span>
              <span>
                <h2>{tr(result?.ok ? "chessTrain.seen" : "chessTrain.lost", { m: tr(`chessTrain.a_${p.motif}`) })}</h2>
                <small>
                  {forked.length > 1
                    ? tr("chessTrain.attacks", { list: forked.map((f) => `${tr(`chess.p_${f.piece}`)} ${f.sq}`).join(", ") })
                    : tr(`chessTrain.d_${p.motif}`)}
                </small>
              </span>
            </div>
            <LineMoves fen={fen} line={line.played} locale={locale} tr={tr} />
            <div className="chess-stats">
              <span>
                <ChessIcon name={delta < 0 ? "down" : "up"} className={delta < 0 ? "is-red" : "is-green"} />
                <b>{train.elo}</b>
                <small>{delta ? tr("chessTrain.points", { n: `${delta > 0 ? "+" : "−"}${Math.abs(delta)}` }) : tr("chessTrain.unmoved")}</small>
              </span>
              <span>
                <ChessIcon name="clock" className="is-blue" />
                <b>{clock(result?.ms ?? 0)}</b>
                <small>{tr("chessTrain.yourTime")}</small>
              </span>
              <span>
                <ChessIcon name={MOTIF_ICON[p.motif]} className="is-amber" />
                <b>{row?.pct ?? 0} %</b>
                <small>{tr(`chessTrain.m_${p.motif}`)}</small>
              </span>
            </div>
            {result?.ok === 2 && <p className="chess-problem-text">{tr("chessTrain.withHint")}</p>}
            {card === "auto" && (
              <p className="chess-kept">
                <ChessIcon name="cards" />
                <span>{tr("chessTrain.autoCard")}</span>
                <button
                  type="button"
                  className="chess-link"
                  onClick={() => {
                    removeChessCard(slug, fen);
                    setCard("none");
                  }}
                >
                  {tr("chessTrain.removeCard")}
                </button>
              </p>
            )}
            {note && (
              <a className="chess-card chess-note-link" href={note.href}>
                <ChessIcon name="book" className="is-blue" />
                <b>{note.title}</b>
                <span aria-hidden="true">›</span>
              </a>
            )}
            <button ref={nextRef} type="button" className="chess-btn chess-btn--pri chess-next" onClick={onNext}>
              {tr(final ? "chessTrain.finish" : "chessTrain.nextOne")}
              <ChessIcon name="next" />
            </button>
            {note && card !== "auto" && (
              <p className="chess-problem-more">
                <button type="button" className="chess-btn chess-btn--quiet" disabled={card !== "none"} onClick={() => keep("made")}>
                  <ChessIcon name={card === "none" ? "cards" : "ok"} />
                  {tr(card === "none" ? "chessTrain.toCard" : "chessTrain.carded")}
                </button>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function ChessRun({
  run,
  train,
  notes,
  onAnswer,
  onRushEnd,
  onClose,
  onAgain,
}: {
  run: Run;
  train: Train;
  notes: Notes;
  onAnswer: (p: Puzzle, ok: Outcome, ms: number) => void;
  onRushEnd: (solved: number) => void;
  onClose: () => void;
  onAgain: () => void;
}) {
  const locale = useLocale();
  const tr: Tr = (k, v) => t(k, v, locale);
  const rush = run.kind === "rush";
  const [i, setI] = useState(run.done.length);
  const [res, setRes] = useState<Outcome[]>(run.done);
  const [ended, setEnded] = useState(false);
  const [bestBefore] = useState(train.rush);
  const [start] = useState(() => Date.now());
  const [left, setLeft] = useState(RUSH_MS);
  const top = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLHeadingElement>(null);

  const solved = res.filter(Boolean).length;
  const misses = res.length - solved;
  const end = () => {
    if (ended) return;
    setEnded(true);
    if (rush) onRushEnd(solved);
  };

  useEffect(() => {
    // Below the floating header on a phone, the board whole on the screen.
    if (window.innerWidth < 640) top.current?.scrollIntoView({ block: "start", behavior: "instant" });
    else window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  useEffect(() => {
    if (!rush || ended) return;
    const id = setInterval(() => setLeft(Math.max(0, RUSH_MS - (Date.now() - start))), 250);
    return () => clearInterval(id);
  }, [rush, ended, start]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (rush && left === 0) end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rush, left]);
  useEffect(() => {
    if (ended) endRef.current?.focus({ preventScroll: true });
  }, [ended]);

  const next = () => {
    if (i + 1 >= run.items.length || (rush && misses >= RUSH_MISSES)) end();
    else setI(i + 1);
  };

  const p = run.items[i];
  if (ended || !p) {
    const best = rush && solved > bestBefore;
    return (
      <div className="chess chess-run chess-run-end" ref={top} data-pagefind-ignore>
        <span className="chess-tile is-big">
          <ChessIcon name={rush ? "bolt" : "trophy"} />
        </span>
        <h2 ref={endRef} tabIndex={-1}>
          {rush ? tr("chessTrain.endRush", { n: solved }) : tr("chessTrain.endRun", { ok: solved, n: res.length })}
        </h2>
        {!rush && <Steps n={res.length} res={res} />}
        <p>
          {rush
            ? best
              ? tr("chessTrain.newBest")
              : tr("chessTrain.best", { n: Math.max(bestBefore, solved) })
            : tr("chessTrain.endLevel", { e: train.elo })}
        </p>
        <div className="chess-btns">
          <button type="button" className="chess-btn chess-btn--pri" onClick={onClose}>
            {tr("chessTrain.back")}
          </button>
          {run.kind !== "misses" && (
            <button type="button" className="chess-btn" onClick={onAgain}>
              {tr(rush ? "chessTrain.again" : "chessTrain.more")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="chess chess-run" ref={top} data-pagefind-ignore>
      <div className="chess-run-top">
        <button type="button" className="chess-round" aria-label={tr("chessTrain.close")} onClick={onClose}>
          <ChessIcon name="x" />
        </button>
        <div>
          <b>{rush ? clock(left) : tr("chessTrain.puzzleN", { i: i + 1, n: run.items.length })}</b>
          {rush ? (
            <small>
              {tr("chessTrain.rushScore", { n: solved })} · {tr("chessTrain.rushLives", { n: Math.max(0, RUSH_MISSES - misses) })}
            </small>
          ) : (
            <Steps n={run.items.length} res={res} current={i} />
          )}
        </div>
      </div>
      <Problem
        key={`${p.id} ${i}`}
        p={p}
        train={train}
        rush={rush}
        final={i + 1 >= run.items.length}
        notes={notes}
        tr={tr}
        locale={locale}
        onAnswer={(ok, ms) => {
          setRes((r) => [...r, ok]);
          onAnswer(p, ok, ms);
        }}
        onNext={next}
      />
    </div>
  );
}
