"use client";

import { useCallback, useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { GAME_ID, MOTIFS, isArea, type Area, type Motif } from "@/lib/chess-records";
import { openingById, type OpeningShares } from "@/lib/chess-openings";
import { positionById } from "@/lib/chess-positions";
import { ChessCoach, ChessWeek } from "./ChessCoach";
import { ChessFriend } from "./ChessFriend";
import { ChessGame } from "./ChessGame";
import { ChessGames } from "./ChessGames";
import { ChessImport } from "./ChessImport";
import { ChessLearn } from "./ChessLearn";
import { MailList, MailRoom } from "./ChessMail";
import { MAIL_ID } from "@/lib/chess-mail";
import { ChessOpening, ChessOpenings } from "./ChessOpenings";
import { ChessPlan } from "./ChessPlan";
import { ChessPlay } from "./ChessPlay";
import { ChessPositions } from "./ChessPositions";
import { ChessRedo } from "./ChessRedo";
import { ChessTraining } from "./ChessTraining";
import { ChessWhy } from "./ChessWhy";
import { ChessIcon } from "./chess-icons";
import type { Notes } from "./ChessPuzzle";

// /echecs/: three tabs, "Jouer" (ChessPlay.tsx), "S'entraîner"
// (ChessTraining.tsx, "#entrainer" and "#entrainer=<motif>") and "Mes
// parties" (ChessGames.tsx, "#parties"). A game or a problem under way takes
// the page: echecs.css hides the title and the tabs then. Every other screen
// has an address of its own, so "back" leaves it (screenOf below).

const TABS = ["play", "train", "games"] as const;
type Tab = (typeof TABS)[number];
const TAB_HASH: Record<Tab, string> = { play: "", train: "#entrainer", games: "#parties" };
const TAB_ICON = { play: "play", train: "target", games: "up" } as const;
const TAB_KEY = { play: "chessTrain.tabPlay", train: "chessTrain.tabTrain", games: "chessGames.tab" } as const;

type Screen =
  | { s: "positions"; id: string | null }
  | { s: "game"; id: string; at: number | null }
  | { s: "why"; id: string; ply: number }
  | { s: "redo"; only: string | null }
  | { s: "plan"; area: Area }
  | { s: "week" | "coach" | "openings" | "import" }
  | { s: "opening"; id: string }
  | { s: "learn"; what: string }
  | { s: "friend"; code: string | null; mail: boolean }
  | { s: "mail"; id: string | null };

/** The screen an address opens; null when it is one of the tabs. */
function screenOf(hash: string): Screen | null {
  const m = /^#([a-z]+)(?:=([\w.-]+))?$/.exec(hash);
  if (!m) return null;
  const [, name, v] = m;
  switch (name) {
    case "positions":
      return { s: "positions", id: null };
    case "position":
      return { s: "positions", id: v && positionById(v) ? v : null };
    case "partie":
    case "pourquoi": {
      const [id, n] = (v ?? "").split(".");
      if (!GAME_ID.test(id)) return null;
      const at = n && /^\d{1,3}$/.test(n) ? Number(n) : null;
      return name === "partie" || at === null ? { s: "game", id, at } : { s: "why", id, ply: at };
    }
    case "erreurs":
      return { s: "redo", only: v ?? null };
    case "plan":
      return isArea(v) ? { s: "plan", area: v } : null;
    case "importer":
      return { s: "import" };
    case "semaine":
      return { s: "week" };
    case "coach":
      return { s: "coach" };
    case "ouvertures":
      return { s: "openings" };
    case "ouverture":
      return v && openingById(v) ? { s: "opening", id: v } : { s: "openings" };
    case "apprendre":
      return { s: "learn", what: v ?? "jour" };
    case "ami":
      return { s: "friend", code: v && /^[a-z2-7]{24}$/.test(v) ? v : null, mail: v === "differe" };
    case "differe":
      return { s: "mail", id: v && MAIL_ID.test(v) ? v : null };
    default:
      return null;
  }
}

export function ChessHub({ notes, shares }: { notes: Notes; shares: OpeningShares }) {
  const locale = useLocale();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t(k, v, locale), [locale]);
  const [tab, setTab] = useState<Tab>("play");
  const [motif, setMotif] = useState<Motif | null>(null);
  const [screen, setScreen] = useState<Screen | null>(null);

  useEffect(() => {
    const read = () => {
      const h = location.hash;
      setScreen(screenOf(h));
      const m = /^#entrainer(?:=(\w+))?$/.exec(h);
      if (m) {
        setMotif(MOTIFS.find((x) => x === m[1]) ?? null);
        setTab("train");
      } else if (h === "#parties") setTab("games");
      else if (/^#(jouer|reprendre|depuis|pendule)\b/.test(h) || !h) setTab("play");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const go = (next: Tab) => {
    setMotif(null);
    setTab(next);
    history.replaceState(null, "", TAB_HASH[next] || location.pathname + location.search);
  };

  const common = { tr, locale };
  switch (screen?.s) {
    case "positions":
      return <ChessPositions key={screen.id ?? ""} id={screen.id} notes={notes} />;
    case "game":
      return <ChessGame key={`${screen.id} ${screen.at === null}`} id={screen.id} at={screen.at} notes={notes} {...common} />;
    case "why":
      return <ChessWhy key={`${screen.id} ${screen.ply}`} id={screen.id} ply={screen.ply} notes={notes} {...common} />;
    case "redo":
      return <ChessRedo key={screen.only ?? ""} only={screen.only} notes={notes} {...common} />;
    case "plan":
      return <ChessPlan key={screen.area} area={screen.area} notes={notes} tr={tr} />;
    case "import":
      return <ChessImport {...common} />;
    case "week":
      return <ChessWeek {...common} />;
    case "coach":
      return <ChessCoach {...common} />;
    case "openings":
      return <ChessOpenings {...common} />;
    case "opening":
      return <ChessOpening key={screen.id} o={openingById(screen.id)!} shares={shares} notes={notes} {...common} />;
    case "learn":
      return <ChessLearn key={screen.what} what={screen.what} notes={notes} {...common} />;
    case "friend":
      return <ChessFriend key={String(screen.mail)} code={screen.code} mail={screen.mail} {...common} />;
    case "mail":
      return screen.id ? <MailRoom key={screen.id} id={screen.id} {...common} /> : <MailList {...common} />;
  }

  return (
    <>
      <div className="chess-tabs" role="tablist" aria-label={tr("chess.title")}>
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
              const step = (e.key === "ArrowRight") === (document.documentElement.dir !== "rtl") ? 1 : -1;
              const next = TABS[(TABS.indexOf(x) + step + TABS.length) % TABS.length];
              go(next);
              document.getElementById(`chess-tab-${next}`)?.focus();
            }}
          >
            <ChessIcon name={TAB_ICON[x]} />
            {tr(TAB_KEY[x])}
          </button>
        ))}
      </div>
      <div id="chess-tabpanel" role="tabpanel" aria-labelledby={`chess-tab-${tab}`}>
        {tab === "play" ? (
          <ChessPlay notes={notes} />
        ) : tab === "train" ? (
          <ChessTraining key={motif ?? ""} notes={notes} start={motif} />
        ) : (
          <ChessGames tr={tr} locale={locale} onPlay={() => go("play")} />
        )}
      </div>
    </>
  );
}
