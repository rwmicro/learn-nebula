"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { CHESS_NOTES, evalLabel, sanFor, type ChessTopic } from "@/lib/chess-play";
import { fromLink } from "@/lib/chess-positions";
import { countOf, momentsOf, moveNumber, positionsOf, reviewOf, toPgn, uciOf, type Moment, type PlyReview } from "@/lib/chess-review";
import { factsOf, sayFacts } from "@/lib/chess-explain";
import { editGame, removeGame, toRedo, type GameRecord } from "@/lib/chess-records";
import { updateGames, useGames } from "@/lib/client/chess-games";
import { hasChessCard, saveChessCard } from "@/lib/client/chess-cards";
import { analyse, useAnalysis } from "./chess-analysis";
import { ChessBoard } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import type { Notes } from "./ChessPuzzle";
import {
  BackLink,
  ByStockfish,
  Crop,
  EvalStrip,
  GameCurve,
  Mv,
  Parts,
  Sheet,
  Transport,
  count,
  gameDay,
  gameTitle,
  levelName,
  ltr,
  resultWord,
  useTop,
  type Tr,
} from "./chess-ui";

// One game of the list: what it comes down to ("#partie=<id>"), then move by
// move ("#partie=<id>.<n>", n moves played). The analysis may still be
// running (chess-analysis.ts): the page fills in when it ends.

const QUALITY_TONE = { best: "green", good: "soft", inaccuracy: "amber", mistake: "amber", blunder: "red" } as const;
const bad = (p: PlyReview | undefined) => !!p && p.mine && p.quality !== "best" && p.quality !== "good" && !!p.better;

export function makeGameCard(g: GameRecord, p: PlyReview, notes: Notes, tr: Tr, locale: string): boolean {
  const topic = (g.sum?.errs.find(([ply]) => ply === p.ply)?.[1] ?? "puzzles") as ChessTopic;
  const note = notes[topic];
  if (!note || !p.best || !p.better) return false;
  const prev = p.ply > 0 ? uciOf(positionsOf(g).moves[p.ply - 1]) : undefined;
  return saveChessCard({
    slug: CHESS_NOTES[topic],
    note,
    task: { fen: p.fen, line: [p.best], last: prev?.slice(0, 4), had: p.move.san, day: new Date(g.t * 1000).toISOString().slice(0, 10) },
    question: `${tr(p.move.color === "w" ? "chess.whiteToPlay" : "chess.blackToPlay")} ${tr("chess.cardQ")}`,
    answer: `<b>${sanFor(p.better, locale)}</b> · ${tr("chess.cardA", { m: sanFor(p.move.san, locale) })}`,
  });
}
const topicFor = (g: GameRecord, ply: number) => (g.sum?.errs.find(([p]) => p === ply)?.[1] ?? "puzzles") as ChessTopic;

export function CardButton({ g, p, notes, tr, locale, quiet }: { g: GameRecord; p: PlyReview; notes: Notes; tr: Tr; locale: string; quiet?: boolean }) {
  const topic = topicFor(g, p.ply);
  const [made, setMade] = useState(() => hasChessCard(CHESS_NOTES[topic], p.fen));
  if (!notes[topic] || !p.better) return null;
  return (
    <button type="button" className={quiet ? "chess-link" : "chess-btn"} disabled={made} onClick={() => setMade(makeGameCard(g, p, notes, tr, locale))}>
      <ChessIcon name={made ? "ok" : "cards"} />
      {tr(made ? "chessTrain.carded" : quiet ? "chessTrain.toCard" : "chessGames.card")}
    </button>
  );
}

/** What there is to say about one moment, in a line. */
function momentText(m: Moment, g: GameRecord, tr: Tr, locale: string): string {
  if (m.kind === "gift") return tr("chessGames.gift", { o: levelNameOrBot(g, tr) });
  if (m.kind === "mate") return tr(m.mine ? "chessGames.youMate" : "chessGames.theyMate");
  return tr("chessGames.passed", { m: ltr(`${moveNumber(g.start, m.ply)}${sanFor(m.better ?? "", locale)}`) });
}
const levelNameOrBot = (g: GameRecord, tr: Tr) => (g.level ? "Stockfish" : levelName(g, tr));

