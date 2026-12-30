"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { fromLink } from "@/lib/chess-positions";
import { evalLabel, evalShare, parsePrefs, PREFS_KEY, sanFor, type ChessTopic } from "@/lib/chess-play";
import { factsOf, sayFacts, standing } from "@/lib/chess-explain";
import { COACH_MAX, coachSystem, doubtOf, type Doubt } from "@/lib/chess-coach";
import { momentsOf, moveNumber, parts, positionsOf, reviewOf, uciOf, type PlyReview } from "@/lib/chess-review";
import type { GameRecord } from "@/lib/chess-records";
import { useGames } from "@/lib/client/chess-games";
import { aiRoute, generateOnDevice, isEngine, type AiRoute } from "@/lib/client/garden-ai";
import { analyse, reviewEngine, useAnalysis } from "./chess-analysis";
import { ChessBoard } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import { CardButton, Waiting } from "./ChessGame";
import type { Notes } from "./ChessPuzzle";
import { BackLink, ByStockfish, Crop, EvalStrip, Mv, Transport, levelName, ltr, useTop, type Tr } from "./chess-ui";

// "#pourquoi=<id>.<ply>": why a move was a mistake. What the reader's move
// does, what it allows, what was better, and how far the scale tips: facts
// from Stockfish and the board (lib/chess-explain.ts), no model. A question
// goes to the reader's own AI engine (garden-ai.ts), and its answer is
// checked before it is shown (lib/chess-coach.ts).

const SEQUEL = 6;

interface Step {
  uci: string;
  san: string;
  fen: string;
  before: string;
}
const steps = (fen: string, line: readonly string[]): Step[] => {
  const c = new Chess(fen);
  const out: Step[] = [];
  for (const u of line) {
    const before = c.fen();
    try {
      out.push({ uci: u, san: c.move(parts(u)).san, fen: c.fen(), before });
    } catch {
      break;
    }
  }
  return out;
};
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** From "you are ahead" to "they are ahead": the two moves on it. */
function Scale({ p, g, tr, locale }: { p: PlyReview; g: GameRecord; tr: Tr; locale: string }) {
  const mine = (v: number) => (g.color === "w" ? evalShare(v) : 100 - evalShare(v));
  // Toi devant is the start of the line, whichever colour the reader has.
  const at = (v: number) => 100 - mine(v);
  const a = at(p.before);
  const b = at(p.after);
  return (
    <div
      className="chess-scale"
      role="img"
      aria-label={`${sanFor(p.better ?? "", locale)} : ${evalLabel(p.before, locale)}, ${sanFor(p.move.san, locale)} : ${evalLabel(p.after, locale)}`}
    >
      <div className={`chess-scale-bar is-${g.color}`}>
        <i style={{ insetInlineStart: `${a}%` }} className="is-best" />
        <i style={{ insetInlineStart: `${b}%` }} className="is-yours" />
      </div>
      <p>
        <small>{tr("chessCoach.youAhead")}</small>
        <small>{tr("chessCoach.even")}</small>
        <small>{tr(g.color === "w" ? "chessCoach.blackAhead" : "chessCoach.whiteAhead")}</small>
      </p>
    </div>
  );
}

