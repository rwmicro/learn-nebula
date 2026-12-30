"use client";

import { useEffect, useMemo, useState } from "react";
import { parsePrefs, PREFS_KEY, sanFor, type ChessPrefs } from "@/lib/chess-play";
import { moveNumber } from "@/lib/chess-review";
import { weekOf } from "@/lib/chess-week";
import { useGames } from "@/lib/client/chess-games";
import { aiRoute, setEngineOrder, type AiRoute } from "@/lib/client/garden-ai";
import { providerConfig, providerLabel } from "@/lib/client/ai/provider";
import { ChatProvider } from "@/components/chat/ChatProvider";
import { ChessIcon } from "./chess-icons";
import { BackLink, Crop, EloCurve, Mv, gameDay, levelName, ltr, signed, useTop, type Tr } from "./chess-ui";

// Two screens of the coach: who answers the questions ("#coach"), and what
// the week's games have in common ("#semaine").

const readPrefs = (): ChessPrefs => {
  try {
    return parsePrefs(localStorage.getItem(PREFS_KEY));
  } catch {
    return parsePrefs(null);
  }
};

export function ChessCoach({ tr, locale }: { tr: Tr; locale: string }) {
  const [prefs, setPrefs] = useState<ChessPrefs | null>(null);
  const [route, setRoute] = useState<AiRoute | null>(null);
  const [own, setOwn] = useState(false);
  const [setup, setSetup] = useState(false);
  const top = useTop("coach");
  useEffect(() => {
    // Client-only: the settings are in this browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(readPrefs());
    const ask = () => {
      setOwn(!!providerConfig());
      void aiRoute(locale).then(setRoute);
    };
    ask();
    window.addEventListener("gk:ai-engine", ask);
    return () => window.removeEventListener("gk:ai-engine", ask);
  }, [locale]);
  const save = (p: Partial<ChessPrefs>) => {
    const next = { ...readPrefs(), ...p };
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked: kept for this visit */
    }
    setPrefs(next);
  };
  if (!prefs) return <div className="chess chess-run chess-page" ref={top} data-pagefind-ignore />;
  const who = !prefs.ai ? "none" : route === "provider" ? "own" : "device";
  const state = route === "nano" || route === "local" ? "chessCoach.ready" : route === "download" ? "chessCoach.toDownload" : route === "none" ? "chessCoach.notHere" : null;
  const option = (id: "device" | "own" | "none", title: string, sub: string, foot: string | null, pick: () => void) => (
    <button type="button" role="radio" aria-checked={who === id} className="chess-pick" onClick={pick}>
      <i aria-hidden="true">{who === id && <ChessIcon name="ok" />}</i>
      <span>
        <b>{title}</b>
        <small>{sub}</small>
        {foot && <small className="is-foot">{foot}</small>}
      </span>
    </button>
  );
  return (
    <div className="chess chess-run chess-page chess-narrow" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href="#parties">{tr("chessGames.tab")}</BackLink>
      </div>
      <h2 className="chess-xl2">{tr("chessCoach.whoTitle")}</h2>
      <p className="chess-lead">{tr("chessCoach.whoText")}</p>
      <div className="chess-picks" role="radiogroup" aria-label={tr("chessCoach.whoTitle")}>
        {option("device", tr("chessCoach.device"), tr("chessCoach.deviceSub"), who !== "own" && state ? tr(state) : null, () => {
          setEngineOrder(["nano", "local", "provider"]);
          save({ ai: true });
          setSetup(false);
          void aiRoute(locale).then((r) => {
            setRoute(r);
            if (r === "download") window.dispatchEvent(new CustomEvent("gk:ai-setup", { detail: { for: "chess" } }));
          });
        })}
        {option("own", tr("chessCoach.own"), tr("chessCoach.ownSub"), own ? (providerLabel()?.name ?? null) : null, () => {
          setEngineOrder(["provider", "nano", "local"]);
          save({ ai: true });
          setSetup(true);
          void aiRoute(locale).then(setRoute);
        })}
        {(setup || who === "own") && (
          <div className="chess-provider">
            <ChatProvider tr={tr} phone={window.innerWidth < 640} />
          </div>
        )}
        {option("none", tr("chessCoach.nobody"), tr("chessCoach.nobodySub"), null, () => {
          save({ ai: false });
          setSetup(false);
        })}
      </div>
      {(
        [
          ["doubt", "chessCoach.doubt", "chessCoach.doubtSub"],
          ["hints", "chessCoach.hints", "chessCoach.hintsSub"],
        ] as const
      ).map(([k, title, sub]) => (
        <label key={k} className="chess-switch">
          <span>
            <b>{tr(title)}</b>
            <small>{tr(sub)}</small>
          </span>
          <input type="checkbox" role="switch" checked={prefs[k]} disabled={k === "doubt" && !prefs.ai} onChange={(e) => save({ [k]: e.target.checked })} />
        </label>
      ))}
    </div>
  );
}

