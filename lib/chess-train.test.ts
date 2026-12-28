import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BANDS,
  MOTIFS,
  SERIES,
  bandFile,
  bandsBetween,
  clock,
  draw,
  drawRush,
  emptyTrain,
  forkTargets,
  gainOf,
  judge,
  lineSans,
  mergeTrain,
  missed,
  parsePuzzles,
  parseTrain,
  problemOf,
  record,
  seeded,
  stars,
  streak,
  summary,
  type Attempt,
  type Puzzle,
} from "./chess-train";

const load = (b: number) => {
  const rows = JSON.parse(fs.readFileSync(path.join("public", bandFile(b)), "utf8")) as unknown[];
  return { rows, puzzles: parsePuzzles(rows) };
};
const FORK = "2r3k1/p2R2pp/1pN1p3/8/8/8/bP3PPP/6K1 w - - 1 27";
const at = (id: string, ok: Attempt["ok"], t: number, r = 900): Attempt => ({ id, ok, t, r, m: "fork", ms: 20_000 });

describe("the committed problems", () => {
  it("are all well formed, legal, and in the right file", () => {
    const ids = new Set<string>();
    for (const b of BANDS) {
      const { rows, puzzles } = load(b);
      expect(puzzles.length).toBe(rows.length);
      for (const p of puzzles) {
        expect(p.rating >= b && p.rating < b + 200).toBe(true);
        expect(ids.has(p.id)).toBe(false);
        ids.add(p.id);
        const { fen, line } = problemOf(p);
        // Ours, theirs… and it ends on ours.
        expect(line.length % 2).toBe(1);
        const sans = lineSans(fen, line);
        if (p.motif === "mateIn1") expect(line.length).toBe(1);
        if (p.motif === "mateIn2") expect(line.length).toBe(3);
        if (p.motif.startsWith("mate")) expect(sans.at(-1)!.san).toContain("#");
      }
    }
    expect(ids.size).toBeGreaterThan(4000);
  });

  it("cover every motif at the levels most readers play", () => {
    for (const b of [800, 1000, 1200, 1400, 1600]) {
      const { puzzles } = load(b);
      for (const m of MOTIFS) expect(puzzles.filter((p) => p.motif === m).length).toBeGreaterThanOrEqual(40);
    }
  });
});

describe("a problem", () => {
  it("accepts the move, refuses another, ignores an illegal one", () => {
    expect(judge(FORK, "c6e7", "c6e7")).toBe("right");
    expect(judge(FORK, "c6e7", "d7a7")).toBe("wrong");
    expect(judge(FORK, "c6e7", "c6c5")).toBeNull();
  });
  it("accepts any mate", () => {
    // Both rooks mate on the last rank.
    const two = "6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1";
    expect(judge(two, "a1a8", "b1b8")).toBe("right");
  });
  it("tells what a fork attacks and what the line wins", () => {
    expect(forkTargets(FORK, "c6e7")).toEqual([
      { piece: "k", sq: "g8" },
      { piece: "r", sq: "c8" },
    ]);
    expect(gainOf(FORK, ["c6e7", "g8f8", "e7c8"])).toBe(5);
    expect(lineSans(FORK, ["c6e7", "g8f8", "e7c8"])).toEqual([
      { n: "27.", san: "Ne7+", mine: true },
      { n: "", san: "Kf8", mine: false },
      { n: "28.", san: "Nxc8", mine: true },
    ]);
  });
  it("rates its difficulty against the reader", () => {
    expect([stars(800, 1000), stars(1000, 1000), stars(1200, 1000)]).toEqual([1, 2, 3]);
  });
});