function Sequel({ g, p, tr, locale, onClose }: { g: GameRecord; p: PlyReview; tr: Tr; locale: string; onClose: () => void }) {
  const [line, setLine] = useState<Step[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(1);
  const start = p.ply + 1;
  useEffect(() => {
    let live = true;
    const fen = positionsOf(g).fens[p.ply + 1];
    void reviewEngine()
      .then((e) => e.go(fen, { depth: 14, movetime: 2500 }))
      .then(({ line: pv }) => live && setLine(steps(fen, pv.slice(0, SEQUEL))))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [g, p.ply]);
  const s = line?.[Math.min(at, line.length) - 1];
  const pos = useMemo(() => new Chess(s?.fen ?? positionsOf(g).fens[p.ply + 1]), [s, g, p.ply]);
  const flip = g.color === "b";
  if (failed || (line && !line.length))
    return (
      <p className="chess-error" role="alert">
        {tr("chessPos.loadError")}
      </p>
    );
  return (
    <div className="chess-problem">
      <div className="chess-main">
        <ChessBoard pos={pos} flip={flip} label={tr("chess.boardAria")} squareLabel={squareName(tr)} last={s ? { from: s.uci.slice(0, 2), to: s.uci.slice(2, 4) } : null} />
      </div>
      <div className="chess-problem-side">
        {line && line.length > 1 && (
          <ol className="chess-strips">
            {line.map((x, i) => (
              <li key={i}>
                <button type="button" aria-current={i + 1 === at ? "step" : undefined} onClick={() => setAt(i + 1)}>
                  <Crop fen={x.fen} flip={flip} around={[x.uci.slice(0, 2), x.uci.slice(2, 4)]} mark={[x.uci.slice(0, 2), x.uci.slice(2, 4)]} />
                  <Mv n={moveNumber(g.start, start + i)} san={x.san} locale={locale} />
                </button>
              </li>
            ))}
          </ol>
        )}
        <h2 className="chess-xl2" role="status">
          {s ? <Mv n={moveNumber(g.start, start + at - 1)} san={s.san} locale={locale} /> : tr("chess.thinking")}
        </h2>
        {s && <p className="chess-idea">{upper(sayFacts(factsOf(s.before, s.uci), g.color, tr))}.</p>}
        {line && <Transport at={Math.min(at, line.length)} max={line.length} start={1} onGo={setAt} tr={tr} />}
        <a className="chess-btn chess-btn--pri chess-wide" href={fromLink(positionsOf(g).fens[p.ply + 1], [], { color: g.color, level: g.level })}>
          <ChessIcon name="play" />
          {tr("chessCoach.defend")}
        </a>
        <button type="button" className="chess-btn chess-wide" onClick={onClose}>
          {tr("chessCoach.backWhy")}
        </button>
      </div>
    </div>
  );
}

interface Exchange {
  q: string;
  a: string | null;
  doubt: Doubt | null;
  failed?: boolean;
}

function Questions({ g, p, rows, notes, tr, locale }: { g: GameRecord; p: PlyReview; rows: { label: string; n: string; san: string; text: string }[]; notes: Notes; tr: Tr; locale: string }) {
  const [talk, setTalk] = useState<Exchange[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [route, setRoute] = useState<AiRoute | null>(null);
  const [prefs] = useState(() => {
    try {
      return parsePrefs(localStorage.getItem(PREFS_KEY));
    } catch {
      return parsePrefs(null);
    }
  });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const ask = async (q: string) => {
    if (!q || busy) return;
    const r = await aiRoute(locale);
    setRoute(r);
    if (!isEngine(r)) {
      if (r === "download") window.dispatchEvent(new CustomEvent("gk:ai-setup", { detail: { for: "chess" } }));
      return;
    }
    setText("");
    setBusy(true);
    setTalk((s) => [...s, { q, a: null, doubt: null }]);
    const { fens, moves } = positionsOf(g);
    const say = (i: number) => (rows[i] ? `${rows[i].n}${sanFor(rows[i].san, locale)}, ${rows[i].text}` : "");
    const line = moves.slice(0, p.ply).map((m, i) => `${m.color === "w" || i === 0 ? moveNumber(g.start, i) : ""}${sanFor(m.san, locale)}`);
    const system = coachSystem(
      { fen: p.fen, side: g.color, played: say(0), allows: rows.length > 2 ? say(1) : null, better: say(rows.length - 1), before: p.before, after: p.after, moves: line.slice(-24).join(" ") },
      locale,
    );
    const ctrl = new AbortController();
    abort.current = ctrl;
    let a: string | null = null;
    try {
      a = await generateOnDevice({
        route: r,
        system,
        prompt: q,
        history: talk.filter((x) => x.a && !x.doubt).flatMap((x) => [{ role: "user" as const, content: x.q }, { role: "assistant" as const, content: x.a! }]),
        lang: locale,
        maxTokens: COACH_MAX,
        signal: ctrl.signal,
      });
    } catch {
      setBusy(false);
      return;
    }
    a = a?.trim() || null;
    // Every position the answer may be about: before, after, one move
    // further on each side, and the game's own.
    const near = [p.fen, fens[p.ply + 1]];
    for (const u of [p.best, g.best?.split(" ")[p.ply + 1]]) {
      try {
        const c = new Chess(u === p.best ? p.fen : fens[p.ply + 1]);
        if (u && u !== "-") {
          c.move(parts(u));
          near.push(c.fen());
        }
      } catch {
        /* no such reply */
      }
    }
    const doubt = a && prefs.doubt ? doubtOf(a, [...near, ...fens], [p.before, p.after], locale) : null;
    setTalk((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, a, doubt, failed: !a } : x)));
    setBusy(false);
  };

  const topic = (g.sum?.errs.find(([ply]) => ply === p.ply)?.[1] ?? "puzzles") as ChessTopic;
  const note = notes[topic];
  if (!prefs.ai)
    return (
      <p className="chess-quiet">
        {tr("chessCoach.off")}{" "}
        <a className="chess-link is-garden" href="#coach">
          {tr("chessCoach.settings")}
        </a>
      </p>
    );
  return (
    <section className="chess-talk" id="chess-talk" aria-label={tr("chessCoach.ask")}>
      {talk.map((x, i) => (
        <div key={i} className="chess-turnover">
          <p className="chess-asked">{x.q}</p>
          {x.doubt ? (
            <div role="status">
              <h3 className="chess-mid">{tr("chessCoach.rather")}</h3>
              <p className="chess-idea">{x.doubt.why === "move" ? tr("chessCoach.doubtMove", { m: ltr(x.doubt.move) }) : tr("chessCoach.doubtScore")}</p>
              <h4>{tr("chessCoach.sure")}</h4>
              <Rows rows={rows} locale={locale} />
              {note && (
                <a className="chess-btn chess-wide" href={note.href}>
                  <ChessIcon name="book" />
                  {tr("chess.readNote", { title: note.title })}
                </a>
              )}
            </div>
          ) : x.a ? (
            <div role="status">
              <p className="chess-ai-by">
                <b>{tr("chessCoach.fromAi")}</b>
                {prefs.doubt && <small>{tr("chessCoach.checked")}</small>}
              </p>
              <p className="chess-idea">{x.a}</p>
            </div>
          ) : (
            <p className={x.failed ? "chess-error" : "chess-quiet"} role="status">
              {tr(x.failed ? "chessCoach.noAnswer" : "chessCoach.writing")}
            </p>
          )}
        </div>
      ))}
      {!talk.length && (
        <p className="chess-suggest">
          {(["q1", "q2"] as const).map((k) => (
            <button key={k} type="button" className="chess-chip-btn" disabled={busy} onClick={() => void ask(tr(`chessCoach.${k}`))}>
              {tr(`chessCoach.${k}`)}
            </button>
          ))}
        </p>
      )}
      {route && !isEngine(route) && (
        <p className="chess-quiet" role="status">
          {tr(route === "download" ? "chessCoach.needsModel" : "chessCoach.noModel")}
        </p>
      )}
      <form
        className="chess-ask"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text.trim());
        }}
      >
        <input value={text} maxLength={300} placeholder={tr("chessCoach.ask")} aria-label={tr("chessCoach.ask")} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="chess-round-btn is-pri" aria-label={tr("chessCoach.send")} disabled={busy || !text.trim()}>
          <ChessIcon name="next" />
        </button>
      </form>
      <a className="chess-link" href="#coach">
        <ChessIcon name="cog" />
        {tr("chessCoach.who")}
      </a>
    </section>
  );
}

