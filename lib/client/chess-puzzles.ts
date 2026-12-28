/**
 * The problem files of /echecs/ (public/echecs/niveau-*.json), fetched by
 * 200-point band around the reader's level and kept for the visit.
 */
import { bandFile, bandsBetween, parsePuzzles, type Puzzle } from "../chess-train";

const cache = new Map<number, Promise<Puzzle[]>>();

function loadBand(band: number): Promise<Puzzle[]> {
  let p = cache.get(band);
  if (!p) {
    p = fetch(bandFile(band)).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parsePuzzles(await r.json());
    });
    // A failed load must not be remembered: the next tap tries again.
    p.catch(() => cache.delete(band));
    cache.set(band, p);
  }
  return p;
}

/** Every problem of the files covering two ratings. */
export async function loadPuzzles(lo: number, hi: number): Promise<Puzzle[]> {
  return (await Promise.all(bandsBetween(lo, hi).map(loadBand))).flat();
}

/** Given problems, by id and rating (the rating tells the file). */
export async function loadById(refs: readonly { id: string; r: number }[]): Promise<Map<string, Puzzle>> {
  if (!refs.length) return new Map();
  const bands = [...new Set(refs.flatMap((x) => bandsBetween(x.r, x.r)))];
  const all = (await Promise.all(bands.map(loadBand))).flat();
  const want = new Set(refs.map((x) => x.id));
  return new Map(all.filter((p) => want.has(p.id)).map((p) => [p.id, p]));
}
