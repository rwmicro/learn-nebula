"use client";

import { useEffect, useState } from "react";
import { areaOf, parseTrain, TRAIN_KEY, type Area, type PositionRecords, type Train } from "@/lib/chess-records";
import { PLAN_KEY, beforeAfter, drawPlan, parsePlan, planState, weakMotif, type Plan } from "@/lib/chess-plan";
import { positionById } from "@/lib/chess-positions";
import type { ChessTopic } from "@/lib/chess-play";
import { useGames } from "@/lib/client/chess-games";
import { loadPositions } from "@/lib/client/chess-positions";
import { ChessIcon, type ChessIconName } from "./chess-icons";
import type { Notes } from "./ChessPuzzle";
import { AREA_ICON } from "./ChessGames";
import { Crop, useTop, type Tr } from "./chess-ui";

// "#plan=<area>": half an hour on what costs the reader the most
// (lib/chess-plan.ts). Each step opens the screen that does it and comes
// back here ticked.

const TOPICS: Record<Area, ChessTopic> = { rooks: "rookEndgames", endgames: "pawnEndgames", tactics: "tactics", openings: "openings", strategy: "strategy" };

function save(p: Plan | null) {
  try {
    if (p) localStorage.setItem(PLAN_KEY, JSON.stringify(p));
    else localStorage.removeItem(PLAN_KEY);
  } catch {
    /* storage blocked: the plan lasts this visit */
  }
}

export function ChessPlan({ area, notes, tr }: { area: Area; notes: Notes; tr: Tr }) {
  const { games } = useGames();
  const [data, setData] = useState<{ plan: Plan; played: PositionRecords; train: Train } | null>(null);
  const top = useTop(area);
  useEffect(() => {
    // Client-only: the plan and the records are in this browser. One plan at
    // a time; another area draws a new one.
    let plan: Plan | null = null;
    let train = parseTrain(null);
    try {
      plan = parsePlan(localStorage.getItem(PLAN_KEY));
      train = parseTrain(localStorage.getItem(TRAIN_KEY));
    } catch {
      /* storage blocked */
    }
    const played = loadPositions();
    if (!plan || plan.area !== area) {
      if (!games.length) return;
      plan = drawPlan(area, games, played, Date.now());
      save(plan);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData({ plan, played, train });
  }, [area, games]);

  if (!data) return <div className="chess chess-run" ref={top} data-pagefind-ignore />;
  const { plan, played, train } = data;
  const s = planState(plan, games, played, train);
  const next = plan.positions.find((x) => (played[x.id]?.wins ?? 0) <= x.wins) ?? plan.positions[0];
  const motif = area === "tactics" ? weakMotif(train) : null;
  const note = notes[TOPICS[area]];
  const effect = beforeAfter(area, games, plan.t / 1000, areaOf);
  const pos = next && positionById(next.id);
  const steps = (
    [
      { k: "redo", icon: "rep", n: s.redo, href: `#erreurs=${area}` },
      { k: "positions", icon: "flag", n: s.positions, href: next ? `#position=${next.id}` : "" },
      { k: "problems", icon: "target", n: s.problems, href: motif ? `#entrainer=${motif}` : "#entrainer" },
    ] as { k: "redo" | "positions" | "problems"; icon: ChessIconName; n: [number, number]; href: string }[]
  ).filter((x) => x.n[1] > 0);
  const first = steps.find((x) => x.n[0] < x.n[1]);
  const redraw = () => {
    const p = drawPlan(area, games, played, Date.now());
    save(p);
    setData({ ...data, plan: p });
  };

  return (
    <div className="chess chess-run chess-page chess-plan" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <a className="chess-round-btn" href="#parties" aria-label={tr("chess.endClose")}>
          <ChessIcon name="x" />
        </a>
      </div>
      <h2 className="chess-xl2">{tr(s.done ? "chessGames.planDone" : "chessGames.plan")}</h2>
      <p className="chess-lead">
        <ChessIcon name={AREA_ICON[area]} className="is-green" />
        {tr(`chessGames.p_${area}`)}
      </p>
      <p className="chess-plan-figures">
        {steps.map((x) => (
          <span key={x.k}>
            <b className={x.n[0] >= x.n[1] ? "is-done" : undefined} dir="ltr">
              {x.n[0]} / {x.n[1]}
            </b>
            <small>{tr(`chessGames.s_${x.k}`)}</small>
          </span>
        ))}
      </p>
      {pos && (
        <a className="chess-plan-pos" href={`#position=${pos.id}`}>
          <Crop fen={pos.fen} flip={pos.side === "b"} rows={[0, 8]} />
          <span>
            <b>{tr(`chessPos.n_${pos.id}`)}</b>
            <small>{tr(`chessPos.s_${pos.id}`)}</small>
          </span>
        </a>
      )}
      <ul className="chess-lines">
        {steps.map((x) => (
          <li key={x.k}>
            <a href={x.href}>
              <ChessIcon name={x.n[0] >= x.n[1] ? "ok" : x.icon} className={x.n[0] >= x.n[1] ? "is-green" : "is-quiet"} />
              <span>
                <b>{tr(`chessGames.do_${x.k}`)}</b>
                <small>{x.n[0] >= x.n[1] ? tr("chessGames.stepDone") : tr("chessGames.stepLeft", { n: x.n[1] - x.n[0] })}</small>
              </span>
              <span aria-hidden="true">›</span>
            </a>
          </li>
        ))}
        {note && (
          <li>
            <a href={note.href}>
              <ChessIcon name="book" className="is-blue" />
              <span>
                <b>{note.title}</b>
                <small>{tr("chessPos.note")}</small>
              </span>
              <span aria-hidden="true">›</span>
            </a>
          </li>
        )}
      </ul>
      <p className="chess-quiet">
        {effect.played >= 5
          ? tr(effect.after < effect.before ? "chessGames.better" : "chessGames.notYet", { a: effect.before.toFixed(1), b: effect.after.toFixed(1) })
          : tr("chessGames.willTell", { n: 5 - effect.played })}
      </p>
      <div className="chess-stack">
        {first ? (
          <a className="chess-btn chess-btn--pri" href={first.href}>
            <ChessIcon name="play" />
            {tr(s.redo[0] + s.positions[0] + s.problems[0] ? "chessTrain.resume" : "chessTrain.begin")}
          </a>
        ) : (
          <a className="chess-btn chess-btn--pri" href="#jouer">
            <ChessIcon name="play" />
            {tr("chessGames.playOne")}
          </a>
        )}
        {s.done && (
          <button type="button" className="chess-btn chess-btn--quiet" onClick={redraw}>
            {tr("chessGames.replan")}
          </button>
        )}
      </div>
    </div>
  );
}
