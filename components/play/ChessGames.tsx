"use client";

import { useEffect, useMemo, useState } from "react";
import { LEVELS, START_ELO, parseElo, ELO_KEY, type EloRecord } from "@/lib/chess-play";
import { NO_FILTER, filterGames, toRedo, weakAreas, type Area, type GameFilter, type GameRecord } from "@/lib/chess-records";
import { positionsOf } from "@/lib/chess-review";
import { weekOf } from "@/lib/chess-week";
import { useGames } from "@/lib/client/chess-games";
import { analyse, useAnalysis } from "./chess-analysis";
import { ChessIcon, type ChessIconName } from "./chess-icons";
import { ChessImport } from "./ChessImport";
import { Crop, EloCurve, Parts, Sheet, gameDay, gameTitle, levelName, resultWord, signed, type Tr } from "./chess-ui";

// The "Mes parties" tab of /echecs/: the last game first, the rating, what
// costs the reader the most, then every game kept in this browser
// (lib/chess-records.ts GameRecord), synced with the account.

const DAYS30 = 30 * 86400;
const TONE: Record<string, string> = { "1": "won", "0.5": "draw", "0": "lost" };
export const AREA_ICON: Record<Area, ChessIconName> = { rooks: "tower", endgames: "flag", tactics: "bolt", openings: "book", strategy: "target" };

export function GameRow({ g, tr, locale }: { g: GameRecord; tr: Tr; locale: string }) {
  const { pct } = useAnalysis(g.id);
  return (
    <a className={`chess-game-row is-${TONE[g.score]}`} href={`#partie=${g.id}`}>
      <i aria-hidden="true" />
      <span>
        <b>{gameTitle(g, tr, locale)}</b>
        <small>
          {resultWord(g.score, tr)}, {levelName(g, tr)}, {gameDay(g.t, locale)}
        </small>
      </span>
      <small className="chess-num">{pct !== null ? tr("chess.reviewing", { p: pct }) : g.sum ? `${g.sum.acc[0]} %` : ""}</small>
      <b className="chess-num">{g.d === null ? "" : signed(g.d)}</b>
    </a>
  );
}

/** The last game: its final position across the screen, and what to do. */
function LastGame({ g, tr, locale }: { g: GameRecord; tr: Tr; locale: string }) {
  const end = useMemo(() => {
    const { fens, moves } = positionsOf(g);
    const last = moves.at(-1)!;
    const flip = g.color === "b";
    const row = flip ? Number(last.to[1]) - 1 : 8 - Number(last.to[1]);
    return { fen: fens.at(-1)!, last, flip, from: Math.max(0, Math.min(3, row - 2)) };
  }, [g]);
  const left = toRedo([g]).length;
  const { pct } = useAnalysis(g.id);
  const mate = end.last.san.endsWith("#");
  return (
    <section className="chess-lastgame" aria-labelledby="chess-lastgame-h">
      <a href={`#partie=${g.id}`} tabIndex={-1} aria-hidden="true">
        <Crop fen={end.fen} flip={end.flip} rows={[end.from, 5]} mark={[end.last.from, end.last.to]} />
      </a>
      <h2 id="chess-lastgame-h" className="chess-big">
        {mate
          ? tr(g.score ? "chessGames.mateIn" : "chessGames.matedIn", { n: Math.ceil(g.sans.length / 2) })
          : resultWord(g.score, tr)}
      </h2>
      <p className="chess-quiet">{tr("chessGames.against", { o: gameTitle(g, tr, locale), l: levelName(g, tr), d: gameDay(g.t, locale) })}</p>
      <div className="chess-duo">
        <a className="chess-btn chess-btn--pri" href={`#partie=${g.id}`}>
          <ChessIcon name="eye" />
          {tr("chess.review")}
        </a>
        {pct !== null ? (
          <span className="chess-duo-note">{tr("chess.reviewing", { p: pct })}</span>
        ) : (
          left > 0 && (
            <a className="chess-btn" href={`#erreurs=${g.id}`}>
              {tr("chessGames.errors", { n: left })}
            </a>
          )
        )}
      </div>
    </section>
  );
}

