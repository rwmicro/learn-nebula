"use client";

import { useMemo, useState } from "react";
import { Chess } from "chess.js";
import { fromLink } from "@/lib/chess-positions";
import { START, sanFor } from "@/lib/chess-play";
import {
  OPENING_SET,
  agenda,
  branchesOf,
  countLines,
  dayLines,
  gamesIn,
  isOn,
  nameIn,
  type Opening,
  type OpeningShares,
} from "@/lib/chess-openings";
import { moveNumber, uciOf } from "@/lib/chess-review";
import { lineStatus, setOpening, type LineStatus } from "@/lib/chess-records";
import { updateLines, useGames, useLines } from "@/lib/client/chess-games";
import { localDay } from "@/lib/personal";
import { addDays } from "@/lib/srs";
import { ChessBoard } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import type { Notes } from "./ChessPuzzle";
import { BackLink, Crop, Mv, count, useTop, type Tr } from "./chess-ui";

// The openings the reader learns: the repertoire ("#ouvertures"), and one of
// them ("#ouverture=<id>"), as the replies they will meet, wide in proportion
// to how often they are played, with the lines learnt against each. Playing
// a line is ChessLearn.tsx.

const TONE: Record<LineStatus, string> = { known: "green", due: "amber", new: "grey" };

export const openingFen = (o: Opening): string => {
  const c = new Chess();
  for (const s of o.sans.split(" ")) c.move(s);
  return c.fen();
};
/** "1.e4 e5 2.Nf3", in the reader's letters. */
export const written = (sans: readonly string[], locale: string, start = START): string =>
  sans.map((s, i) => `${moveNumber(start, i).endsWith(".") || i === 0 ? moveNumber(start, i) : ""}${sanFor(s, locale)}`).join(" ");
export const playLink = (o: Opening): string => {
  const c = new Chess();
  const u = o.sans.split(" ").map((s) => uciOf(c.move(s)));
  return fromLink(START, u, { color: o.side });
};

