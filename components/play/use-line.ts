"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";
import { judge } from "@/lib/chess-train";
import type { BoardProps } from "./ChessBoard";

// A line to find on the board, move by move: a tactical problem
// (ChessPuzzle.tsx) or a playable review card (components/review/ChessCard.tsx).
// The reader plays their moves, the replies come by themselves; a wrong move
// is shown for a moment, then taken back. The caller gives each line its own
// component `key`, so a new problem starts from a clean state.

const REPLY_MS = 420;
const WRONG_MS = 900;

export interface LineOpts {
  fen: string;
  /** UCI: the reader's move, the reply, the reader's… */
  line: readonly string[];
  /** The opponent's move before `fen`, marked on the board. */
  last?: string;
  /** A move other than the line's may be as good: asked before it is called
   *  wrong. `pos` is the position it is played in. */
  accept?: (pos: string, uci: string) => Promise<boolean>;
  /** Each wrong move. */
  onWrong?: (uci: string, pos: string) => void;
  /** Draw each move to play: a line being learnt. */
  guide?: boolean;
  /** The reader found the last move. */
  onSolved?: () => void;
  label: string;
  squareLabel: BoardProps["squareLabel"];
}

export interface Line {
  /** Spread on <ChessBoard>. */
  board: BoardProps;
  side: "w" | "b";
  /** The whole line has been played, by the reader or by showing it. */
  over: boolean;
  /** The line as played (a mate other than the expected one ends it too). */
  played: string[];
  wrong: boolean;
  /** A move is being checked. */
  asking: boolean;
  /** Point at the piece to move, then draw the move. */
  hint: 0 | 1 | 2;
  setHint: (h: 0 | 1 | 2) => void;
  /** Play the rest of the line on the board. */
  show: () => void;
}

const parts = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });

export function useLine({ fen, line, last, accept, guide, onWrong, onSolved, label, squareLabel }: LineOpts): Line {
  const [played, setPlayed] = useState<string[]>([]);
  const [ended, setEnded] = useState(false);
  const [shown, setShown] = useState(false);
  const [sel, setSel] = useState<Square | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [hint, setHint] = useState<0 | 1 | 2>(0);
  /** A move being checked by `accept`: it stands on the board meanwhile. */
  const [asked, setAsked] = useState<string | null>(null);

  const side = fen.split(" ")[1] as "w" | "b";
  const over = ended || played.length >= line.length;
  const mine = played.length % 2 === 0;
  const pos = useMemo(() => {
    const c = new Chess(fen);
    for (const m of played) c.move(parts(m));
    return c;
  }, [fen, played]);
  // A wrong move stands on the board while it is shown.
  const view = useMemo(() => {
    const shown = wrong ?? asked;
    if (!shown) return pos;
    const c = new Chess(pos.fen());
    c.move(parts(shown));
    return c;
  }, [pos, wrong, asked]);

  // The reply, and the reader's own moves once the solution is asked for.
  useEffect(() => {
    if (over || (mine && !shown)) return;
    const id = setTimeout(() => setPlayed((p) => [...p, line[p.length]]), shown ? REPLY_MS * 1.6 : REPLY_MS);
    return () => clearTimeout(id);
  }, [over, mine, shown, played.length, line]);

  useEffect(() => {
    if (!wrong) return;
    const id = setTimeout(() => setWrong(null), WRONG_MS);
    return () => clearTimeout(id);
  }, [wrong]);

  const yourTurn = !over && !shown && mine && !wrong && !asked;
  const targets = useMemo(
    () => new Set<string>(sel && yourTurn ? pos.moves({ square: sel, verbose: true }).map((m) => m.to) : []),
    [sel, pos, yourTurn],
  );

  const answer = (uci: string) => {
    const expected = line[played.length];
    const v = judge(pos.fen(), expected, uci);
    if (!v) return;
    setSel(null);
    setPromo(null);
    const miss = () => {
      setWrong(uci);
      onWrong?.(uci, pos.fen());
    };
    if (v === "right") return take(uci);
    if (!accept) return miss();
    setAsked(uci);
    void accept(pos.fen(), uci)
      .catch(() => false)
      .then((ok) => {
        setAsked(null);
        if (ok) take(uci);
        else miss();
      });
  };
  const take = (uci: string) => {
    const expected = line[played.length];
    setHint(0);
    const next = [...played, uci];
    setPlayed(next);
    if (uci !== expected || next.length >= line.length) {
      setEnded(true);
      onSolved?.();
    }
  };

  const moveTo = (from: Square, to: Square): boolean => {
    const m = pos.moves({ square: from, verbose: true }).find((x) => x.to === to);
    if (!m) return false;
    if (m.promotion) {
      setSel(from);
      setPromo({ from, to });
    } else answer(from + to);
    return true;
  };
  const own = (sq: Square) => pos.get(sq)?.color === side;
  const lastUci = wrong ?? asked ?? played.at(-1) ?? last ?? null;
  const want = line[played.length];
  const show = useCallback(() => {
    setWrong(null);
    setSel(null);
    setPromo(null);
    setHint(0);
    setShown(true);
  }, []);

  const board: BoardProps = {
    pos: view,
    flip: side === "b",
    label,
    squareLabel,
    sel: yourTurn ? sel : null,
    targets,
    last: lastUci && !wrong ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : null,
    bad: wrong ? [wrong.slice(0, 2), wrong.slice(2, 4)] : undefined,
    pulse: yourTurn && hint === 1 ? want.slice(0, 2) : null,
    arrow: yourTurn && (guide || hint === 2) ? { from: want.slice(0, 2), to: want.slice(2, 4), tone: "hint" } : null,
    badge: wrong
      ? { sq: wrong.slice(2, 4), ok: false }
      : over && !shown && lastUci
        ? { sq: lastUci.slice(2, 4), ok: true }
        : null,
    onTap: yourTurn
      ? (sq) => {
          if (sel && targets.has(sq) && moveTo(sel, sq)) return;
          setSel(own(sq) && sel !== sq ? sq : null);
        }
      : undefined,
    canDrag: yourTurn && !promo ? own : undefined,
    onDragStart: setSel,
    onDrop: (from, to) => {
      if (!moveTo(from, to)) setSel(from);
    },
    promo: promo
      ? {
          to: promo.to,
          color: side,
          pick: (p) => answer(promo.from + promo.to + p),
          cancel: () => setPromo(null),
        }
      : null,
  };

  return { board, side, over, played, wrong: !!wrong, asking: !!asked, hint, setHint, show };
}