function Weak({ games, tr }: { games: readonly GameRecord[]; tr: Tr }) {
  const areas = weakAreas(games);
  if (games.filter((g) => g.sum).length < 5 || !areas.length) return null;
  const tones = ["red", "amber", "green"];
  const shown = areas.slice(0, 3);
  return (
    <section className="chess-weak">
      <h2 className="chess-mid">{tr(`chessGames.weak_${areas[0].area}`)}</h2>
      <Parts
        tall
        label={shown.map((a) => `${tr(`chessGames.a_${a.area}`)} : ${a.n}`).join(", ")}
        parts={shown.map((a, i) => ({
          n: a.n,
          tone: tones[i],
          label: (
            <>
              <b>{a.n}</b> {tr(`chessGames.a_${a.area}`)}
            </>
          ),
        }))}
      />
      <a className="chess-btn chess-wide" href={`#plan=${areas[0].area}`}>
        <ChessIcon name="target" />
        {tr("chessGames.workOn")}
      </a>
    </section>
  );
}

function First({ onImport, onPlay, tr }: { onImport: () => void; onPlay: () => void; tr: Tr }) {
  return (
    <div className="chess chess-first" data-pagefind-ignore>
      <Crop fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" rows={[4, 4]} />
      <div>
        <h2 className="chess-big">{tr("chessGames.firstTitle")}</h2>
        <p className="chess-lead">{tr("chessGames.firstText")}</p>
        <div className="chess-stack">
          <button type="button" className="chess-btn chess-btn--pri" onClick={onPlay}>
            <ChessIcon name="play" />
            {tr("chessGames.playBot")}
          </button>
          <button type="button" className="chess-btn" onClick={onImport}>
            <ChessIcon name="dl" />
            {tr("chessGames.import")}
          </button>
        </div>
        <ol className="chess-milestones">
          {([1, 3, 5] as const).map((n) => (
            <li key={n}>
              <b>{n}</b>
              <small>{tr(`chessGames.after${n}`)}</small>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function ChessGames({ tr, locale, onPlay }: { tr: Tr; locale: string; onPlay: () => void }) {
  const { games } = useGames();
  const [rec, setRec] = useState<EloRecord | null>(null);
  const [now, setNow] = useState(0);
  const [filter, setFilter] = useState<GameFilter>(NO_FILTER);
  const [sheet, setSheet] = useState<"filter" | "import" | null>(null);
  const [shown, setShown] = useState(6);

  useEffect(() => {
    // Client-only: the static export has no record to show.
    try {
      setRec(parseElo(localStorage.getItem(ELO_KEY)));
    } catch {
      setRec(parseElo(null));
    }
    setNow(Math.round(Date.now() / 1000));
  }, [games]);
  // Games of before this browser could read them, or left half-way.
  useEffect(() => {
    for (const g of games.slice(0, 5)) if (!g.sum) analyse(g.id);
  }, [games]);

  const rated = useMemo(() => [...games].reverse().filter((g) => g.elo !== null), [games]);
  const list = useMemo(() => filterGames(games, filter), [games, filter]);
  const week = useMemo(() => (now ? weekOf(games, now) : null), [games, now]);
  const counts = (["1", "0.5", "0"] as const).map((s) => games.filter((g) => String(g.score) === s).length);
  const active = (filter.score !== null ? 1 : 0) + (filter.color ? 1 : 0) + (filter.level ? 1 : 0) + (filter.redo ? 1 : 0);

  const importer = sheet === "import" && <ChessImport tr={tr} locale={locale} onClose={() => setSheet(null)} />;
  if (!rec) return <div className="chess chess-games" data-pagefind-ignore />;
  if (!games.length)
    return (
      <>
        <First tr={tr} onPlay={onPlay} onImport={() => setSheet("import")} />
        {importer}
      </>
    );

  const values = rated.length > 1 ? [rated[0].elo! - (rated[0].d ?? 0), ...rated.map((g) => g.elo!)] : rec.hist;
  const month = rated.filter((g) => g.t > now - DAYS30);
  const delta = month.reduce((s, g) => s + (g.d ?? 0), 0);
  const best = Math.max(rec.elo, ...values);

  return (
    <div className="chess chess-games" data-pagefind-ignore>
      <div className="chess-games-side">
        <LastGame g={games[0]} tr={tr} locale={locale} />
        <Weak games={games} tr={tr} />
        {week && (
          <a className="chess-toweek" href="#semaine">
            <b className="chess-xl">{week.list.length}</b>
            <span>
              <b>{tr(`chessCoach.w_${week.theme}`)}</b>
              <small>{tr("chessCoach.weekSub", { n: week.games })}</small>
            </span>
            <span aria-hidden="true">›</span>
          </a>
        )}
        <Parts
          label={`${tr("chessGames.won", { n: counts[0] })}, ${tr("chessGames.drawn", { n: counts[1] })}, ${tr("chessGames.lost", { n: counts[2] })}`}
          parts={[
            { n: counts[0], tone: "green", label: tr("chessGames.won", { n: counts[0] }) },
            { n: counts[1], tone: "grey", label: tr("chessGames.drawn", { n: counts[1] }) },
            { n: counts[2], tone: "red", label: tr("chessGames.lost", { n: counts[2] }) },
          ]}
        />
      </div>
      <div className="chess-games-main">
        {rec.games > 0 && (
          <section className="chess-elo-line-sec">
            <p>
              <b className="chess-xl">{rec.elo}</b>
              <span className="chess-quiet">{rec.elo >= best && rec.elo > START_ELO ? tr("chessGames.eloBest") : tr("chess.yourElo")}</span>
              {month.length > 0 && delta !== 0 && (
                <strong className={delta > 0 ? "is-up" : "is-down"}>{tr("chessGames.in30", { d: signed(delta) })}</strong>
              )}
            </p>
            {values.length > 1 && <EloCurve values={values} label={tr("chessGames.eloCurve", { a: values[0], b: rec.elo })} />}
          </section>
        )}
        <section className="chess-games-list" aria-labelledby="chess-games-h">
          <div className="chess-row">
            <h2 id="chess-games-h" className="chess-mid">
              {tr("chess.games", { n: list.length })}
            </h2>
            <button type="button" className="chess-btn chess-btn--small" onClick={() => setSheet("filter")}>
              <ChessIcon name="filter" />
              {tr("chessGames.filter")}
              {active > 0 && ` · ${active}`}
            </button>
          </div>
          {list.length ? (
            list.slice(0, shown).map((g) => <GameRow key={g.id} g={g} tr={tr} locale={locale} />)
          ) : (
            <p className="chess-quiet">{tr("chessGames.none")}</p>
          )}
          {list.length > shown && (
            <button type="button" className="chess-link is-garden" onClick={() => setShown(shown + 20)}>
              {tr("chessGames.more", { n: list.length - shown })}
            </button>
          )}
          <div className="chess-row chess-games-foot">
            <button type="button" className="chess-link" onClick={() => setSheet("import")}>
              <ChessIcon name="dl" />
              {tr("chessGames.import")}
            </button>
            <a className="chess-link" href="#coach">
              <ChessIcon name="cog" />
              {tr("chessCoach.settings")}
            </a>
          </div>
        </section>
      </div>
      {sheet === "filter" && (
        <Filters
          value={filter}
          games={games}
          tr={tr}
          onChange={(f) => {
            setFilter(f);
            setShown(6);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {importer}
    </div>
  );
}

function Filters({ value, games, tr, onChange, onClose }: { value: GameFilter; games: readonly GameRecord[]; tr: Tr; onChange: (f: GameFilter) => void; onClose: () => void }) {
  const n = filterGames(games, value).length;
  const levels = [...LEVELS.map((l) => l.id), "other"].filter((id) => games.some((g) => (g.level ?? "other") === id));
  const group = <K extends "score" | "color" | "level">(key: K, legend: string, options: [GameFilter[K], string][]) => (
    <fieldset className="chess-choice">
      <legend>{legend}</legend>
      {options.map(([v, name]) => (
        <button key={String(v)} type="button" aria-pressed={value[key] === v} onClick={() => onChange({ ...value, [key]: v })}>
          {name}
        </button>
      ))}
    </fieldset>
  );
  return (
    <Sheet
      title={tr("chess.games", { n })}
      closeLabel={tr("chess.endClose")}
      onClose={onClose}
      extra={
        <button type="button" className="chess-link" onClick={() => onChange(NO_FILTER)}>
          {tr("chessGames.clear")}
        </button>
      }
    >
      {group("score", tr("chessGames.result"), [
        [null, tr("chessGames.all")],
        [1, tr("chess.lastWon")],
        [0.5, tr("chess.lastDraw")],
        [0, tr("chess.lastLost")],
      ])}
      {group("color", tr("chess.yourPieces"), [
        [null, tr("chessGames.both")],
        ["w", tr("chess.whites")],
        ["b", tr("chess.blacks")],
      ])}
      {group("level", tr("chess.opponent"), [
        [null, tr("chessGames.allOf")],
        ...levels.map((id): [string, string] => [id, id === "other" ? tr("chessGames.others") : tr(`chess.lv_${id}`)]),
      ])}
      <label className="chess-switch">
        <span>
          <b>{tr("chessGames.withErrors")}</b>
          <small>{tr("chessGames.withErrorsSub")}</small>
        </span>
        <input type="checkbox" role="switch" checked={value.redo} onChange={(e) => onChange({ ...value, redo: e.target.checked })} />
      </label>
      <button type="button" className="chess-btn chess-btn--pri chess-wide" onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
        {tr("chessGames.see")}
      </button>
    </Sheet>
  );
}

