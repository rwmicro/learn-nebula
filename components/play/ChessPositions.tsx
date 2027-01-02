"use client";

import { useEffect, useMemo, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { boardSvg } from "@/lib/chess-play";
import { POSITIONS, POSITION_GROUPS, positionById, type Position } from "@/lib/chess-positions";
import { loadPositions } from "@/lib/client/chess-positions";
import type { PositionRecords } from "@/lib/chess-records";
import { ChessIcon } from "./chess-icons";
import { ChessPosition } from "./ChessPosition";
import { Stars, type Notes } from "./ChessPuzzle";

// /echecs/#positions: middlegames, and the endgames of the notes, to win or hold against
// Stockfish, with the ones already done; "#position=<id>" plays one.

const FILTERS = {
  all: () => true,
  middle: (p: Position) => p.group === "middle",
  end: (p: Position) => p.group !== "middle",
  hold: (p: Position) => p.goal === "hold",
};
type Filter = keyof typeof FILTERS;

/** The position's board, small, from the reader's side. */
export function MiniBoard({ p }: { p: Position }) {
  const html = useMemo(() => ({ __html: boardSvg(p.fen, { flip: p.side === "b" }) }), [p]);
  return <span className="chess-mini" aria-hidden="true" dangerouslySetInnerHTML={html} />;
}

export function ChessPositions({ id, notes }: { id: string | null; notes: Notes }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [records, setRecords] = useState<PositionRecords>({});
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    // Client-only: the static export has no record to show.
    const read = () => setRecords(loadPositions());
    read();
    window.addEventListener("gk:progress-imported", read);
    return () => window.removeEventListener("gk:progress-imported", read);
  }, []);
  useEffect(() => {
    if (!id) window.scrollTo({ top: 0, behavior: "instant" });
  }, [id]);

  const p = id && positionById(id);
  if (p) return <ChessPosition p={p} notes={notes} records={records} onRecords={setRecords} tr={tr} locale={locale} />;

  const isWon = (x: Position) => !!records[x.id]?.wins;
  const count = (list: readonly Position[]) => tr("chessPos.ofN", { n: list.filter(isWon).length, m: list.length });
  const won = POSITIONS.filter(isWon).length;
  const filters: [Filter, string][] = [
    ["all", "chessPos.all"],
    ["middle", "chessPos.filterMiddle"],
    ["end", "chessPos.filterEnd"],
    ["hold", "chessPos.filterHold"],
  ];

  return (
    <div className="chess chess-positions" data-pagefind-ignore>
      <a className="chess-positions-back" href="#entrainer">
        <span aria-hidden="true">‹</span> {tr("chessTrain.tabTrain")}
      </a>
      <h2 className="chess-positions-title">{tr("chessPos.title")}</h2>
      <div className="chess-card chess-toposition">
        <span className="chess-tile">
          <ChessIcon name="trophy" />
        </span>
        <span className="chess-motif-body">
          <b>{tr("chessPos.won", { n: won, m: POSITIONS.length })}</b>
          <span className="chess-bar" aria-hidden="true">
            <i style={{ inlineSize: `${(100 * won) / POSITIONS.length}%` }} />
          </span>
          <small>{tr("chessPos.fromNotes")}</small>
        </span>
      </div>
      <div className="chess-filters" role="group" aria-label={tr("chessPos.title")}>
        {filters.map(([k, key]) => (
          <button key={key} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {tr(key, { n: POSITIONS.filter(FILTERS[k]).length })}
          </button>
        ))}
      </div>
      <div className="chess-position-groups">
        {POSITION_GROUPS.map((group) => {
          const list = POSITIONS.filter((x) => x.group === group && FILTERS[filter](x));
          if (!list.length) return null;
          return (
            <section key={group} aria-labelledby={`chess-g-${group}`}>
              <div className="chess-row">
                <h3 id={`chess-g-${group}`} className="chess-kicker">
                  {tr(`chessPos.g_${group}`)}
                </h3>
                <small>{count(list)}</small>
              </div>
              <ul>
                {list.map((x) => (
                  <li key={x.id}>
                    <a href={`#position=${x.id}`}>
                      <MiniBoard p={x} />
                      <span>
                        <b>{tr(`chessPos.n_${x.id}`)}</b>
                        <small>
                          {tr(`chessPos.s_${x.id}`)} · {tr(x.goal === "win" ? "chessPos.goalWin" : "chessPos.goalHold")}
                        </small>
                      </span>
                      {isWon(x) ? (
                        <span className="chess-chip is-ok">
                          <ChessIcon name="ok" />
                          {tr("chessPos.done")}
                        </span>
                      ) : (
                        <Stars n={x.stars} tr={tr} />
                      )}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
