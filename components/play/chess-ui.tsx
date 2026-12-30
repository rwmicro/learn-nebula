"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { boardSvg, evalShare, sanFor } from "@/lib/chess-play";
import { cropAt, curvePoints, gameOpening } from "@/lib/chess-review";
import type { GameRecord } from "@/lib/chess-records";
import { ChessIcon, type ChessIconName } from "./chess-icons";

// Small pieces shared by the screens of /echecs/ about games already played,
// openings and games with a friend.

export type Tr = (k: string, v?: Record<string, string | number>) => string;

/** Part of a board, big enough to read: an `n`-square window around the
 *  squares that matter, or the rows `rows` ([from, count]) across. */
export function Crop({
  fen,
  flip = false,
  around,
  n = 4,
  rows,
  arrow,
  mark,
  className = "",
}: {
  fen: string;
  flip?: boolean;
  around?: readonly string[];
  n?: number;
  rows?: [number, number];
  arrow?: [string, string];
  mark?: string[];
  className?: string;
}) {
  const [x, y] = around?.length ? cropAt(around, flip, n) : [0, rows?.[0] ?? 0];
  const [w, h] = rows ? [8, rows[1]] : [n, n];
  const from = arrow?.[0];
  const to = arrow?.[1];
  const marked = mark?.join(" ");
  const html = useMemo(
    () => ({
      __html: boardSvg(fen, { flip, arrow: from && to ? [from, to] : undefined, mark: marked ? marked.split(" ") : undefined })
        .replace('viewBox="0 0 360 360" width="240" height="240"', `preserveAspectRatio="xMidYMid slice" viewBox="${x * 45} ${y * 45} ${w * 45} ${h * 45}"`),
    }),
    [fen, flip, from, to, marked, x, y, w, h],
  );
  return <span className={`chess-crop ${className}`} style={{ aspectRatio: `${w} / ${h}` }} aria-hidden="true" dangerouslySetInnerHTML={html} />;
}

/** A sheet from the bottom of a phone, a dialog in the middle of a wide
 *  screen: the browser's own <dialog>, closed by Escape or a tap outside. */
export function Sheet({ title, extra, onClose, children, closeLabel }: { title: ReactNode; extra?: ReactNode; onClose: () => void; children: ReactNode; closeLabel: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="chess-sheet chess" aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div className="chess-sheet-in">
        <div className="chess-sheet-head">
          <h2 id={id} className="chess-big">
            {title}
          </h2>
          {extra}
          <button type="button" className="chess-round-btn" aria-label={closeLabel} onClick={() => ref.current?.close()}>
            <ChessIcon name="x" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="chess-positions-back" href={href}>
      <span aria-hidden="true" className="chess-back-sign">
        ‹
      </span>{" "}
      {children}
    </a>
  );
}

/** Proportional bar: each part as wide as its count. */
export function Parts({ parts, label, tall }: { parts: { n: number; tone: string; label: ReactNode }[]; label: string; tall?: boolean }) {
  const shown = parts.filter((p) => p.n);
  return (
    <div className={`chess-parts${tall ? " is-tall" : ""}`}>
      <div className="chess-parts-bar" role="img" aria-label={label}>
        {shown.map((p, i) => (
          <i key={i} className={`is-${p.tone}`} style={{ flexGrow: p.n }} />
        ))}
      </div>
      <p>
        {parts.map((p, i) => (
          <span key={i}>
            <i className={`chess-key is-${p.tone}`} aria-hidden="true" />
            {p.label}
          </span>
        ))}
      </p>
    </div>
  );
}

/** The game as one line, the reader's side up, with dots on the moments. */
export function GameCurve({ g, dots, at, onPick, label }: { g: GameRecord; dots: { ply: number; tone: string }[]; at?: number; onPick?: (ply: number) => void; label: string }) {
  const W = 600;
  const H = 150;
  if (!g.curve) return null;
  const pts = curvePoints(g, g.curve, W, H);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <div className="chess-curve-wrap">
      <svg
        className="chess-curve is-big"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
        onClick={
          onPick &&
          ((e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onPick(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))));
          })
        }
      >
        <line className="chess-curve-mid" x1="0" y1={H / 2} x2={W} y2={H / 2} />
        <path className="chess-curve-fill" d={`M0,${H} L${line.split(" ").join(" L")} L${W},${H}Z`} />
        <polyline className="chess-curve-line" points={line} />
        {at !== undefined && <line className="chess-curve-cur" x1={pts[at][0]} y1="0" x2={pts[at][0]} y2={H} />}
      </svg>
      <div className="chess-curve-dots" aria-hidden="true">
        {dots.map((d) => (
          <i key={d.ply} className={`is-${d.tone}`} style={{ left: `${(pts[d.ply + 1][0] / W) * 100}%`, top: `${(pts[d.ply + 1][1] / H) * 100}%` }} />
        ))}
      </div>
    </div>
  );
}

