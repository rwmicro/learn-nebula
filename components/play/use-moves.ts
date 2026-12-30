"use client";

import { useMemo, useState } from "react";
import type { Chess, Square } from "chess.js";
import type { BoardProps } from "./ChessBoard";

/** Playing one side of a live board: tap or drag a piece, pick a promotion.
 *  Returns what <ChessBoard> needs for it; `onMove` gets a legal move. */
export function useMoves(pos: Chess, side: "w" | "b", enabled: boolean, onMove: (uci: string) => void): Pick<BoardProps, "sel" | "targets" | "onTap" | "canDrag" | "onDragStart" | "onDrop" | "promo"> {
  const [sel, setSel] = useState<Square | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const own = (sq: Square) => pos.get(sq)?.color === side;
  const from = enabled && sel && own(sel) ? sel : null;
  const targets = useMemo(() => new Set<string>(from ? pos.moves({ square: from, verbose: true }).map((m) => m.to) : []), [from, pos]);
  const play = (uci: string) => {
    setSel(null);
    setPromo(null);
    onMove(uci);
  };
  const go = (a: Square, b: Square): boolean => {
    const m = pos.moves({ square: a, verbose: true }).find((x) => x.to === b);
    if (!m) return false;
    if (m.promotion) {
      setSel(a);
      setPromo({ from: a, to: b });
    } else play(a + b);
    return true;
  };
  return {
    sel: from,
    targets,
    onTap: enabled
      ? (sq) => {
          if (from && targets.has(sq) && go(from, sq)) return;
          setSel(own(sq) && sel !== sq ? sq : null);
        }
      : undefined,
    canDrag: enabled && !promo ? own : undefined,
    onDragStart: setSel,
    onDrop: (a, b) => {
      if (!go(a, b)) setSel(a);
    },
    promo: enabled && promo ? { to: promo.to, color: side, pick: (p) => play(promo.from + promo.to + p), cancel: () => setPromo(null) } : null,
  };
}
