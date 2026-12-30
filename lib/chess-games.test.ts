import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { START } from "./chess-play";
import { coachSystem, doubtOf } from "./chess-coach";
import { factsOf, impossibleMove, movesIn, sayFacts, standing } from "./chess-explain";
import { beforeAfter, drawPlan, parsePlan, planState, weakMotif } from "./chess-plan";
import {
  addGame,
  areaOf,
  editGame,
  filterGames,
  mergeGames,
  NO_FILTER,
  parseGames,
  removeGame,
  toRedo,
  weakAreas,
  type GameRecord,
  type Games,
} from "./chess-records";
import { analysed, countOf, cropAt, curvePoints, momentsOf, moveNumber, plyOffset, positionsOf, readPgn, reviewOf, toPgn, type PlyEval } from "./chess-review";
import { WEEK, weekOf } from "./chess-week";

// Légal's mate, with White's 4.Nc3 scored as a mistake to have one on each side.
const SANS = "e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#".split(" ");
const game = (id: string, over: Partial<GameRecord> = {}): GameRecord => ({
  id,
  t: 1_000_000,
  level: "facile",
  color: "w",
  score: 1,
  end: "chess.wonMate",
  start: START,
  sans: SANS,
  elo: 812,
  d: 12,
  ...over,
});
/** Scores for the side to move: level, but for the plies given (White's). */
function evalsOf(g: GameRecord, white: Record<number, number>, best: Record<number, string> = {}): PlyEval[] {
  const { fens } = positionsOf(g);
  let v = 20;
  return fens.map((f, i) => {
    v = white[i] ?? v;
    return { best: best[i] ?? null, score: f.split(" ")[1] === "w" ? v : -v };
  });
}
const read = (id: string, over: Partial<GameRecord> = {}) =>
  analysed(game(id, over), evalsOf(game(id, over), { 6: 250, 7: 20, 8: 400, 13: 10000 }, { 6: "c4f7" }));

describe("a game read again", () => {
  it("scores each move, for both sides", () => {
    const g = read("aaaa");
    expect(g.curve).toHaveLength(SANS.length + 1);
    expect(g.sum!.errs.map(([ply]) => ply)).toEqual([6]);
    expect(g.sum!.acc[0]).toBeGreaterThan(g.sum!.acc[1]);
    const list = reviewOf(g)!;
    expect(list[6]).toMatchObject({ mine: true, better: "Bxf7+" });
    expect(["mistake", "blunder"]).toContain(list[6].quality);
    expect(list.at(-1)!.quality).toBe("best");
    expect(Object.values(countOf(list)).reduce((a, b) => a + b, 0)).toBe(7);
  });
  it("keeps the moments that decided it, in order", () => {
    const m = momentsOf(reviewOf(read("aaaa"))!);
    expect(m.map((x) => [x.ply, x.kind])).toEqual([
      [5, "gift"],
      [6, "yours"],
      [7, "gift"],
      [12, "mate"],
    ]);
  });
  it("needs an analysis", () => expect(reviewOf(game("aaaa"))).toBeNull());
  it("numbers the moves of a game started elsewhere", () => {
    expect(moveNumber(START, 0)).toBe("1.");
    expect(moveNumber(START, 11)).toBe("6…");
    const fen = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 12";
    expect(plyOffset(fen)).toBe(23);
    expect(moveNumber(fen, 0)).toBe("12…");
  });
  it("draws the curve from the reader's side", () => {
    const [[, white]] = curvePoints({ color: "w" }, [500], 100, 100);
    const [[, black]] = curvePoints({ color: "b" }, [500], 100, 100);
    expect(white).toBeLessThan(50);
    expect(black).toBeGreaterThan(50);
  });
  it("crops inside the board, around the move", () => {
    expect(cropAt(["a1"], false)).toEqual([0, 4]);
    expect(cropAt(["a1"], true)).toEqual([4, 0]);
    // Longer than the window: where the move lands stays in view.
    const [x, y] = cropAt(["a1", "h8"], false);
    expect(x).toBe(4);
    expect(y).toBe(0);
  });
});