/** The rating after each game. */
export function EloCurve({ values, label }: { values: readonly number[]; label: string }) {
  const W = 600;
  const H = 130;
  const lo = Math.min(...values);
  const span = Math.max(Math.max(...values) - lo, 40);
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * W, H - 8 - ((v - lo) / span) * (H - 20)]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" L");
  return (
    <svg className="chess-elo-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <path className="chess-curve-fill" d={`M0,${H} L${line} L${W},${H}Z`} />
      <path className="chess-elo-line" d={`M${line}`} />
    </svg>
  );
}

export const levelName = (g: Pick<GameRecord, "level" | "opp">, tr: Tr) =>
  g.level ? tr(`chess.lv_${g.level}`) : g.opp || tr("chessGames.someone");
export const resultWord = (score: number, tr: Tr) => tr(score === 1 ? "chess.lastWon" : score === 0 ? "chess.lastLost" : "chess.lastDraw");
export const gameDay = (t: number, locale: string, long = false) =>
  new Date(t * 1000).toLocaleDateString(locale, {
    day: "numeric",
    month: long ? "long" : "short",
    ...(new Date(t * 1000).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
  });
export const gameTitle = (g: GameRecord, tr: Tr, locale: string) => gameOpening(g, locale) ?? tr("chessGames.fromPosition");

/** "12.Cf7": number and move, always read left to right. */
export function Mv({ n, san, locale }: { n?: string; san: string; locale: string }) {
  return (
    <bdi dir="ltr" className="chess-mvname">
      {n}
      {sanFor(san, locale)}
    </bdi>
  );
}
/** The same for a sentence built by the messages: isolated by characters. */
export const ltr = (s: string) => `\u2066${s}\u2069`;
/** The left-to-right mark keeps the sign before the number in Arabic. */
export const signed = (n: number) => `\u200e${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;

/** Scrolls a screen that takes the page to its top when it opens. */
export function useTop(key: unknown) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Below the floating header on a phone, the board whole on the screen.
    if (window.innerWidth < 640 && top.current?.querySelector(".chess-main")) top.current.scrollIntoView({ block: "start", behavior: "instant" });
    else window.scrollTo({ top: 0, behavior: "instant" });
  }, [key]);
  return top;
}

/** A message with a number: its `…_1` form for one. */
export const count = (tr: Tr, key: string, n: number, v?: Record<string, string | number>) => tr(n === 1 ? `${key}_1` : key, { n, ...v });

/** The board's scale, for the reader's side at the bottom. */
export function EvalStrip({ white, flip, label }: { white: number; flip: boolean; label: string }) {
  return (
    <div className={`chess-strip${flip ? " is-flip" : ""}`} role="img" aria-label={label}>
      <i style={{ inlineSize: `${evalShare(white)}%` }} />
    </div>
  );
}

/** First, back, play, next, last. */
export function Transport({ at, max, onGo, tr, start = 0 }: { at: number; max: number; onGo: (n: number) => void; tr: Tr; start?: number }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => (at < max ? onGo(at + 1) : setPlaying(false)), at < max ? 1100 : 0);
    return () => clearTimeout(id);
  }, [playing, at, max, onGo]);
  const btn = (icon: ChessIconName, label: string, to: number, off: boolean, pri = false) => (
    <button
      type="button"
      className={`chess-round-btn${pri ? " is-pri" : ""}`}
      aria-label={label}
      disabled={off}
      onClick={() => {
        setPlaying(false);
        onGo(to);
      }}
    >
      <ChessIcon name={icon} />
    </button>
  );
  return (
    <div className="chess-transport">
      {btn("first", tr("chessGames.toFirst"), start, at <= start)}
      {btn("prev", tr("chess.prev"), at - 1, at <= start)}
      <button
        type="button"
        className="chess-round-btn"
        aria-label={tr(playing ? "chessGames.pause" : "chessGames.playAll")}
        onClick={() => {
          if (!playing && at >= max) onGo(start);
          setPlaying(!playing);
        }}
      >
        <ChessIcon name={playing ? "pause" : "play"} />
      </button>
      {btn("fwd", tr("chess.next"), at + 1, at >= max, true)}
      {btn("last", tr("chessGames.toLast"), max, at >= max)}
    </div>
  );
}

/** "Computed by Stockfish on your device, no AI." */
export const ByStockfish = ({ tr }: { tr: Tr }) => (
  <p className="chess-by">
    <ChessIcon name="chip" />
    {tr("chessCoach.by")}
  </p>
);
