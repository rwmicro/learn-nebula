"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PGN_MAX, readPgn } from "@/lib/chess-review";
import type { GameRecord } from "@/lib/chess-records";
import { ADD_MAX, FETCH_MAX, PLAYER, SITE_NAME, SPEEDS, picked, type RemoteGame, type Site, type Speed } from "@/lib/chess-sites";
import { newGameId, saveGame, useGames } from "@/lib/client/chess-games";
import { SiteFailure, addRemote, fetchGames, loadFollow, saveFollow, type SiteError } from "@/lib/client/chess-sites";
import { analyse } from "./chess-analysis";
import { ChessIcon } from "./chess-icons";
import { BackLink, useTop, type Tr } from "./chess-ui";

// "#importer": games played elsewhere. By name, from Lichess or Chess.com
// (lib/chess-sites.ts): first the name, then which ones to add; or from their
// PGN, pasted or in a file. They join the list, are read by Stockfish like
// the others, and never touch the Elo.

const ME_KEY = "gkChessName";
const readName = () => {
  try {
    return localStorage.getItem(ME_KEY) ?? "";
  } catch {
    return "";
  }
};

const TABS = ["lichess", "chesscom", "pgn"] as const;
type Tab = (typeof TABS)[number];

export function ChessImport({ tr, locale }: { tr: Tr; locale: string }) {
  const [tab, setTab] = useState<Tab>("lichess");
  const [names, setNames] = useState<Record<Site, string>>({ lichess: "", chesscom: "" });
  const [found, setFound] = useState<{ site: Site; name: string; games: RemoteGame[] } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<SiteError | "name" | null>(null);
  const stop = useRef<AbortController | null>(null);
  const top = useTop(found ? "pick" : "who");
  useEffect(() => {
    const f = loadFollow();
    if (f) {
      // Client-only: the name given last time, on this device.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTab(f.site);
      setNames((n) => ({ ...n, [f.site]: f.name }));
    }
    return () => stop.current?.abort();
  }, []);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (tab === "pgn" || busy !== null) return;
    const name = names[tab].trim();
    if (!PLAYER.test(name)) return setErr("name");
    const c = new AbortController();
    stop.current = c;
    setErr(null);
    setBusy(0);
    try {
      setFound({ site: tab, name, games: await fetchGames(tab, name, { signal: c.signal, onCount: setBusy }) });
    } catch (x) {
      if (!c.signal.aborted) setErr(x instanceof SiteFailure ? x.why : "network");
    } finally {
      setBusy(null);
    }
  };

  if (found) return <PickGames {...found} tr={tr} locale={locale} onBack={() => setFound(null)} />;
  const site = tab === "pgn" ? null : tab;
  return (
    <div className="chess chess-run chess-page chess-narrow chess-import" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href="#parties">{tr("chessGames.tab")}</BackLink>
      </div>
      <h2 className="chess-xl2">{tr("chessGames.whence")}</h2>
      <div className="chess-tabs chess-seg" role="group" aria-label={tr("chessGames.whence")}>
        {TABS.map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={tab === x}
            onClick={() => {
              stop.current?.abort();
              setErr(null);
              setTab(x);
            }}
          >
            {x === "pgn" ? "PGN" : SITE_NAME[x]}
          </button>
        ))}
      </div>
      {site ? (
        <form className="chess-stack" onSubmit={(e) => void search(e)}>
          <label className="chess-name">
            <b>{tr("chessGames.yourName", { s: SITE_NAME[site] })}</b>
            <input
              value={names[site]}
              dir="ltr"
              maxLength={30}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={err === "name" || err === "none"}
              onChange={(e) => {
                setErr(null);
                setNames({ ...names, [site]: e.target.value });
              }}
            />
          </label>
          {err && (
            <p className="chess-error" role="alert">
              {tr(`chessGames.err_${err}`, { s: SITE_NAME[site] })}
            </p>
          )}
          <p className="chess-idea">{tr("chessGames.publicOnly")}</p>
          <p className="chess-quiet">{tr("chessGames.nameSent", { s: SITE_NAME[site] })}</p>
          <button type="submit" className="chess-btn chess-btn--pri chess-wide" aria-disabled={busy !== null || !names[site].trim()}>
            <ChessIcon name="search" />
            <span aria-live="polite">{busy === null ? tr("chessGames.search") : tr("chessGames.searching", { n: busy })}</span>
          </button>
        </form>
      ) : (
        <PgnForm tr={tr} locale={locale} />
      )}
    </div>
  );
}