describe("PGN", () => {
  it("writes a game and reads it back", () => {
    const pgn = toPgn(game("aaaa"), { you: "Toi", opp: "Stockfish" });
    const { games, bad } = readPgn(pgn);
    expect(bad).toBe(0);
    expect(games[0]).toMatchObject({ sans: SANS, white: "Toi", black: "Stockfish", white1: 1, start: START });
  });
  it("reads several games and counts the unreadable ones", () => {
    const one = (r: string, m: string) => `[Event "x"]\n[White "A"]\n[Black "B"]\n[Date "2026.05.04"]\n[Result "${r}"]\n\n${m} ${r}`;
    const { games, bad } = readPgn([one("1-0", "1. e4 e5"), one("0-1", "1. e4 Ke4"), one("*", "1. d4")].join("\n\n"));
    expect(bad).toBe(1);
    expect(games.map((g) => g.white1)).toEqual([1, null]);
    expect(games[0].t).toBe(Date.UTC(2026, 4, 4, 12) / 1000);
  });
  it("takes nothing from a text that is not one", () => {
    expect(readPgn("").games).toEqual([]);
    expect(readPgn("bonjour").games).toEqual([]);
  });
});

describe("what a move does", () => {
  const facts = (fen: string, uci: string) => factsOf(fen, uci).map((f) => f.k);
  it("names mates, forks, captures and castling", () => {
    expect(facts("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "a1a8")).toEqual(["mate"]);
    const fork = factsOf("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", "d5c7");
    expect(fork[0]).toMatchObject({ k: "fork", a: { piece: "k" }, b: { piece: "r", sq: "a8" } });
    expect(facts("4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1", "e3d5")[0]).toBe("takeFree");
    expect(facts("4k3/8/8/8/8/8/8/4K2R w K - 0 1", "e1g1")).toContain("castle");
    expect(facts(START, "e2e4")).toEqual(["centre"]);
    expect(facts(START, "g1f3")).toEqual(["develop"]);
    expect(factsOf(START, "e2e5")).toEqual([]);
  });
  it("says whose piece it is", () => {
    const tr = (k: string, v?: Record<string, string | number>) => `${k.split(".")[1]}(${v ? Object.values(v).filter(Boolean).join(",") : ""})`;
    const f = factsOf("4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1", "e3d5");
    expect(sayFacts(f, "b", tr)).toContain("your_q");
    expect(sayFacts(f, "w", tr)).toContain("their_q");
  });
  it("puts a score in words, from the reader's side", () => {
    expect(standing(400, "w")).toBe("won");
    expect(standing(400, "b")).toBe("lost");
    expect(standing(10, "b")).toBe("even");
    expect(standing(-120, "b")).toBe("better");
  });
});

describe("the coach's answers", () => {
  const { fens } = positionsOf(game("aaaa"));
  it("finds the moves a text names, in the reader's letters", () => {
    expect(movesIn("Joue 12.Cf7, puis Dxh8+ ou 0-0 ; la case f7 est faible.", "fr")).toEqual(["Nf7", "Qxh8", "O-O"]);
    expect(movesIn("Play 3…e5 then Nf3.", "en")).toEqual(["e5", "Nf3"]);
  });
  it("refuses a move nobody can play, and a score Stockfish never gave", () => {
    expect(impossibleMove("Joue Cxe5.", [fens[8]], "fr")).toBeNull();
    expect(impossibleMove("Joue Dh7.", [fens[8]], "fr")).toBe("Dh7");
    expect(doubtOf("Joue Dh7.", [fens[8]], [20, 400], "fr")).toEqual({ why: "move", move: "Dh7" });
    expect(doubtOf("Après Cxe5 tu es à +4,0.", [fens[8]], [20, 400], "fr")).toBeNull();
    expect(doubtOf("Après Cxe5 tu es à +7,3.", [fens[8]], [20, 400], "fr")).toEqual({ why: "score" });
  });
  it("tells the model the facts and the language", () => {
    const s = coachSystem({ fen: fens[6], side: "w", played: "4.Cc3", allows: null, better: "4.Fxf7+", before: 250, after: 20, moves: "1.e4 e5" }, "fr");
    expect(s).toContain(fens[6]);
    expect(s).toContain("4.Fxf7+");
    expect(s).toContain("+2.5");
  });
});

describe("the games kept", () => {
  const store = (...g: GameRecord[]): Games => ({ v: 1, games: g, gone: [] });
  it("survive a round trip, and drop what is broken", () => {
    const g = read("aaaa", { note: "à revoir" });
    expect(parseGames(JSON.stringify(store(g))).games).toEqual([g]);
    expect(parseGames("{").games).toEqual([]);
    expect(parseGames(JSON.stringify(store({ ...g, id: "<b>" }))).games).toEqual([]);
    // An analysis that doesn't fit the game goes, the game stays.
    const cut = parseGames(JSON.stringify(store({ ...g, curve: [1, 2] }))).games[0];
    expect(cut.sans).toEqual(SANS);
    expect(cut.sum).toBeUndefined();
  });
  it("merge both devices: analysis, remark, mistakes found again", () => {
    const a = store(game("aaaa", { note: "ici" }));
    const b = store({ ...read("aaaa"), redo: [6] }, game("bbbb", { t: 2_000_000 }));
    const m = mergeGames(a, b);
    expect(m.games.map((g) => g.id)).toEqual(["bbbb", "aaaa"]);
    expect(m.games[1]).toMatchObject({ note: "ici", redo: [6] });
    expect(m.games[1].sum).toBeDefined();
    expect(mergeGames(b, a)).toEqual(m);
  });
  it("a deleted game doesn't come back from the other device", () => {
    const a = removeGame(addGame(store(), game("aaaa")), "aaaa");
    expect(a.games).toEqual([]);
    expect(mergeGames(a, store(game("aaaa"))).games).toEqual([]);
  });
  it("filter, and list what is left to replay", () => {
    const l = [read("aaaa"), game("bbbb", { color: "b", score: 0, level: null, opp: "Zoé" })];
    expect(filterGames(l, { ...NO_FILTER, level: "other" }).map((g) => g.id)).toEqual(["bbbb"]);
    expect(filterGames(l, { ...NO_FILTER, redo: true }).map((g) => g.id)).toEqual(["aaaa"]);
    expect(toRedo(l)).toEqual([{ id: "aaaa", ply: 6 }]);
    expect(toRedo(editGame(store(...l), "aaaa", (g) => ({ ...g, redo: [6] })).games)).toEqual([]);
    const area = areaOf(l[0].sum!.errs[0][1]);
    expect(weakAreas(l)).toEqual([{ area, n: 1 }]);
  });
});

describe("the work plan", () => {
  const g = read("aaaa");
  const area = areaOf(g.sum!.errs[0][1]);
  it("follows what the other screens record", () => {
    const p = drawPlan(area, [g], {}, 5000);
    expect(p.redo).toEqual([{ id: "aaaa", ply: 6 }]);
    expect(parsePlan(JSON.stringify(p))).toEqual(p);
    expect(parsePlan('{"area":"x"}')).toBeNull();
    expect(planState(p, [g], {}, { log: [] }).redo).toEqual([0, 1]);
    const log = Array.from({ length: p.problems }, (_, i) => ({ t: 6000 + i, id: `p${i}`, m: "fork" as const, r: 900, ok: 1 as const, ms: 1 }));
    expect(planState(p, [{ ...g, redo: [6] }], {}, { log }).done).toBe(true);
    // A game deleted since takes its mistake with it.
    expect(planState(p, [], {}, { log: [] }).redo).toEqual([0, 0]);
  });
  it("counts positions won since, not before", () => {
    const p = drawPlan("rooks", [], { lucena: { best: 20, wins: 1, t: 1 } } as never, 0);
    expect(p.positions.map((x) => x.id)).not.toContain("lucena");
    const [first] = p.positions;
    expect(planState(p, [], { [first.id]: { wins: 1 } } as never, { log: [] }).positions).toEqual([1, 2]);
  });
  it("picks the motif found least, and compares before and after", () => {
    expect(weakMotif({ motifs: { fork: { elo: 900, n: 10, ok: 9 }, pin: { elo: 900, n: 10, ok: 2 }, skewer: { elo: 900, n: 1, ok: 0 } } })).toBe("pin");
    const clean = { ...read("cccc", { t: 3_000_000 }), sum: { acc: [99, 60] as [number, number], errs: [] } };
    expect(beforeAfter(area, [clean, g], 2_000_000, areaOf)).toEqual({ before: 1, after: 0, played: 1 });
  });
});

describe("the week", () => {
  it("names the theme missed at least twice", () => {
    const now = 1_000_100;
    const w = weekOf([read("bbbb"), read("aaaa")], now)!;
    expect(w.games).toBe(2);
    expect(w.list).toHaveLength(2);
    expect(["take", "check"]).toContain(w.theme);
    expect(w.delta).toBeNull();
    expect(weekOf([read("aaaa")], now)).toBeNull();
    expect(weekOf([read("bbbb"), read("aaaa")], now + 2 * WEEK)).toBeNull();
  });
});

it("the sample game is legal", () => {
  const c = new Chess();
  for (const s of SANS) c.move(s);
  expect(c.isCheckmate()).toBe(true);
});