export function ChessWeek({ tr, locale }: { tr: Tr; locale: string }) {
  const { games } = useGames();
  const [now, setNow] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setNow(Date.now() / 1000), [games]);
  const w = useMemo(() => (now ? weekOf(games, now) : null), [games, now]);
  const top = useTop("week");
  const back = (
    <div className="chess-page-top">
      <BackLink href="#parties">{tr("chessGames.tab")}</BackLink>
      {now > 0 && <small>{tr("chessCoach.dates", { a: gameDay(now - 6 * 86400, locale), b: gameDay(now, locale) })}</small>}
    </div>
  );
  if (!w)
    return (
      <div className="chess chess-run chess-page" ref={top} data-pagefind-ignore>
        {back}
        {now > 0 && <p>{tr("chessCoach.noWeek")}</p>}
      </div>
    );
  const [first, ...rest] = w.list;
  const board = ({ g, p }: (typeof w.list)[number], big = false) => (
    <a key={`${g.id} ${p.ply}`} className={big ? "chess-week-first" : undefined} href={`#pourquoi=${g.id}.${p.ply}`}>
      <Crop
        fen={p.fen}
        flip={g.color === "b"}
        around={big ? undefined : [p.best!.slice(0, 2), p.best!.slice(2, 4)]}
        rows={big ? [0, 8] : undefined}
        arrow={[p.best!.slice(0, 2), p.best!.slice(2, 4)]}
      />
      <b>
        <Mv n={moveNumber(g.start, p.ply)} san={p.better!} locale={locale} />
      </b>
      <small>
        {tr("chessCoach.insteadOf", { m: ltr(sanFor(p.move.san, locale)) })}, {levelName(g, tr)}, {gameDay(g.t, locale)}
      </small>
    </a>
  );
  const motif = w.theme === "fork" ? "fork" : w.theme === "mate" ? "mateIn1" : w.theme === "take" ? "hangingPiece" : null;
  return (
    <div className="chess chess-run chess-page chess-week" ref={top} data-pagefind-ignore>
      {back}
      <header className="chess-week-head">
        <b className="chess-figure">{w.list.length}</b>
        <span>
          <h2 className="chess-big">{tr(`chessCoach.w_${w.theme}`)}</h2>
          <small>{tr("chessCoach.weekSub", { n: w.games })}</small>
        </span>
      </header>
      <div className="chess-game-cols">
        {board(first, true)}
        <div>
          {rest.length > 0 && <div className="chess-week-rest">{rest.slice(0, 4).map((x) => board(x))}</div>}
          <p className="chess-idea">{tr(`chessCoach.tip_${w.theme}`)}</p>
          <div className="chess-week-acc">
            <span>
              <small>{tr("chessCoach.meanAcc")}</small>
              <b className="chess-xl">{w.acc} %</b>
              {!!w.delta && <strong className={w.delta > 0 ? "is-up" : "is-down"}>{signed(w.delta)}</strong>}
            </span>
            {w.curve.length > 2 && <EloCurve values={w.curve} label={tr("chessCoach.meanAcc")} />}
          </div>
          <a className="chess-btn chess-btn--pri chess-wide" href={motif ? `#entrainer=${motif}` : "#erreurs"}>
            <ChessIcon name="target" />
            {tr(motif ? "chessCoach.trainIt" : "chessCoach.redoAll")}
          </a>
        </div>
      </div>
    </div>
  );
}
