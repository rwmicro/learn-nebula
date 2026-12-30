"use client";

import { useEffect, useMemo, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { loadById, loadPuzzles } from "@/lib/client/chess-puzzles";
import { localDay, recordActivity } from "@/lib/personal";
import {
  MOTIFS,
  SERIES,
  SPREAD,
  TRAIN_KEY,
  clock,
  draw,
  drawRush,
  missed,
  parseTrain,
  record,
  seeded,
  seenIds,
  streak,
  summary,
  type Motif,
  type MotifRow,
  type Outcome,
  type Puzzle,
  type Train,
} from "@/lib/chess-train";
import { dayLines } from "@/lib/chess-openings";
import { useLines } from "@/lib/client/chess-games";
import { POSITIONS } from "@/lib/chess-positions";
import { loadPositions } from "@/lib/client/chess-positions";
import { ChessIcon, MOTIF_ICON, type ChessIconName } from "./chess-icons";
import { ChessRun, Steps, type Notes, type Run, type RunKind } from "./ChessPuzzle";

// The "S'entraîner" tab of /echecs/: the day's series of ten problems at the
// reader's level, three short formats, and how each tactical motif is going.
// Everything is kept in this browser (lib/chess-records.ts) and synced with
// the account; the problems are static files (lib/client/chess-puzzles.ts).

/** Wide enough to find ten problems of one motif the reader hasn't seen. */
const REACH = 260;

function load(): Train {
  try {
    return parseTrain(localStorage.getItem(TRAIN_KEY));
  } catch {
    return parseTrain(null);
  }
}

/** Good, middling or weak, by the share found: the colour of a motif. */
const tone = (pct: number | null) => (pct === null ? "" : pct >= 66 ? " is-good" : pct >= 45 ? " is-mid" : " is-weak");
const TREND: Record<NonNullable<MotifRow["trend"]>, ChessIconName> = { up: "up", down: "down", flat: "eq" };

export function ChessTraining({ notes, start }: { notes: Notes; start?: Motif | null }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [train, setTrain] = useState<Train | null>(null);
  const [run, setRun] = useState<(Run & { key: number }) | null>(null);
  const [asked, setAsked] = useState<{ kind: RunKind; motif?: Motif } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [now, setNow] = useState(0);
  const [won, setWon] = useState(0);

  useEffect(() => {
    // Client-only: the static export has no record to show.
    const read = () => {
      setTrain(load());
      setNow(Date.now());
      const played = loadPositions();
      setWon(POSITIONS.filter((p) => played[p.id]?.wins).length);
    };
    read();
    window.addEventListener("gk:progress-imported", read);
    return () => window.removeEventListener("gk:progress-imported", read);
  }, []);

  /** Applied to what is stored now, not to this render's copy: another tab
   *  or the account sync may have written since. */
  const update = (f: (t: Train) => Train) => {
    const next = f(load());
    try {
      localStorage.setItem(TRAIN_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked: kept for this visit */
    }
    setTrain(next);
    setNow(Date.now());
  };

  const today = localDay();
  const day = dayLines(useLines(), today).length;
  const series = train?.day?.d === today ? train.day : null;
  const sum = useMemo(() => (train ? summary(train, now) : null), [train, now]);
  const misses = useMemo(() => (train ? missed(train) : []), [train]);

  const open = async (kind: RunKind, motif?: Motif) => {
    if (state === "loading") return;
    setAsked({ kind, motif });
    setState("loading");
    const cur = load();
    const seen = seenIds(cur);
    const level = (motif && cur.motifs[motif]?.elo) || cur.elo;
    try {
      let items: Puzzle[] = [];
      let done: Outcome[] = [];
      if (kind === "series" && cur.day?.d === today) {
        const { ids, r, res } = cur.day;
        const got = await loadById(ids.map((id, i) => ({ id, r: r[i] })));
        // A problem gone from the files since this morning is skipped.
        const kept = ids.map((id, i) => ({ p: got.get(id), res: res[i] })).filter((x) => x.p);
        items = kept.map((x) => x.p!);
        done = kept.map((x) => x.res).filter((x) => x !== undefined);
      } else if (kind === "misses") {
        const refs = missed(cur).slice(0, SERIES);
        const got = await loadById(refs);
        items = refs.flatMap((x) => got.get(x.id) ?? []);
      } else if (kind === "rush") {
        items = drawRush(await loadPuzzles(level - 350, level + 650), level, Math.random);
      } else {
        const pool = await loadPuzzles(level - REACH, level + REACH);
        const rng = kind === "series" ? seeded(`${today} ${level}`) : Math.random;
        items = draw(pool, { level, n: SERIES, seen, rng, motif: kind === "mates" ? "mateIn1" : motif });
        if (kind === "series")
          update((t) => ({ ...t, day: { d: today, ids: items.map((p) => p.id), r: items.map((p) => p.rating), res: [] } }));
      }
      if (!items.length) throw new Error("no problem");
      setRun({ kind, items, done, key: Date.now() });
      setState("idle");
    } catch {
      setState("error");
    }
  };

  // "#entrainer=<motif>" opens straight on ten problems of that motif.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (start) void open("motif", start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (run && train)
    return (
      <ChessRun
        key={run.key}
        run={run}
        train={train}
        notes={notes}
        onAnswer={(p, ok, ms) => {
          const rated = run.kind !== "rush" && run.kind !== "misses";
          update((t) => {
            const next = record(t, { t: Date.now(), id: p.id, m: p.motif, r: p.rating, ok, ms }, today, rated);
            if (run.kind === "series" && next.day) next.day = { ...next.day, res: [...next.day.res, ok] };
            return next;
          });
          try {
            recordActivity("c");
          } catch {
            /* storage blocked */
          }
        }}
        onRushEnd={(n) => update((t) => ({ ...t, rush: Math.max(t.rush, n) }))}
        onClose={() => setRun(null)}
        onAgain={() => void open(run.kind === "series" ? "mixed" : run.kind, asked?.motif)}
      />
    );

  const res = series?.res ?? [];
  const seriesOver = !!series && res.length >= series.ids.length;
  const right = res.filter(Boolean).length;
  const level = train?.elo ?? 0;
  const lo = series ? Math.min(...series.r) : level - SPREAD;
  const hi = series ? Math.max(...series.r) : level + SPREAD;
  const days = train ? streak(train, today) : 0;
  const busy = state === "loading";
  const rows = sum?.rows ?? MOTIFS.map((motif) => ({ motif, pct: null, trend: null, solved: 0, level: null }));

  return (
    <div className="chess chess-train" data-pagefind-ignore aria-busy={busy}>
      <div className="chess-train-side">
        <div className="chess-stats">
          <span>
            <ChessIcon name="flame" className="is-amber" />
            <b>{train ? tr("chessTrain.daysN", { n: days }) : "…"}</b>
            <small>{tr("chessTrain.inARow")}</small>
          </span>
          <span>
            <ChessIcon name="ok" className="is-green" />
            <b>{sum?.pct != null ? `${sum.pct} %` : "–"}</b>
            <small>{tr("chessTrain.solvedShare")}</small>
          </span>
          <span>
            <ChessIcon name="clock" className="is-blue" />
            <b>{sum?.ms != null ? clock(sum.ms) : "–"}</b>
            <small>{tr("chessTrain.average")}</small>
          </span>
        </div>

        <section className="chess-card chess-series" aria-labelledby="chess-series-h">
          <div className="chess-row">
            <h2 id="chess-series-h" className="chess-kicker">
              {tr("chessTrain.series")}
            </h2>
            {res.length > 0 ? (
              <span className="chess-chip is-ok">
                <ChessIcon name="ok" />
                {tr("chessTrain.rightOf", { ok: right, n: res.length })}
              </span>
            ) : (
              train && <span className="chess-chip">{tr("chessTrain.rating", { n: train.elo })}</span>
            )}
          </div>
          <Steps n={series?.ids.length ?? SERIES} res={res} current={res.length} />
          <p>{seriesOver ? tr("chessTrain.seriesOver") : tr("chessTrain.seriesText", { a: lo, b: hi })}</p>
          <button
            type="button"
            className="chess-btn chess-btn--pri"
            disabled={!train || busy}
            onClick={() => void open(seriesOver ? "mixed" : "series")}
          >
            <ChessIcon name="play" />
            {tr(seriesOver ? "chessTrain.more" : res.length ? "chessTrain.resume" : "chessTrain.begin")}
          </button>
          {state === "error" && (
            <p className="chess-error" role="alert">
              {tr("chessTrain.loadError")}{" "}
              <button type="button" className="chess-link" onClick={() => asked && void open(asked.kind, asked.motif)}>
                {tr("chessTrain.retry")}
              </button>
            </p>
          )}
        </section>

        <div className="chess-formats">
          <button type="button" disabled={!train || busy} onClick={() => void open("rush")}>
            <ChessIcon name="bolt" className="is-amber" />
            <b>{tr("chessTrain.rush")}</b>
            <small>{train?.rush ? tr("chessTrain.record", { n: train.rush }) : tr("chessTrain.rushSub")}</small>
          </button>
          <button type="button" disabled={!train || busy} onClick={() => void open("mates")}>
            <ChessIcon name="mate" className="is-blue" />
            <b>{tr("chessTrain.mates")}</b>
            <small>{tr("chessTrain.matesSub")}</small>
          </button>
          <button type="button" disabled={!misses.length || busy} onClick={() => void open("misses")}>
            <ChessIcon name="rep" className="is-green" />
            <b>{tr("chessTrain.misses")}</b>
            <small>{misses.length ? tr("chessTrain.missesSub", { n: misses.length }) : tr("chessTrain.missesNone")}</small>
          </button>
        </div>

        <a className="chess-card chess-toposition" href="#ouvertures">
          <span className="chess-tile">
            <ChessIcon name="tree" />
          </span>
          <span className="chess-motif-body">
            <span className="chess-row">
              <b>{tr("chessOpen.title")}</b>
              {day > 0 && <span className="chess-chip is-warn">{tr("chessOpen.dueN", { n: day })}</span>}
            </span>
            <small>{tr("chessOpen.listSub")}</small>
          </span>
        </a>
        <a className="chess-card chess-toposition" href="#positions">
          <span className="chess-tile">
            <ChessIcon name="trophy" />
          </span>
          <span className="chess-motif-body">
            <span className="chess-row">
              <b>{tr("chessPos.title")}</b>
              <span className="chess-trend">{tr("chessPos.ofN", { n: won, m: POSITIONS.length })}</span>
            </span>
            <span className="chess-bar" aria-hidden="true">
              <i style={{ inlineSize: `${(100 * won) / POSITIONS.length}%` }} />
            </span>
            <small>{tr("chessPos.listSub")}</small>
          </span>
        </a>
      </div>

      <section className="chess-motifs" aria-labelledby="chess-motifs-h">
        <div className="chess-row">
          <h2 id="chess-motifs-h" className="chess-kicker">
            {tr("chessTrain.byMotif")}
          </h2>
          <small>{tr("chessTrain.days30")}</small>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.motif}>
              <button type="button" className={`chess-motif${tone(r.pct)}`} disabled={!train || busy} onClick={() => void open("motif", r.motif)}>
                <span className="chess-tile">
                  <ChessIcon name={MOTIF_ICON[r.motif]} />
                </span>
                <span className="chess-motif-body">
                  <span className="chess-row">
                    <b>{tr(`chessTrain.m_${r.motif}`)}</b>
                    {r.pct !== null && (
                      <span className={`chess-trend${r.trend ? ` is-${r.trend}` : ""}`}>
                        {r.pct} %
                        {r.trend && (
                          <>
                            <ChessIcon name={TREND[r.trend]} />
                            <span className="sr-only">{tr(`chessTrain.t_${r.trend}`)}</span>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                  <span className="chess-bar" aria-hidden="true">
                    <i style={{ inlineSize: `${r.pct ?? 0}%` }} />
                  </span>
                  <small>
                    {r.level !== null
                      ? tr("chessTrain.solvedLevel", { n: r.solved, e: r.level })
                      : r.solved
                        ? tr("chessTrain.solved", { n: r.solved })
                        : tr(`chessTrain.d_${r.motif}`)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="chess-credit">
          <a href="https://database.lichess.org/#puzzles" rel="noopener">
            {tr("chessTrain.credit")}
          </a>
        </p>
      </section>
    </div>
  );
}