export function ChessOpenings({ tr, locale }: { tr: Tr; locale: string }) {
  const lines = useLines();
  const { games } = useGames();
  const today = localDay();
  const top = useTop("openings");
  const mine = OPENING_SET.filter((o) => isOn(lines, o.id));
  const others = OPENING_SET.filter((o) => !isOn(lines, o.id));
  const day = dayLines(lines, today);
  const status = mine.flatMap((o) => o.lines.map((l) => lineStatus(lines, l.id, today))).sort((a, b) => "known due new".indexOf(a) - "known due new".indexOf(b));
  const known = status.filter((s) => s !== "new").length;
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const load = agenda(lines, days);
  const most = Math.max(1, ...load);
  const first = mine.find((o) => o.lines.some((l) => l.id === day[0])) ?? mine[0];
  const names = [...new Set(day.map((id) => mine.find((o) => o.lines.some((l) => l.id === id))!))].map((o) => nameIn(o.name, locale));

  const pick = (o: Opening) => (
    <a key={o.id} className="chess-add" href={`#ouverture=${o.id}`}>
      <Crop fen={openingFen(o)} flip={o.side === "b"} around={o.sq} />
      <span>
        <b>{nameIn(o.name, locale)}</b>
        <small>{tr(o.side === "w" ? "chessOpen.withWhite" : "chessOpen.withBlack")}</small>
      </span>
    </a>
  );
  return (
    <div className="chess chess-run chess-page chess-openings" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href="#entrainer">{tr("chessTrain.tabTrain")}</BackLink>
      </div>
      <h2 className="chess-xl2">{tr("chessOpen.title")}</h2>
      {!mine.length ? (
        <>
          <p className="chess-lead">{tr("chessOpen.intro")}</p>
          <div className="chess-adds">{others.map(pick)}</div>
        </>
      ) : (
        <div className="chess-game-cols">
          <div>
            <section className="chess-today">
              <div>
                <small>{tr("chessOpen.today")}</small>
                {day.length ? (
                  <>
                    <h3>{count(tr, "chessOpen.linesN", day.length)}</h3>
                    <p>{names.join(", ")}</p>
                    <a className="chess-btn" href="#apprendre=jour">
                      <ChessIcon name="play" />
                      {tr("chessOpen.review")}
                    </a>
                  </>
                ) : (
                  <>
                    <h3>{tr("chessOpen.nothing")}</h3>
                    <p>{tr("chessOpen.nothingSub")}</p>
                  </>
                )}
              </div>
              {first && <Crop fen={openingFen(first)} flip={first.side === "b"} around={first.sq} n={5} />}
            </section>
            <h3 className="chess-kicker">{tr("chessOpen.yours")}</h3>
            <ul className="chess-repertoire">
              {mine.map((o) => {
                const c = countLines(o, lines, today);
                const g = gamesIn(o, games);
                return (
                  <li key={o.id}>
                    <a href={`#ouverture=${o.id}`}>
                      <Crop fen={openingFen(o)} flip={o.side === "b"} around={o.sq} />
                      <span>
                        <b>{nameIn(o.name, locale)}</b>
                        <small>
                          {tr(o.side === "w" ? "chessOpen.withWhite" : "chessOpen.withBlack")}
                          {g.all > 0 && `, ${tr("chessOpen.wonOf", { a: g.won, b: g.all })}`}
                        </small>
                      </span>
                      <span className="chess-repertoire-n">
                        <b>{tr("chessTrain.rightOf", { ok: c.known, n: c.all })}</b>
                        {c.due > 0 && <small className="is-amber">{tr("chessOpen.dueN", { n: c.due })}</small>}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <p className="chess-known">
              <b className="chess-xl">{known}</b> {tr("chessOpen.knownOf", { n: status.length })}
            </p>
            <div className="chess-sticks" aria-hidden="true">
              {status.map((s, i) => (
                <i key={i} className={`is-${TONE[s]}`} />
              ))}
            </div>
            <p className="chess-curve-legend">
              {(["known", "due", "new"] as const).map((s) => (
                <span key={s}>
                  <i className={`chess-key is-${TONE[s]}`} aria-hidden="true" />
                  {tr(`chessOpen.k_${s}`)}
                </span>
              ))}
            </p>
            <h3 className="chess-kicker">{tr("chessOpen.week")}</h3>
            <ol className="chess-week-bars">
              {days.map((d, i) => (
                <li key={d}>
                  <b>{load[i] || <span aria-hidden="true">·</span>}</b>
                  <i className={i ? "is-green" : "is-amber"} style={{ ["--h" as string]: load[i] / most }} data-empty={load[i] ? undefined : ""} aria-hidden="true" />
                  <small>{new Date(`${d}T12:00`).toLocaleDateString(locale, { weekday: "short" })}</small>
                </li>
              ))}
            </ol>
            {others.length > 0 && (
              <>
                <h3 className="chess-kicker">{tr("chessOpen.add")}</h3>
                <div className="chess-adds is-small">{others.map(pick)}</div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ChessOpening({ o, shares, notes, tr, locale }: { o: Opening; shares: OpeningShares; notes: Notes; tr: Tr; locale: string }) {
  const lines = useLines();
  const { games } = useGames();
  const today = localDay();
  const top = useTop(o.id);
  const on = isOn(lines, o.id);
  const c = countLines(o, lines, today);
  const g = gamesIn(o, games);
  const branches = useMemo(() => branchesOf(o, shares), [o, shares]);
  const main = branches.filter((b) => b.lines.length);
  const rare = branches.filter((b) => !b.lines.length);
  const covered = main.reduce((s, b) => s + (b.pct ?? 0), 0);
  const [sel, setSel] = useState(o.lines[0].id);
  const line = o.lines.find((l) => l.id === sel)!;
  const view = useMemo(() => {
    const x = new Chess();
    let m = null;
    for (const s of `${o.sans} ${line.sans}`.split(" ")) m = x.move(s);
    return { pos: x, last: m };
  }, [o, line]);
  const prefix = o.sans.split(" ");
  const after = moveNumber(START, prefix.length);
  const toLearn = c.due + (c.all - c.known);

  return (
    <div className="chess chess-run chess-page chess-opening-page" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href="#ouvertures">{tr("chessOpen.title")}</BackLink>
        <span className="chess-chip is-ok">
          <ChessIcon name="ok" />
          <bdi dir="ltr">
            {c.known} / {c.all}
          </bdi>
        </span>
      </div>
      <h2 className="chess-xl2">{nameIn(o.name, locale)}</h2>
      <p className="chess-quiet">
        <bdi dir="ltr">{written(prefix, locale)}</bdi>
        {g.all > 0 && ` · ${tr("chessOpen.wonOf", { a: g.won, b: g.all })}`}
      </p>
      <div className="chess-game-cols chess-opening-cols">
        <section>
          <h3 className="chess-mid">{tr("chessOpen.replies")}</h3>
          <p className="chess-quiet">{tr(shares[o.id] ? "chessOpen.repliesSub" : "chessOpen.repliesNo")}</p>
          <ol className="chess-tree">
            {main.map((b) => (
              <li key={b.san} style={{ ["--w" as string]: `${Math.max(4, Math.min(28, (b.pct ?? 20) * 0.6))}px` }}>
                <p>
                  <b className="chess-mid">
                    <Mv n={after} san={b.san} locale={locale} />
                  </b>
                  {b.pct !== null && <small>{b.pct} %</small>}
                </p>
                <ul>
                  {b.lines.map((l) => {
                    const s = lineStatus(lines, l.id, today);
                    return (
                      <li key={l.id}>
                        <button type="button" aria-pressed={sel === l.id} onClick={() => setSel(l.id)}>
                          <i className={`chess-key is-${TONE[s]}`} aria-hidden="true" />
                          <span>
                            <b>{nameIn(l.name, locale)}</b>
                            <small dir="ltr">{written([...prefix, ...l.sans.split(" ")].slice(0, prefix.length + 4), locale).split(" ").slice(-4).join(" ")}…</small>
                          </span>
                          <small className={s === "due" ? "is-amber" : undefined}>{tr(`chessOpen.st_${s}`)}</small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
          {rare.length > 0 && (
            <details className="chess-rare">
              <summary>
                {tr("chessOpen.rare")} <small>{Math.max(0, 100 - covered)} %</small>
              </summary>
              <p>
                {rare.map((b) => (
                  <span key={b.san}>
                    <Mv n={after} san={b.san} locale={locale} /> <small>{b.pct} %</small>
                  </span>
                ))}
              </p>
            </details>
          )}
          {shares[o.id] && <p className="chess-credit">{tr("chessOpen.source")}</p>}
        </section>
        <section className="chess-opening-line">
          <div className="chess-main">
            <ChessBoard
              pos={view.pos}
              flip={o.side === "b"}
              label={tr("chess.boardAria")}
              squareLabel={squareName(tr)}
              last={view.last ? { from: view.last.from, to: view.last.to } : null}
            />
          </div>
          <h3 className="chess-big">{nameIn(line.name, locale)}</h3>
          <p className="chess-line-moves" dir="ltr">
            {written(`${o.sans} ${line.sans}`.split(" "), locale)}
          </p>
          <p className="chess-idea">{tr(`chessOpen.l_${line.id}`)}</p>
          <div className="chess-stack">
            <a className="chess-btn chess-btn--pri" href={`#apprendre=${line.id}`} onClick={() => !on && updateLines((s) => setOpening(s, o.id, true, Date.now()))}>
              <ChessIcon name="play" />
              {tr(lineStatus(lines, line.id, today) === "new" ? "chessOpen.learnOne" : "chessOpen.reviewOne")}
            </a>
            {toLearn > 1 && (
              <a className="chess-btn" href={`#apprendre=${o.id}`} onClick={() => !on && updateLines((s) => setOpening(s, o.id, true, Date.now()))}>
                {tr("chessOpen.all", { n: toLearn })}
              </a>
            )}
          </div>
          <div className="chess-row chess-links">
            <a className="chess-link" href={playLink(o)}>
              <ChessIcon name="chip" />
              {tr("chessOpen.play")}
            </a>
            {notes.openings && (
              <a className="chess-link" href={notes.openings.href}>
                <ChessIcon name="book" />
                {tr("chessPos.note")}
              </a>
            )}
          </div>
          <label className="chess-switch">
            <span>
              <b>{tr("chessOpen.inRep")}</b>
              <small>{tr("chessOpen.inRepSub")}</small>
            </span>
            <input type="checkbox" role="switch" checked={on} onChange={(e) => updateLines((s) => setOpening(s, o.id, e.target.checked, Date.now()))} />
          </label>
        </section>
      </div>
    </div>
  );
}
