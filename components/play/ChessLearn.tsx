"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { dayLines, drillOf, lineById, nameIn, openingById, openingOfLine, siblingLine, stepDays, type Opening, type OpeningLine } from "@/lib/chess-openings";
import { clock, lineStatus, playLine } from "@/lib/chess-records";
import { START, sanFor, verdict } from "@/lib/chess-play";
import { factsOf, sayFacts } from "@/lib/chess-explain";
import { moveNumber, parts } from "@/lib/chess-review";
import { loadLines, updateLines, useLines } from "@/lib/client/chess-games";
import { localDay, recordActivity } from "@/lib/personal";
import { reviewEngine } from "./chess-analysis";
import { ChessBoard } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import type { Notes } from "./ChessPuzzle";
import { playLink } from "./ChessOpenings";
import { Crop, count, ltr, useTop, type Tr } from "./chess-ui";
import { useLine } from "./use-line";

// Playing opening lines on the board: "#apprendre=jour" (what comes back
// today), "#apprendre=<opening>" (what is left of it) or one line. A new line
// is first shown move by move with an arrow, then asked for; found without a
// mistake, it comes back later each time (lib/chess-records.ts playLine).

interface Slip {
  san: string;
  /** The position after it, the reply that punishes it, and what it does. */
  fen: string;
  reply: string | null;
  replySan: string | null;
  text: string;
  /** Not a mistake: a move of another line. */
  other: OpeningLine | null;
}

