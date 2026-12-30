import type { Square } from "chess.js";

type Tr = (k: string, v?: Record<string, string | number>) => string;

/** Accessible name of a square: "e4 cavalier blanc", or "e4" when empty. */
export const squareName = (tr: Tr) => (sq: Square, key: string | null) =>
  key ? `${sq} ${tr(`chess.p_${key[1]}`)} ${tr(key[0] === "w" ? "chess.white" : "chess.black")}` : sq;
