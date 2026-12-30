"use client";

import { useMemo, useState } from "react";
import { PGN_MAX, readPgn } from "@/lib/chess-review";
import type { GameRecord } from "@/lib/chess-records";
import { newGameId, saveGame } from "@/lib/client/chess-games";
import { analyse } from "./chess-analysis";
import { ChessIcon } from "./chess-icons";
import { Sheet, type Tr } from "./chess-ui";

// Games played elsewhere, from their PGN (pasted, or a .pgn file): they join
// the list, are read by Stockfish like the others, and never touch the Elo.

const ME_KEY = "gkChessName";
const readName = () => {
  try {
    return localStorage.getItem(ME_KEY) ?? "";
  } catch {
    return "";
  }
};

export function ChessImport({ tr, locale, onClose }: { tr: Tr; locale: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const [side, setSide] = useState<"w" | "b" | null>(null);
  const { games, bad } = useMemo(() => readPgn(text), [text]);
  const usable = games.filter((g) => g.white1 !== null);

  /** Which side is the reader: the name they used last time, or the one
   *  found in every game. */
  const guess = useMemo(() => {
    const names = usable.flatMap((g) => [g.white, g.black]).filter(Boolean);
    const known = readName();
    if (known && names.includes(known)) return known;
    return usable.length > 1 ? (names.find((n) => usable.every((g) => g.white === n || g.black === n)) ?? "") : "";
  }, [usable]);
  const colorOf = (g: (typeof usable)[number]): "w" | "b" | null =>
    side ?? (guess && g.white === guess ? "w" : guess && g.black === guess ? "b" : null);
  const ready = usable.length > 0 && usable.every((g) => colorOf(g));
  const first = usable[0];

  const add = () => {
    const now = Math.round(Date.now() / 1000);
    const made = usable.map((g, i): GameRecord => {
      const color = colorOf(g)!;
      const mine = color === "w" ? g.white1! : 1 - g.white1!;
      const opp = color === "w" ? g.black : g.white;
      return {
        id: newGameId(),
        t: Math.min(now, g.t ?? now - i),
        level: null,
        ...(opp ? { opp } : {}),
        color,
        score: mine as 0 | 0.5 | 1,
        end: "chessGames.imported",
        start: g.start,
        sans: g.sans,
        elo: null,
        d: null,
      };
    });
    const me = first && (colorOf(first) === "w" ? first.white : first.black);
    try {
      if (me) localStorage.setItem(ME_KEY, me);
    } catch {
      /* storage blocked */
    }
    for (const g of made) saveGame(g);
    for (const g of made) analyse(g.id);
    if (made.length === 1) location.hash = `#partie=${made[0].id}`;
    else onClose();
  };

  return (
    <Sheet title={tr("chessGames.import")} closeLabel={tr("chess.endClose")} onClose={onClose}>
      <p className="chess-quiet">{tr("chessGames.importText")}</p>
      <textarea
        className="chess-field"
        dir="ltr"
        rows={6}
        value={text}
        maxLength={PGN_MAX}
        aria-label="PGN"
        placeholder="1. e4 e5 2. Nf3 Nc6 3. Bc4 …"
        onChange={(e) => {
          setText(e.target.value);
          setSide(null);
        }}
      />
      <label className="chess-btn chess-file">
        <ChessIcon name="dl" />
        {tr("chessGames.pgnFile")}
        <input
          type="file"
          accept=".pgn,application/x-chess-pgn,text/plain"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void f.slice(0, PGN_MAX).text().then(setText);
          }}
        />
      </label>
      {text.trim() && (
        <p role="status" className={usable.length ? "chess-quiet" : "chess-error"}>
          {usable.length ? tr("chessGames.found", { n: usable.length }) : tr("chessGames.unread")}
          {usable.length > 0 && bad + games.length - usable.length > 0 && ` ${tr("chessGames.skipped", { n: bad + games.length - usable.length })}`}
        </p>
      )}
      {first && (
        <fieldset className="chess-choice">
          <legend>{tr("chessGames.youWere")}</legend>
          {(["w", "b"] as const).map((c) => (
            <button key={c} type="button" aria-pressed={(side ?? colorOf(first)) === c} onClick={() => setSide(c)}>
              {tr(c === "w" ? "chess.whites" : "chess.blacks")}
              {(c === "w" ? first.white : first.black) && ` · ${c === "w" ? first.white : first.black}`}
            </button>
          ))}
        </fieldset>
      )}
      <button type="button" className="chess-btn chess-btn--pri chess-wide" disabled={!ready} onClick={add} lang={locale}>
        {tr("chessGames.add")}
      </button>
    </Sheet>
  );
}