function Play({ o, l, guide, notes, tr, locale, onDone }: { o: Opening; l: OpeningLine; guide: boolean; notes: Notes; tr: Tr; locale: string; onDone: (clean: boolean) => void }) {
  const [drill] = useState(() => drillOf(o, l));
  const [slip, setSlip] = useState<Slip | null>(null);
  const [helped, setHelped] = useState(false);
  const clean = useRef(true);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const nextRef = useRef<HTMLButtonElement>(null);

  const explain = async (uci: string, pos: string) => {
    const c = new Chess(pos);
    const san = c.move(parts(uci)).san;
    const done = lineRef.current.played;
    const other = siblingLine(o, l, drill.sans.slice(0, done.length), san);
    const base: Slip = { san, fen: c.fen(), reply: null, replySan: null, text: "", other };
    if (other) return setSlip({ ...base, text: tr("chessOpen.otherLine", { a: nameIn(other.name, locale), b: nameIn(l.name, locale) }) });
    if (guide) return;
    clean.current = false;
    setSlip({ ...base, text: tr("chessGames.checking") });
    try {
      const e = await reviewEngine();
      const was = await e.go(pos, { depth: 12, movetime: 1000 });
      const now = await e.go(c.fen(), { depth: 12, movetime: 1000 });
      if (!alive.current) return;
      const v = verdict(was.score, -now.score).verdict;
      const reply = now.best && (v === "mistake" || v === "blunder") ? now.best : null;
      const said = reply ? sayFacts(factsOf(c.fen(), reply), o.side, tr) : "";
      setSlip({
        ...base,
        reply,
        replySan: reply ? new Chess(c.fen()).move(parts(reply)).san : null,
        text: reply ? said : tr("chessOpen.playable"),
      });
    } catch {
      if (alive.current) setSlip({ ...base, text: tr("chessOpen.notLine") });
    }
  };
  const line = useLine({
    fen: drill.fen,
    line: drill.line,
    last: drill.last,
    guide,
    label: tr("chess.boardAria"),
    squareLabel: squareName(tr),
    onWrong: (uci, pos) => void explain(uci, pos),
  });
  const lineRef = useRef(line);
  useEffect(() => {
    lineRef.current = line;
  });
  useEffect(() => {
    if (line.over) nextRef.current?.focus({ preventScroll: true });
  }, [line.over]);
  // A new right move takes the explanation away.
  const n = line.played.length;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSlip(null), [n]);

  const now = drill.sans.slice(0, n);
  const num = (i: number) => moveNumber(drill.fen, i);
  const lastSan = now.at(-1);
  return (
    <div className="chess-problem">
      <div className="chess-main">
        <ChessBoard {...line.board} />
      </div>
      <div className="chess-problem-side">
        {slip ? (
          <>
            <h2 className="chess-xl2" role="status">
              {tr(slip.other ? "chessOpen.elsewhere" : slip.reply ? "chessOpen.punished" : "chessOpen.notThat", { m: ltr(`${num(n)}${sanFor(slip.san, locale)}`) })}
            </h2>
            <div className="chess-slip">
              {slip.reply && (
                <Crop
                  fen={slip.fen}
                  flip={o.side === "b"}
                  around={[slip.reply.slice(0, 2), slip.reply.slice(2, 4)]}
                  arrow={[slip.reply.slice(0, 2), slip.reply.slice(2, 4)]}
                  className="is-threat"
                />
              )}
              <p className="chess-idea">
                {slip.replySan && (
                  <>
                    <b dir="ltr">
                      {num(n + 1)}
                      {sanFor(slip.replySan, locale)}
                    </b>{" "}
                  </>
                )}
                {slip.text}
                {slip.reply && "."}
              </p>
            </div>
            <div className="chess-duo">
              <button type="button" className="chess-btn chess-btn--pri" onClick={() => setSlip(null)}>
                <ChessIcon name="undo" />
                {tr("chessPos.back")}
              </button>
              {notes.openings && (
                <a className="chess-btn" href={notes.openings.href}>
                  <ChessIcon name="book" />
                  {tr("chessPos.note")}
                </a>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="chess-quiet">
              {nameIn(o.name, locale)} · {tr(guide ? "chessOpen.learning" : "chessOpen.recalling")}
            </p>
            <h2 className="chess-xl2">{nameIn(l.name, locale)}</h2>
            <p className="chess-line-moves" dir="ltr">
              {drill.last && `1.${sanFor(new Chess(START).move(parts(drill.last)).san, locale)} `}
              {now.map((s, i) => (
                <span key={i} className={i % 2 === 0 ? "is-mine" : undefined}>
                  {num(i).endsWith(".") && num(i)}
                  {sanFor(s, locale)}{" "}
                </span>
              ))}
              {!line.over && "…"}
            </p>
            <p className="chess-idea" role="status">
              {line.over || guide
                ? tr(`chessOpen.l_${l.id}`)
                : lastSan && n % 2 === 0
                  ? tr("chessOpen.answered", { m: ltr(`${num(n - 1)}${sanFor(lastSan, locale)}`) })
                  : tr("chessOpen.yourLine")}
            </p>
            {line.over ? (
              <button ref={nextRef} type="button" className="chess-btn chess-btn--pri chess-wide" onClick={() => onDone(clean.current && !helped)}>
                {tr(guide ? "chessOpen.nowAlone" : "chessTrain.resume")}
                <ChessIcon name="next" />
              </button>
            ) : (
              !guide && (
                <button
                  type="button"
                  className="chess-btn chess-wide"
                  disabled={line.hint === 2}
                  onClick={() => {
                    setHelped(true);
                    line.setHint(line.hint === 1 ? 2 : 1);
                  }}
                >
                  <ChessIcon name="bulb" />
                  {tr("chess.hint")}
                </button>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function ChessLearn({ what, notes, tr, locale }: { what: string; notes: Notes; tr: Tr; locale: string }) {
  const [queue, setQueue] = useState<{ id: string; guide: boolean }[] | null>(null);
  const [i, setI] = useState(0);
  const [done, setDone] = useState<{ id: string; clean: boolean }[]>([]);
  const [t0, setT0] = useState(0);
  const [ms, setMs] = useState(0);
  const lines = useLines();
  const top = useTop(`${what} ${i}`);
  useEffect(() => {
    // Client-only: drawn once, from this browser's records.
    const l = loadLines();
    const today = localDay();
    const o = openingById(what);
    const ids = what === "jour" ? dayLines(l, today) : o ? o.lines.map((x) => x.id).filter((id) => lineStatus(l, id, today) !== "known") : lineById(what) ? [what] : [];
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQueue(ids.flatMap((id) => (lineStatus(l, id, today) === "new" ? [{ id, guide: true }, { id, guide: false }] : [{ id, guide: false }])));
    setT0(Date.now());
  }, [what]);
  const back = what === "jour" ? "#ouvertures" : `#ouverture=${(openingById(what) ?? openingOfLine(what))?.id ?? ""}`;
  const at = queue?.[i];
  const o = at && openingOfLine(at.id);
  const l = at && lineById(at.id);
  const first = done[0] && openingOfLine(done[0].id);
  const clean = done.filter((d) => d.clean).length;

  const next = (ok: boolean) => {
    if (!at!.guide) {
      updateLines((s) => playLine(s, at!.id, ok, localDay(), Date.now()));
      setDone([...done, { id: at!.id, clean: ok }]);
      try {
        recordActivity("c");
      } catch {
        /* storage blocked */
      }
    }
    setMs(Date.now() - t0);
    setI(i + 1);
  };
  const steps = useMemo(() => [1, 2, 3, 4, 5].map(stepDays), []);
  if (!queue) return <div className="chess chess-run" ref={top} data-pagefind-ignore />;
  return (
    <div className="chess chess-run" ref={top} data-pagefind-ignore>
      <div className="chess-run-top">
        <a className="chess-round" href={back} aria-label={tr("chess.endClose")}>
          <ChessIcon name="x" />
        </a>
        {at && (
          <div>
            <span className="chess-dotline" role="img" aria-label={`${i + 1} / ${queue.length}`}>
              {queue.map((_, k) => (
                <i key={k} className={k < i ? "is-done" : k === i ? "is-cur" : undefined} />
              ))}
            </span>
          </div>
        )}
      </div>
      {at && o && l ? (
        <Play key={`${at.id} ${at.guide}`} o={o} l={l} guide={at.guide} notes={notes} tr={tr} locale={locale} onDone={next} />
      ) : (
        <div className="chess-learnt">
          <h2 className="chess-xl2">{done.length ? count(tr, "chessOpen.done", done.length) : tr("chessOpen.nothing")}</h2>
          {done.length > 0 && (
            <>
              <p className="chess-lead">
                {tr("chessOpen.clean", { a: clean, b: done.length })} <small>{clock(ms)}</small>
              </p>
              <h3 className="chess-mid">{tr("chessOpen.spaced")}</h3>
              <ol className="chess-spacing" aria-hidden="true">
                {steps.map((d, k) => (
                  <li key={d} style={{ ["--s" as string]: `${0.7 + k * 0.45}rem`, flexGrow: k + 1 }}>
                    <i />
                    <small>{tr("chessTrain.daysN", { n: d })}</small>
                  </li>
                ))}
              </ol>
              <ul className="chess-lines">
                {done.map((d) => (
                  <li key={d.id}>
                    <a href={`#ouverture=${openingOfLine(d.id)!.id}`}>
                      <i className={`chess-key is-${d.clean ? "green" : "amber"}`} aria-hidden="true" />
                      <span>
                        <b>{nameIn(lineById(d.id)!.name, locale)}</b>
                        <small>
                          {nameIn(openingOfLine(d.id)!.name, locale)}
                          {!d.clean && `, ${tr("chessOpen.withSlip")}`}
                        </small>
                      </span>
                      <b className={d.clean ? "is-up" : "is-amber"}>{tr("chessTrain.daysN", { n: stepDays(lines.lines[d.id]?.s ?? 0) })}</b>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="chess-stack">
            {first && (
              <a className="chess-btn chess-btn--pri" href={playLink(first)}>
                <ChessIcon name="play" />
                {tr("chessOpen.playIt")}
              </a>
            )}
            <a className={`chess-btn${first ? " chess-btn--quiet" : ""}`} href={back}>
              {tr("chessOpen.finish")}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
