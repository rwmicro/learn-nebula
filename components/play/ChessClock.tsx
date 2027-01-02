"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CLOCK_ADDED, CLOCK_MINUTES, clockLeft, type Clock, type ClockTime } from "@/lib/chess-clock";
import { clockText } from "@/lib/chess-friend";
import type { Level } from "@/lib/chess-play";
import { PieceIcon } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { BackLink, useTop, type Tr } from "./chess-ui";

// The clock of a game against Stockfish (lib/chess-clock.ts): each face ticks
// by itself, so the board is not drawn again five times a second. And the
// screen where the time is picked ("#pendule").

const LOW = 60_000;

function useLeft(clock: Clock, side: "w" | "b"): number {
  const [now, setNow] = useState(() => Date.now());
  const on = clock.since !== null && clock.turn === side;
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [on]);
  // A clock pressed since the last tick is ahead of `now`.
  return clockLeft(clock, side, Math.max(now, clock.since ?? 0));
}

export function ClockFace({ clock, side }: { clock: Clock; side: "w" | "b" }) {
  const left = useLeft(clock, side);
  const on = clock.turn === side;
  return <time className={`chess-time${on ? " is-on" : ""}${left < LOW ? " is-low" : ""}`}>{clockText(left)}</time>;
}

/** The reader's own: the biggest thing on the screen after the board. */
export function MyClock({ clock, side, turn, tr }: { clock: Clock; side: "w" | "b"; turn: ReactNode; tr: Tr }) {
  const left = useLeft(clock, side);
  const low = left < LOW;
  return (
    <div className={`chess-myclock${low ? " is-low" : ""}`}>
      <time className={clock.turn === side ? "is-on" : undefined}>{clockText(left)}</time>
      <span>
        <strong role="status">{turn}</strong>
        {clock.inc > 0 && <small>{tr("chess.incEach", { n: clock.inc })}</small>}
      </span>
      <span className="chess-bar" aria-hidden="true">
        <i style={{ width: `${Math.min(100, (100 * left) / (clock.min * 60_000))}%` }} />
      </span>
    </div>
  );
}

/** The minutes, the one picked in large. */
export function MinuteDial({ value, onChange, tr }: { value: number; onChange: (m: ClockTime["min"]) => void; tr: Tr }) {
  const i = (CLOCK_MINUTES as readonly number[]).indexOf(value);
  return (
    <fieldset className="chess-dial">
      <legend className="sr-only">{tr("chessFriend.each")}</legend>
      {CLOCK_MINUTES.map((m, k) => (
        <label key={m} data-far={Math.min(2, Math.abs(k - i))}>
          <input type="radio" name="chess-min" checked={value === m} onChange={() => onChange(m)} />
          {m}
        </label>
      ))}
    </fieldset>
  );
}
export function AddedChoice({ value, onChange, tr }: { value: number; onChange: (s: number) => void; tr: Tr }) {
  return (
    <fieldset className="chess-choice is-row">
      <legend>{tr("chessFriend.added")}</legend>
      {CLOCK_ADDED.map((s) => (
        <button key={s} type="button" aria-pressed={value === s} onClick={() => onChange(s)}>
          {tr("chessFriend.sec", { n: s })}
        </button>
      ))}
    </fieldset>
  );
}

export function TimeSetup({
  timed,
  time,
  level,
  icon,
  yours,
  onTimed,
  onTime,
  onStart,
  tr,
}: {
  timed: boolean;
  time: ClockTime;
  level: Level;
  icon: string;
  yours: boolean;
  onTimed: (on: boolean) => void;
  onTime: (t: ClockTime) => void;
  onStart: () => void;
  tr: Tr;
}) {
  const top = useTop("time");
  return (
    <div className="chess chess-run chess-page chess-narrow chess-timesetup" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href="#jouer">{tr("chessTrain.tabPlay")}</BackLink>
      </div>
      <h2 className="chess-xl2">{tr("chessFriend.howLong")}</h2>
      <fieldset className="chess-choice">
        <legend className="sr-only">{tr("chess.clock")}</legend>
        <button type="button" aria-pressed={!timed} onClick={() => onTimed(false)}>
          {tr("chess.noClock")}
        </button>
        <button type="button" aria-pressed={timed} onClick={() => onTimed(true)}>
          {tr("chess.withClock")}
        </button>
      </fieldset>
      {timed && (
        <>
          <MinuteDial value={time.min} onChange={(min) => onTime({ ...time, min })} tr={tr} />
          <p className="chess-dial-sub">
            <b>{tr("chessFriend.each")}</b>
          </p>
          <AddedChoice value={time.inc} onChange={(inc) => onTime({ ...time, inc })} tr={tr} />
        </>
      )}
      <div className="chess-timesetup-vs">
        <span className="chess-avatar" aria-hidden="true">
          <PieceIcon piece={icon} />
        </span>
        <span className="chess-player-name">
          <b>Stockfish, {tr(`chess.lv_${level.id}`)}</b>
          <small>{yours ? tr("chess.eloYours", { e: level.elo }) : level.elo}</small>
        </span>
        <a href="#jouer">{tr("chess.change")}</a>
      </div>
      <p className="chess-quiet">{tr(timed ? "chess.clockText" : "chess.noClockText")}</p>
      <button type="button" className="chess-btn chess-btn--pri chess-wide" onClick={onStart}>
        <ChessIcon name="play" />
        {tr("chess.go")}
      </button>
    </div>
  );
}