function Options({ g, tr, locale, onClose }: { g: GameRecord; tr: Tr; locale: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const last = useMemo(() => positionsOf(g), [g]);
  const end = last.moves.at(-1)!;
  const opp = g.level ? `Stockfish (${levelName(g, tr)})` : levelName(g, tr);
  /** The first moves, up to the reader's turn after the fourth one. */
  const again = useMemo(() => {
    let n = Math.min(8, last.moves.length);
    while (n > 0 && last.moves[n - 1].color === g.color) n--;
    return n > 2 ? fromLink(g.start, last.moves.slice(0, n).map(uciOf), { color: g.color, level: g.level }) : null;
  }, [g, last]);
  const item = (icon: "copy" | "pen" | "rep" | "trash", title: string, sub: string) => (
    <>
      <ChessIcon name={icon} />
      <span>
        <b>{title}</b>
        <small>{sub}</small>
      </span>
    </>
  );
  return (
    <Sheet
      title={gameTitle(g, tr, locale)}
      closeLabel={tr("chess.endClose")}
      onClose={onClose}
    >
      <div className="chess-options-head">
        <Crop fen={last.fens.at(-1)!} flip={g.color === "b"} around={[end.to]} mark={[end.from, end.to]} />
        <p className="chess-quiet">
          {resultWord(g.score, tr)}, {levelName(g, tr)}, {gameDay(g.t, locale)}
        </p>
      </div>
      <div className="chess-options">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(toPgn(g, { you: tr("chess.you"), opp })).then(
              () => setCopied(true),
              () => {},
            );
          }}
        >
          {item("copy", tr(copied ? "chess.copied" : "chessGames.copy"), tr("chessGames.copySub"))}
        </button>
        <button type="button" aria-expanded={note !== null} onClick={() => setNote(note === null ? (g.note ?? "") : null)}>
          {item("pen", tr(g.note ? "chessGames.noteEdit" : "chessGames.note"), tr("chessGames.noteSub"))}
        </button>
        {note !== null && (
          <div className="chess-options-note">
            <textarea className="chess-field" rows={3} maxLength={500} value={note} aria-label={tr("chessGames.note")} onChange={(e) => setNote(e.target.value)} />
            <button
              type="button"
              className="chess-btn chess-btn--pri"
              onClick={(e) => {
                updateGames((s) =>
                  editGame(s, g.id, (x) => {
                    const { note: _old, ...rest } = x;
                    void _old;
                    return note.trim() ? { ...rest, note: note.trim() } : rest;
                  }),
                );
                e.currentTarget.closest("dialog")?.close();
              }}
            >
              {tr("chessGames.save")}
            </button>
          </div>
        )}
        {again && <a href={again}>{item("rep", tr("chessGames.sameOpening"), tr(g.color === "w" ? "chessGames.asWhite" : "chessGames.asBlack"))}</a>}
      </div>
      <button
        type="button"
        className="chess-link is-danger chess-delete"
        onClick={() => {
          if (!sure) return setSure(true);
          updateGames((s) => removeGame(s, g.id));
          location.hash = "#parties";
        }}
      >
        <ChessIcon name="trash" />
        {tr(sure ? "chessGames.deleteSure" : "chessGames.delete")}
      </button>
    </Sheet>
  );
}

