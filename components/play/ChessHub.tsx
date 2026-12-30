"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { MOTIFS, type Motif } from "@/lib/chess-records";
import { positionById } from "@/lib/chess-positions";
import { ChessPlay } from "./ChessPlay";
import { ChessPositions } from "./ChessPositions";
import { ChessTraining } from "./ChessTraining";
import { ChessIcon } from "./chess-icons";
import type { Notes } from "./ChessPuzzle";

// /echecs/: two tabs, "Jouer" (ChessPlay.tsx) and "S'entraîner"
// (ChessTraining.tsx, also at "#entrainer" and "#entrainer=<motif>"). A game
// or a problem under way takes the page: echecs.css hides the title and the
// tabs then. The positions to play out ("#positions", "#position=<id>",
// ChessPositions.tsx) are screens of their own, opened from the training tab
// or from a note: they are in the history, so "back" leaves them.

const TABS = ["play", "train"] as const;
type Tab = (typeof TABS)[number];

export function ChessHub({ notes }: { notes: Notes }) {
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>("play");
  const [motif, setMotif] = useState<Motif | null>(null);
  /** The list of positions, or one of them. */
  const [positions, setPositions] = useState<{ id: string | null } | null>(null);

  useEffect(() => {
    const read = () => {
      const p = /^#position(?:s|=([a-z]+))$/.exec(location.hash);
      setPositions(p ? { id: p[1] && positionById(p[1]) ? p[1] : null } : null);
      const m = /^#entrainer(?:=(\w+))?$/.exec(location.hash);
      if (!m) return;
      setMotif(MOTIFS.find((x) => x === m[1]) ?? null);
      setTab("train");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const go = (next: Tab) => {
    setMotif(null);
    setTab(next);
    history.replaceState(null, "", next === "train" ? "#entrainer" : location.pathname + location.search);
  };

  if (positions) return <ChessPositions key={positions.id ?? ""} id={positions.id} notes={notes} />;

  return (
    <>
      <div className="chess-tabs" role="tablist" aria-label={t("chess.title", undefined, locale)}>
        {TABS.map((x) => (
          <button
            key={x}
            id={`chess-tab-${x}`}
            type="button"
            role="tab"
            aria-selected={tab === x}
            aria-controls="chess-tabpanel"
            tabIndex={tab === x ? 0 : -1}
            onClick={() => go(x)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const next = TABS[1 - TABS.indexOf(x)];
              go(next);
              document.getElementById(`chess-tab-${next}`)?.focus();
            }}
          >
            <ChessIcon name={x === "play" ? "play" : "target"} />
            {t(x === "play" ? "chessTrain.tabPlay" : "chessTrain.tabTrain", undefined, locale)}
          </button>
        ))}
      </div>
      <div id="chess-tabpanel" role="tabpanel" aria-labelledby={`chess-tab-${tab}`}>
        {tab === "play" ? <ChessPlay notes={notes} /> : <ChessTraining key={motif ?? ""} notes={notes} start={motif} />}
      </div>
    </>
  );
}