const PERIODS = [30, 92, null] as const;

function PickGames({ site, name, games, tr, locale, onBack }: { site: Site; name: string; games: RemoteGame[]; tr: Tr; locale: string; onBack: () => void }) {
  const kept = useGames();
  const known = useMemo(() => new Set([...kept.games.map((g) => g.id), ...kept.gone]), [kept]);
  const [now] = useState(() => Math.round(Date.now() / 1000));
  const fresh = useMemo(() => games.filter((g) => !known.has(g.id)), [games, known]);
  const [days, setDays] = useState<number | null>(() => (fresh.some((g) => g.t > now - 92 * 86_400) ? 92 : null));
  // The longest games they play: that is where the mistakes speak.
  const [speeds, setSpeeds] = useState<Speed[]>(() => {
    const has = (["rapid", "long", "blitz", "bullet"] as const).find((s) => fresh.some((g) => g.speed === s));
    return has ? [has] : ["rapid"];
  });
  const [auto, setAuto] = useState(() => loadFollow()?.auto ?? true);
  const chosen = picked(games, { days, speeds }, known, now);
  const inPeriod = fresh.filter((g) => days === null || g.t > now - days * 86_400);
  const add = () => {
    for (const g of addRemote(chosen, name)) analyse(g.id);
    saveFollow({ site, name, speeds, auto, last: Math.max(0, ...games.map((g) => g.t)), at: now });
    window.location.assign("#parties");
  };
  const top = useTop("pick");
  return (
    <div className="chess chess-run chess-page chess-narrow chess-import" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <button type="button" className="chess-positions-back" onClick={onBack}>
          <span aria-hidden="true" className="chess-back-sign">
            ‹
          </span>{" "}
          {SITE_NAME[site]}
        </button>
      </div>
      <h2 className="chess-tally" role="status">
        <b>{chosen.length.toLocaleString(locale)}</b>
        <span>{tr(chosen.length === 1 ? "chessGames.toAdd_1" : "chessGames.toAdd")}</span>
      </h2>
      {chosen.length === ADD_MAX && <p className="chess-quiet">{tr("chessGames.atMost", { n: ADD_MAX })}</p>}
      {!fresh.length && <p className="chess-idea">{tr(games.length ? "chessGames.allHere" : "chessGames.noneThere", { s: SITE_NAME[site] })}</p>}
      <fieldset className="chess-choice">
        <legend>{tr("chessGames.period")}</legend>
        {PERIODS.map((d) => (
          <button key={String(d)} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
            {tr(d === 30 ? "chessGames.days30" : d ? "chessGames.months3" : "chessGames.everything")}
          </button>
        ))}
      </fieldset>
      <fieldset className="chess-choice">
        <legend>{tr("chessGames.speed")}</legend>
        {SPEEDS.map((s) => {
          const n = inPeriod.filter((g) => g.speed === s).length;
          if (!fresh.some((g) => g.speed === s) && !speeds.includes(s)) return null;
          return (
            <button key={s} type="button" aria-pressed={speeds.includes(s)} onClick={() => setSpeeds(speeds.includes(s) ? speeds.filter((x) => x !== s) : [...speeds, s])}>
              {tr(`chessGames.sp_${s}`)} · {n}
            </button>
          );
        })}
      </fieldset>
      <p className="chess-quiet">
        {tr("chessGames.longBetter")}
        {games.length >= FETCH_MAX && ` ${tr("chessGames.lastN", { n: FETCH_MAX })}`}
      </p>
      <label className="chess-switch">
        <span>
          <b>{tr("chessGames.addNext")}</b>
          <small>{tr("chessGames.addNextSub")}</small>
        </span>
        <input type="checkbox" role="switch" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
      </label>
      <button type="button" className="chess-btn chess-btn--pri chess-wide" disabled={!chosen.length && auto === (loadFollow()?.auto ?? false)} onClick={add}>
        {chosen.length ? tr(chosen.length === 1 ? "chessGames.addN_1" : "chessGames.addN", { n: chosen.length }) : tr("chessGames.save")}
      </button>
      <p className="chess-quiet">{tr("chessGames.eloStays")}</p>
    </div>
  );
}

function PgnForm({ tr, locale }: { tr: Tr; locale: string }) {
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
    location.hash = made.length === 1 ? `#partie=${made[0].id}` : "#parties";
  };

  return (
    <div className="chess-stack">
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
    </div>
  );
}