function Review({ g, list, tr, locale }: { g: GameRecord; list: PlyReview[]; tr: Tr; locale: string }) {
  const moments = useMemo(() => momentsOf(list), [list]);
  const left = toRedo([g]).length;
  const n = countOf(list);
  const [mine, theirs] = g.sum!.acc;
  const slips = n.mistake + n.blunder;
  const title =
    slips === 0
      ? tr("chessGames.clean")
      : g.score === 1
        ? count(tr, "chessGames.missed", slips)
        : count(tr, "chessGames.slips", slips);
  const cells = [
    { n: n.best, tone: "green", k: "best" },
    { n: n.good, tone: "soft", k: "good" },
    { n: n.inaccuracy, tone: "amber", k: "inaccuracy" },
    { n: slips, tone: "red", k: "mistake" },
  ].filter((c, i) => c.n || i < 2);
  return (
    <>
      <header className="chess-game-head">
        <h2 className="chess-xl2">{title}</h2>
        <p className="chess-quiet">
          {tr(g.score === 1 ? "chessGames.wonIn" : g.score === 0 ? "chessGames.lostIn" : "chessGames.drawnIn", {
            n: Math.ceil(g.sans.length / 2),
            l: levelName(g, tr),
            d: gameDay(g.t, locale),
          })}
        </p>
        {g.note && <blockquote className="chess-remark">{g.note}</blockquote>}
      </header>
      <div className="chess-game-cols">
        <div>
          <GameCurve
            g={g}
            label={tr("chess.curve")}
            dots={moments.filter((m) => m.kind !== "mate").map((m) => ({ ply: m.ply, tone: m.kind === "yours" ? QUALITY_TONE[m.quality] : "blue" }))}
            onPick={(i) => (location.hash = `#partie=${g.id}.${i}`)}
          />
          <p className="chess-curve-legend">
            <span>
              <i className="chess-key is-amber" aria-hidden="true" />
              {tr("chessGames.keyYours")}
            </span>
            <span>
              <i className="chess-key is-blue" aria-hidden="true" />
              {tr("chessGames.keyTheirs", { o: levelNameOrBot(g, tr) })}
            </span>
          </p>
          <ol className="chess-moment-list">
            {moments.map((m) => {
              const sign = g.color === "w" ? 1 : -1;
              const d = (sign * (m.after - m.before)) / 100;
              return (
                <li key={m.ply}>
                  <a href={m.kind === "yours" ? `#pourquoi=${g.id}.${m.ply}` : `#partie=${g.id}.${m.ply + 1}`}>
                    <Crop
                      fen={m.kind === "yours" ? m.fen : positionsOf(g).fens[m.ply + 1]}
                      flip={g.color === "b"}
                      around={m.kind === "yours" && m.best ? [m.best.slice(0, 2), m.best.slice(2, 4)] : [m.move.from, m.move.to]}
                      arrow={m.kind === "yours" && m.best ? [m.best.slice(0, 2), m.best.slice(2, 4)] : undefined}
                      mark={m.kind === "yours" ? undefined : [m.move.from, m.move.to]}
                    />
                    <span>
                      <b>
                        <Mv n={moveNumber(g.start, m.ply)} san={m.move.san} locale={locale} />
                      </b>
                      <small>{momentText(m, g, tr, locale)}</small>
                    </span>
                    <em className={d >= 0 ? "is-up" : `is-${QUALITY_TONE[m.quality]}`} dir={locale === "ar" && m.kind !== "mate" && Math.abs(d) < 50 ? "ltr" : undefined}>
                      {m.kind === "mate" ? tr("chessGames.mate") : Math.abs(d) >= 50 ? tr("chessGames.mate") : evalLabel(Math.round(d * 100), locale)}
                    </em>
                  </a>
                </li>
              );
            })}
          </ol>
        </div>
        <div>
          <div className="chess-stack">
            {left > 0 && (
              <a className="chess-btn chess-btn--pri" href={`#erreurs=${g.id}`}>
                <ChessIcon name="rep" />
                {count(tr, "chessGames.redo", left)}
              </a>
            )}
            <a className={`chess-btn${left ? "" : " chess-btn--pri"}`} href={`#partie=${g.id}.0`}>
              <ChessIcon name="play" />
              {tr("chessGames.moveByMove")}
            </a>
          </div>
          <p className="chess-acc">
            <span>
              <b>{mine} %</b>
              <small>{tr("chessGames.yourAcc")}</small>
            </span>
            <span>
              <b>{theirs} %</b>
              <small>{g.level ? `Stockfish, ${levelName(g, tr)}` : levelName(g, tr)}</small>
            </span>
          </p>
          <Parts
            tall
            label={cells.map((c) => `${tr(`chessGames.q_${c.k}`)} : ${c.n}`).join(", ")}
            parts={cells.map((c) => ({
              n: c.n,
              tone: c.tone,
              label: (
                <>
                  <b>{c.n}</b> {tr(`chessGames.q_${c.k}`)}
                </>
              ),
            }))}
          />
        </div>
      </div>
    </>
  );
}

