import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { CHESS_NOTES } from "./chess-play";
import {
  POSITIONS,
  bookMove,
  fromLink,
  nextPosition,
  onTrack,
  outcome,
  parseFrom,
  positionById,
  positionOf,
  tasksDone,
  type PositionState,
} from "./chess-positions";
import { mergePositions, parsePositions, startPosition, winPosition } from "./chess-records";
import fr from "../messages/fr.json";

const at = (id: string) => positionById(id)!;
const state = (s: Partial<PositionState>): PositionState => ({
  fen: "8/8/8/8/8/8/8/8 w - - 0 1",
  mine: 3,
  promoted: false,
  end: null,
  good: true,
  helped: false,
  ...s,
});

describe("positions", () => {
  it("are legal, still open, and have their texts", () => {
    const texts = fr.chessPos as Record<string, string>;
    for (const p of POSITIONS) {
      const c = new Chess(p.fen);
      expect(c.isGameOver(), p.id).toBe(false);
      for (const [board, m] of Object.entries(p.book ?? {}))
        expect(() => new Chess(`${board} ${p.side} - - 0 1`).move(m), `${board} ${m}`).not.toThrow();
      for (const k of ["n", "s", "i"]) expect(texts[`${k}_${p.id}`], `${k}_${p.id}`).toBeTruthy();
      expect(CHESS_NOTES[p.topic]).toBeTruthy();
      if (p.tasks.includes("within") || p.tasks.includes("hold")) expect(p.moves).toBeGreaterThan(0);
    }
  });

  it("are found from a note's board, whoever is to move there", () => {
    expect(positionOf("8/8/4k3/P7/8/8/8/7K w - - 0 1")?.id).toBe("carre");
    expect(positionOf("k7/P7/K7/8/8/8/8/8 b - - 0 1")).toBeNull();
  });
});

describe("how a game goes", () => {
  it("reads the engine's score against the goal", () => {
    expect(onTrack("win", 422)).toBe(true);
    expect(onTrack("win", 58)).toBe(false);
    expect(onTrack("hold", -12)).toBe(true);
    expect(onTrack("hold", -409)).toBe(false);
  });

  it("knows the breakthrough, whichever pawn takes", () => {
    for (const replies of [["fxg6", "gxh6"], ["hxg6", "gxf6"], ["f6"], ["h6"]]) {
      const c = new Chess(at("percee").fen);
      for (const reply of replies) {
        c.move(bookMove(at("percee"), c.fen())!);
        c.move(reply);
      }
      const last = bookMove(at("percee"), c.fen())!;
      expect(last, replies.join(" ")).toBeTruthy();
      c.move(last);
      // The pawn is through: two moves at most from queening, nothing in front.
      expect(Number(last[3])).toBeGreaterThanOrEqual(6);
    }
    expect(bookMove(at("passe"), at("passe").fen)).toBeNull();
  });

  it("wins an ending with a safe promotion, a mate only by mating", () => {
    expect(outcome(at("passe"), state({ promoted: true }))).toBe("won");
    expect(outcome(at("passe"), state({ promoted: true, good: false }))).toBeNull();
    expect(outcome(at("passe"), state({ end: "draw" }))).toBe("failed");
    expect(outcome(at("dame"), state({}))).toBeNull();
    expect(outcome(at("dame"), state({ end: "won" }))).toBe("won");
  });

  it("wins a middlegame by keeping the advantage long enough", () => {
    const p = at("clouage");
    expect(outcome(p, state({ mine: p.moves! - 1 }))).toBeNull();
    expect(outcome(p, state({ mine: p.moves! }))).toBe("won");
    expect(outcome(p, state({ mine: p.moves!, good: false }))).toBeNull();
    expect(outcome(at("centre"), state({ mine: 2, end: "won" }))).toBe("won");
    expect(onTrack("win", 180, p.clear)).toBe(true);
  });

  it("holds with a draw, or long enough", () => {
    expect(outcome(at("carre"), state({ end: "draw" }))).toBe("won");
    expect(outcome(at("carre"), state({ mine: 40 }))).toBeNull();
    expect(outcome(at("philidor"), state({ mine: 11 }))).toBeNull();
    expect(outcome(at("philidor"), state({ mine: 12 }))).toBe("won");
    expect(outcome(at("philidor"), state({ mine: 12, good: false }))).toBeNull();
    expect(outcome(at("philidor"), state({ end: "lost" }))).toBe("failed");
  });

  it("ticks the tasks", () => {
    const p = at("passe");
    const start = tasksDone(p, state({ fen: p.fen }));
    expect([start.take, start.queen, start.alone]).toEqual([false, false, false]);
    const won = tasksDone(p, state({ fen: "3Q4/8/8/8/8/2k5/8/K7 b - - 0 1", promoted: true }));
    expect([won.take, won.queen, won.alone]).toEqual([true, true, true]);
    expect(tasksDone(p, state({ promoted: true, helped: true })).alone).toBe(false);
    expect(tasksDone(at("dame"), state({ end: "won", mine: 15 })).within).toBe(true);
    expect(tasksDone(at("dame"), state({ end: "won", mine: 16 })).within).toBe(false);
    expect(tasksDone(at("carre"), state({ end: "draw", fen: "k7/8/8/8/8/8/8/7K b - - 0 1" })).catch).toBe(true);
  });

  it("goes on to the next one not won, round the list", () => {
    expect(nextPosition("opposition", new Set(["carre"]))?.id).toBe("passe");
    expect(nextPosition("tour", new Set())?.id).toBe("clouage");
    expect(nextPosition("tour", new Set(POSITIONS.map((p) => p.id)))).toBeNull();
  });
});

describe("links from a note", () => {
  it("come back whole", () => {
    const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const link = fromLink(fen, ["e2e4", "c7c5"]);
    expect(link).not.toContain(" ");
    expect(parseFrom(link.split("#")[1])).toEqual({ fen, moves: ["e2e4", "c7c5"] });
    const as = fromLink(fen, [], { color: "b", level: "facile" });
    expect(parseFrom(as.split("#")[1])).toEqual({ fen, moves: [], color: "b", level: "facile" });
    expect(parseFrom("depuis=8/8|")).toEqual({ fen: "8/8", moves: [] });
    expect(parseFrom("reprendre")).toBeNull();
  });
});

describe("the record of positions", () => {
  it("counts tries and wins", () => {
    let r = startPosition({}, "passe");
    expect(r.passe).toEqual({ tries: 1, wins: 0, alone: false, best: null });
    r = winPosition(startPosition(r, "passe"), "passe", 17, true);
    r = winPosition(startPosition(r, "passe"), "passe", 20, false);
    expect(r.passe).toEqual({ tries: 3, wins: 2, alone: true, best: 17 });
    expect(parsePositions(JSON.stringify(r))).toEqual(r);
  });

  it("drops what it can't read", () => {
    expect(parsePositions("nope")).toEqual({});
    expect(parsePositions('{"passe":{"tries":0},"<b>":{"tries":3},"dame":{"tries":1,"wins":0,"alone":true}}')).toEqual({
      dame: { tries: 1, wins: 0, alone: false, best: null },
    });
  });

  it("merges two devices", () => {
    const a = { passe: { tries: 3, wins: 1, alone: false, best: 20 } };
    const b = { passe: { tries: 2, wins: 1, alone: true, best: 14 }, dame: { tries: 1, wins: 0, alone: false, best: null } };
    expect(mergePositions(a, b)).toEqual({ passe: { tries: 3, wins: 1, alone: true, best: 14 }, dame: b.dame });
    expect(mergePositions(b, a)).toEqual(mergePositions(a, b));
  });
});