const Rows = ({ rows, locale }: { rows: { label: string; n: string; san: string; text: string }[]; locale: string }) => (
  <dl className="chess-why">
    {rows.map((r) => (
      <div key={r.label}>
        <dt>{r.label}</dt>
        <dd>
          <b>
            <Mv n={r.n} san={r.san} locale={locale} />
          </b>
          <span>{upper(r.text)}.</span>
        </dd>
      </div>
    ))}
  </dl>
);

export function ChessWhy({ id, ply, notes, tr, locale }: { id: string; ply: number; notes: Notes; tr: Tr; locale: string }) {
  const { games } = useGames();
  const g = games.find((x) => x.id === id);
  const list = useMemo(() => (g ? reviewOf(g) : null), [g]);
  const { pct, failed } = useAnalysis(id);
  const [sequel, setSequel] = useState(false);
  const [talking, setTalking] = useState(false);
  const top = useTop(`${id} ${ply} ${sequel}`);
  const p = list?.[ply];
  const needs = !!g && !g.sum;
  useEffect(() => {
    if (needs) analyse(id, true);
  }, [needs, id]);
  const view = useMemo(() => {
    if (!g || !p?.better || !p.best) return null;
    const { fens } = positionsOf(g);
    const reply = g.best!.split(" ")[ply + 1];
    const s = reply && reply !== "-" ? steps(fens[ply + 1], [reply])[0] : undefined;
    const say = (fen: string, uci: string) => sayFacts(factsOf(fen, uci), g.color, tr);
    return {
      pos: new Chess(fens[ply + 1]),
      reply: s,
      rows: [
        { label: tr("chessCoach.yourMove"), n: moveNumber(g.start, ply), san: p.move.san, text: say(p.fen, uciOf(p.move)) },
        ...(s ? [{ label: tr("chessCoach.allows"), n: moveNumber(g.start, ply + 1), san: s.san, text: say(s.before, s.uci) }] : []),
        { label: tr("chessCoach.best"), n: moveNumber(g.start, ply), san: p.better, text: say(p.fen, p.best) },
      ],
    };
  }, [g, p, ply, tr]);

  const back = <BackLink href={`#partie=${id}`}>{tr("chessGames.review")}</BackLink>;
  if (!g || !p || !view)
    return (
      <div className="chess chess-run chess-page" ref={top} data-pagefind-ignore>
        <div className="chess-page-top">{back}</div>
        {needs ? <Waiting pct={pct} failed={failed} tr={tr} onRetry={() => analyse(id, true)} /> : <p>{tr(g ? "chessCoach.nothing" : "chessGames.gone")}</p>}
      </div>
    );
  const moments = momentsOf(list!).filter((m) => m.kind === "yours");
  const at = moments.findIndex((m) => m.ply === ply);
  const next = moments[at + 1];
  const s = standing(p.after, g.color);
  const { reply } = view;
  return (
    <div className="chess chess-run chess-page" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        {back}
        {at >= 0 && moments.length > 1 && <small>{tr("chessCoach.momentOf", { i: at + 1, n: moments.length })}</small>}
      </div>
      {sequel ? (
        <Sequel g={g} p={p} tr={tr} locale={locale} onClose={() => setSequel(false)} />
      ) : (
        <div className="chess-problem chess-whyy">
          <h2 className="chess-xl2 chess-why-title">{tr("chessCoach.whyNot", { m: ltr(`${moveNumber(g.start, ply)}${sanFor(p.move.san, locale)}`) })}</h2>
          <div className="chess-main">
            <EvalStrip white={p.after} flip={g.color === "b"} label={tr("chess.evalAria", { v: evalLabel(p.after, locale) })} />
            <ChessBoard
              pos={view.pos}
              flip={g.color === "b"}
              label={tr("chess.boardAria")}
              squareLabel={squareName(tr)}
              bad={[p.move.from, p.move.to]}
              arrow={reply ? { from: reply.uci.slice(0, 2), to: reply.uci.slice(2, 4), tone: "threat" } : null}
            />
          </div>
          <div className="chess-problem-side">
            <p className="chess-idea">{tr(`chessCoach.s_${s}`, { o: g.level ? "Stockfish" : levelName(g, tr) })}</p>
            <Scale p={p} g={g} tr={tr} locale={locale} />
            <Rows rows={view.rows} locale={locale} />
            <button type="button" className="chess-btn chess-btn--pri chess-wide" onClick={() => setSequel(true)}>
              {tr("chessCoach.sequel")}
              <ChessIcon name="next" />
            </button>
            <div className="chess-pair">
              <a className="chess-btn" href={fromLink(p.fen, [], { color: g.color, level: g.level })}>
                <ChessIcon name="rep" />
                {tr("chessGames.replayHere")}
              </a>
              <button type="button" className="chess-btn" aria-expanded={talking} onClick={() => setTalking(!talking)}>
                <ChessIcon name="chat" />
                {tr("chessCoach.question")}
              </button>
            </div>
            {talking && <Questions key={ply} g={g} p={p} rows={view.rows} notes={notes} tr={tr} locale={locale} />}
            <div className="chess-row chess-links">
              <CardButton key={ply} g={g} p={p} notes={notes} tr={tr} locale={locale} quiet />
              {next && (
                <a className="chess-link is-garden" href={`#pourquoi=${id}.${next.ply}`}>
                  {tr("chessCoach.nextMoment")}
                  <ChessIcon name="next" />
                </a>
              )}
            </div>
            <ByStockfish tr={tr} />
          </div>
        </div>
      )}
    </div>
  );
}