function Moves({ g, list, at, onGo, notes, tr, locale }: { g: GameRecord; list: PlyReview[] | null; at: number; onGo: (n: number) => void; notes: Notes; tr: Tr; locale: string }) {
  const { fens, moves } = useMemo(() => positionsOf(g), [g]);
  const flip = g.color === "b";
  const p = list?.[at - 1];
  // A mistake is shown before it was played, with the better move drawn.
  const missed = bad(p);
  const m = moves[at - 1];
  const pos = useMemo(() => new Chess(fens[missed ? at - 1 : at]), [fens, at, missed]);
  const white = g.curve?.[at] ?? 0;
  const rail = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const box = rail.current;
    const cur = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && cur) box.scrollTo({ left: cur.offsetLeft - box.clientWidth / 2 + cur.offsetWidth / 2, behavior: "smooth" });
  }, [at]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]") || (e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (e.key === "ArrowLeft" && at > 0) onGo(at - 1);
      else if (e.key === "ArrowRight" && at < moves.length) onGo(at + 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, moves.length, onGo]);

  const num = at > 0 ? moveNumber(g.start, at - 1) : "";
  const said = useMemo(() => {
    if (!m) return tr("chessGames.fromStart");
    if (missed && p?.best) return sayFacts(factsOf(p.fen, p.best), g.color, tr);
    return sayFacts(factsOf(fens[at - 1], uciOf(m)), g.color, tr);
  }, [m, missed, p, fens, at, g.color, tr]);
  const color = p ? QUALITY_TONE[p.quality] : "grey";

  return (
    <div className="chess-problem chess-replay">
      <div className="chess-main">
        <EvalStrip white={white} flip={flip} label={tr("chess.evalAria", { v: evalLabel(white, locale) })} />
        <ChessBoard
          pos={pos}
          flip={flip}
          label={tr("chess.boardAria")}
          squareLabel={squareName(tr)}
          last={m && !missed ? { from: m.from, to: m.to } : null}
          bad={m && missed ? [m.from, m.to] : undefined}
          arrow={missed && p?.best ? { from: p.best.slice(0, 2), to: p.best.slice(2, 4), tone: "good" } : null}
          badge={missed && p?.best ? { sq: p.best.slice(2, 4), ok: true } : null}
        />
      </div>
      <div className="chess-problem-side">
        <p className="chess-rail" ref={rail} dir="ltr">
          {moves.map((x, i) => {
            const q = list?.[i];
            return (
              <button key={i} type="button" aria-current={i + 1 === at ? "step" : undefined} className={q && bad(q) ? `is-${QUALITY_TONE[q.quality]}` : undefined} onClick={() => onGo(i + 1)}>
                {(x.color === "w" || i === 0) && moveNumber(g.start, i)}
                {sanFor(x.san, locale)}
              </button>
            );
          })}
        </p>
        <div className="chess-move-head">
          <h2 className="chess-xl2">{m ? <Mv n={num} san={m.san} locale={locale} /> : tr("chessGames.start")}</h2>
          {p && <strong className={`is-${color}`}>{tr(missed && g.score === 1 && p.after * (flip ? -1 : 1) > 0 ? "chessGames.chance" : `chessGames.v_${p.quality}`)}</strong>}
        </div>
        <p className="chess-idea" role="status">
          {missed && p?.better ? (
            <>
              <b>
                <Mv n={num} san={p.better} locale={locale} />
              </b>{" "}
              {tr("chessGames.would", { x: said })}
            </>
          ) : (
            m ? `${said.charAt(0).toUpperCase()}${said.slice(1)}.` : said
          )}
        </p>
        {missed && p && (
          <>
            <div className="chess-duo">
              <a className="chess-btn chess-btn--pri" href={fromLink(p.fen, [], { color: g.color, level: g.level })}>
                <ChessIcon name="rep" />
                {tr("chessGames.replayHere")}
              </a>
              <CardButton key={p.ply} g={g} p={p} notes={notes} tr={tr} locale={locale} />
            </div>
            <a className="chess-link is-garden" href={`#pourquoi=${g.id}.${p.ply}`}>
              <ChessIcon name="bulb" />
              {tr("chessCoach.why")}
            </a>
          </>
        )}
        <Transport at={at} max={moves.length} onGo={onGo} tr={tr} />
      </div>
    </div>
  );
}