describe("the record", () => {
  it("moves the level with rated answers only", () => {
    const won = record(emptyTrain(), at("a", 1, 1), "2026-12-28");
    expect(won.elo).toBe(920);
    expect(won.motifs.fork).toEqual({ elo: 920, n: 1, ok: 1 });
    expect(record(won, at("b", 0, 2), "2026-12-28").elo).toBeLessThan(920);
    expect(record(won, at("b", 2, 2), "2026-12-28").elo).toBe(920);
    expect(record(won, at("b", 0, 2), "2026-12-28", false).elo).toBe(920);
  });

  it("survives storage and drops junk", () => {
    const t = record(emptyTrain(), at("a", 1, 1), "2026-12-28");
    expect(parseTrain(JSON.stringify(t))).toEqual(t);
    expect(parseTrain("{oops")).toEqual(emptyTrain());
    const bad = parseTrain(JSON.stringify({ ...t, log: [{ t: 1 }, null, "x"], day: { d: "x" }, elo: "9" }));
    expect(bad.log).toEqual([]);
    expect(bad.day).toBeNull();
    expect(bad.elo).toBe(900);
  });

  it("counts days in a row, today still to come", () => {
    let t = emptyTrain();
    for (const d of ["2026-12-25", "2026-12-26", "2026-12-27"]) t = record(t, at(d, 1, 1), d);
    expect(streak(t, "2026-12-28")).toBe(3);
    expect(streak(t, "2026-12-29")).toBe(0);
  });

  it("lists the misses not yet made good", () => {
    let t = emptyTrain();
    [at("a", 0, 1), at("b", 0, 2), at("a", 1, 3)].forEach((e) => (t = record(t, e, "2026-12-28")));
    expect(missed(t).map((e) => e.id)).toEqual(["b"]);
  });

  it("sums up thirty days", () => {
    let t = emptyTrain();
    const now = 100 * 86_400_000;
    t = record(t, at("old", 0, 1), "2026-09-01");
    [0, 0, 0, 1, 1, 1].forEach((ok, i) => (t = record(t, at(`p${i}`, ok as 0 | 1, now - i - 1), "2026-12-28")));
    const s = summary(t, now);
    expect(s.pct).toBe(50);
    expect(s.ms).toBe(20_000);
    const row = s.rows.find((r) => r.motif === "fork")!;
    expect(row.pct).toBe(50);
    expect(row.trend).toBe("up");
    expect(s.rows.find((r) => r.motif === "pin")).toMatchObject({ pct: null, level: null, solved: 0 });
  });

  it("merges two devices whichever way round", () => {
    const base = record(emptyTrain(), at("a", 1, 1), "2026-12-27");
    const phone = record(base, at("b", 1, 5), "2026-12-28");
    const desk = record(base, at("c", 0, 3), "2026-12-28");
    const m = mergeTrain(phone, desk);
    expect(m).toEqual(mergeTrain(desk, phone));
    expect(m.log.map((e) => e.id)).toEqual(["a", "c", "b"]);
    expect(m.elo).toBe(phone.elo);
    expect(mergeTrain(m, m)).toEqual(m);
  });
});

describe("the draw", () => {
  const pool = [800, 1000].flatMap((b) => load(b).puzzles);
  it("gives ten problems near the level, of all motifs, the same for a day", () => {
    const go = () => draw(pool, { level: 1000, n: SERIES, rng: seeded("2026-12-28 1000") });
    const s = go();
    expect(s.length).toBe(SERIES);
    expect(new Set(s.map((p) => p.motif)).size).toBe(MOTIFS.length);
    expect(s.every((p) => Math.abs(p.rating - 1000) <= 90)).toBe(true);
    expect(go()).toEqual(s);
    expect(draw(pool, { level: 1000, n: SERIES, rng: seeded("2026-12-29 1000") })).not.toEqual(s);
  });
  it("leaves out what was seen, and keeps to a motif", () => {
    const pins = draw(pool, { level: 900, n: 10, motif: "pin", rng: seeded("x") });
    expect(pins.every((p) => p.motif === "pin")).toBe(true);
    const seen = new Set(pins.map((p) => p.id));
    expect(draw(pool, { level: 900, n: 10, motif: "pin", seen, rng: seeded("x") }).some((p) => seen.has(p.id))).toBe(false);
  });
  it("runs from easy to hard in the race", () => {
    const r = drawRush(pool, 1200, seeded("r"), 10).map((p: Puzzle) => p.rating);
    expect(r[9]).toBeGreaterThan(r[0]);
  });
  it("names the files and the time", () => {
    expect(bandsBetween(950, 1130)).toEqual([800, 1000]);
    expect(bandFile(800)).toBe("/echecs/niveau-0800.json");
    expect(clock(125_000)).toBe("2:05");
  });
});
