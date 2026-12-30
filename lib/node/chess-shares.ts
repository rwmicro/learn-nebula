import lichess from "../data/lichess-openings.json";
import { Chess } from "chess.js";
import { OPENING_SET, type OpeningShares } from "../chess-openings";
import { uciOf } from "../chess-review";

/** What opponents answer to each opening of /echecs/#ouvertures, in percent
 *  of the games of the vault's Lichess count that reached it. Only that
 *  subset ships with the page. */
export function openingShares(): OpeningShares {
  const positions = lichess.positions as unknown as Record<string, { bands: Record<string, number[]>; next: [string, number][] }>;
  const out: OpeningShares = {};
  for (const o of OPENING_SET) {
    const c = new Chess();
    const p = positions[o.sans.split(" ").map((s) => uciOf(c.move(s))).join(" ")];
    if (!p) continue;
    const games = Object.values(p.bands).reduce((s, b) => s + b.reduce((a, x) => a + x, 0), 0);
    out[o.id] = {
      games,
      share: Object.fromEntries(p.next.map(([san, n]): [string, number] => [san, Math.round((100 * n) / games)]).filter(([, pct]) => pct >= 3)),
    };
  }
  return out;
}