export function ChessGame({ id, at, notes, tr, locale }: { id: string; at: number | null; notes: Notes; tr: Tr; locale: string }) {
  const { games } = useGames();
  const g = games.find((x) => x.id === id);
  const [ply, setPly] = useState(at ?? 0);
  const [sheet, setSheet] = useState(false);
  const { pct, failed } = useAnalysis(id);
  const top = useTop(`${id} ${at === null}`);
  const list = useMemo(() => (g ? reviewOf(g) : null), [g]);
  const needs = !!g && !g.sum;
  useEffect(() => {
    if (needs) analyse(id, true);
  }, [needs, id]);
  // Moving through the game stays one entry of the history.
  const go = useMemo(
    () => (n: number) => {
      setPly(n);
      history.replaceState(null, "", `#partie=${id}.${n}`);
    },
    [id],
  );

  if (!g)
    return (
      <div className="chess chess-run chess-page" ref={top} data-pagefind-ignore>
        <BackLink href="#parties">{tr("chessGames.tab")}</BackLink>
        <p>{tr("chessGames.gone")}</p>
      </div>
    );
  const shown = Math.min(ply, g.sans.length);
  return (
    <div className="chess chess-run chess-page" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        {at === null ? <BackLink href="#parties">{tr("chessGames.tab")}</BackLink> : <BackLink href={`#partie=${id}`}>{tr("chessGames.review")}</BackLink>}
        <span>
          {at !== null && <small>{tr("chessGames.moveOf", { i: Math.ceil(shown / 2), n: Math.ceil(g.sans.length / 2) })}</small>}
          <button type="button" className="chess-round-btn" aria-label={tr("chessGames.options")} onClick={() => setSheet(true)}>
            <ChessIcon name="more" />
          </button>
        </span>
      </div>
      {!list && <Waiting pct={pct} failed={failed} onRetry={() => analyse(id, true)} tr={tr} />}
      {at !== null ? (
        <Moves g={g} list={list} at={shown} onGo={go} notes={notes} tr={tr} locale={locale} />
      ) : list ? (
        <Review g={g} list={list} tr={tr} locale={locale} />
      ) : (
        <a className="chess-btn chess-wide" href={`#partie=${id}.0`}>
          <ChessIcon name="play" />
          {tr("chessGames.moveByMove")}
        </a>
      )}
      {list && <ByStockfish tr={tr} />}
      {sheet && <Options g={g} tr={tr} locale={locale} onClose={() => setSheet(false)} />}
    </div>
  );
}

/** Stockfish is reading the game. */
export function Waiting({ pct, failed, onRetry, tr }: { pct: number | null; failed: boolean; onRetry?: () => void; tr: Tr }) {
  if (failed)
    return (
      <p className="chess-error" role="alert">
        {tr("chessPos.loadError")}{" "}
        {onRetry && (
          <button type="button" className="chess-link" onClick={onRetry}>
            {tr("chessTrain.retry")}
          </button>
        )}
      </p>
    );
  return (
    <div className="chess-waiting">
      <p>
        <b>{tr("chessGames.reading")}</b>
        <small>{pct ?? 0} %</small>
      </p>
      <span className="chess-bar" role="progressbar" aria-label={tr("chessGames.reading")} aria-valuenow={pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${pct ?? 0}%` }} />
      </span>
      <small>{tr("chessGames.leave")}</small>
    </div>
  );
}
