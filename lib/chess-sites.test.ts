import { describe, expect, it } from "vitest";
import { ADD_MAX, fromChessCom, fromLichess, monthsOf, parseFollow, picked, toRecord, type RemoteGame } from "./chess-sites";
import { parseGames } from "./chess-records";

const line = (o: object = {}) => ({
  id: "AbCd1234",
  variant: "standard",
  speed: "rapid",
  status: "mate",
  createdAt: 1_798_883_000_000,
  lastMoveAt: 1_798_884_000_000,
  players: { white: { user: { name: "Ana" } }, black: { user: { name: "Beto" } } },
  winner: "black",
  moves: "f3 e5 g4 Qh4#",
  ...o,
});
const com = (o: object = {}) => ({
  url: "https://www.chess.com/game/live/161596628091",
  rules: "chess",
  time_class: "blitz",
  end_time: 1_798_884_000,
  white: { username: "Ana", result: "win" },
  black: { username: "Beto", result: "resigned" },
  pgn: '[White "Ana"]\n[Black "Beto"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:02:55.9]} 1... e5 2. Nf3 Nc6 3. Bb5 1-0',
  ...o,
});

describe("Lichess", () => {
  it("reads a game, with an id of its own whatever the capitals", () => {
    const g = fromLichess(line())!;
    expect(g).toMatchObject({ site: "lichess", speed: "rapid", white: "Ana", black: "Beto", white1: 0, t: 1_798_884_000 });
    expect(g.id).toMatch(/^[a-z0-9]{4,24}$/);
    expect(fromLichess(line({ id: "aBcD1234" }))!.id).not.toBe(g.id);
  });
  it("leaves variants and games that never were", () => {
    expect(fromLichess(line({ variant: "atomic" }))).toBeNull();
    expect(fromLichess(line({ status: "aborted" }))).toBeNull();
    expect(fromLichess(line({ moves: "e4 e5" }))).toBeNull();
    expect(fromLichess("x")).toBeNull();
  });
});

describe("Chess.com", () => {
  it("reads a month, latest first, without the variants", () => {
    const gs = fromChessCom({ games: [com(), com({ rules: "chess960" }), com({ url: "https://www.chess.com/game/daily/12345", time_class: "daily", end_time: 1_798_885_000 })] });
    expect(gs.map((g) => [g.id, g.speed])).toEqual([["cd12345", "long"], ["cl161596628091", "blitz"]]);
    expect(fromChessCom(null)).toEqual([]);
  });
  it("only follows its own archives", () => {
    const u = "https://api.chess.com/pub/player/ana/games/2026/";
    expect(monthsOf({ archives: [`${u}11`, `${u}12`, "https://evil.example/2026/12"] })).toEqual([`${u}12`, `${u}11`]);
  });
});

describe("a picked game", () => {
  it("becomes the reader's own, seen from their side", () => {
    const r = toRecord(fromLichess(line())!, "beto")!;
    expect(r).toMatchObject({ color: "b", score: 1, opp: "Ana", src: "lichess", sans: ["f3", "e5", "g4", "Qh4#"] });
    expect(toRecord(fromChessCom({ games: [com()] })[0], "Ana")).toMatchObject({ color: "w", score: 1, src: "chesscom", sans: ["e4", "e5", "Nf3", "Nc6", "Bb5"] });
    // Survives storage, and the trip to another device.
    expect(parseGames(JSON.stringify({ v: 1, games: [r], gone: [] })).games[0]).toMatchObject({ id: r.id, src: "lichess" });
  });
  it("is nobody else's, and has to be playable", () => {
    expect(toRecord(fromLichess(line())!, "carla")).toBeNull();
    expect(toRecord(fromLichess(line({ moves: "e4 e5 Ke3 a6" }))!, "ana")).toBeNull();
  });
  it("is picked by period and speed, once, a hundred at most", () => {
    const now = 1_798_884_000;
    const g = (id: string, t: number, speed: RemoteGame["speed"]): RemoteGame => ({ id, t, speed, site: "lichess", white: "a", black: "b", white1: 1, moves: "" });
    const all = [g("a", now - 10, "rapid"), g("b", now - 20, "blitz"), g("c", now - 90 * 86_400, "rapid")];
    expect(picked(all, { days: 30, speeds: ["rapid"] }, new Set(), now).map((x) => x.id)).toEqual(["a"]);
    expect(picked(all, { days: null, speeds: ["rapid"] }, new Set(["a"]), now).map((x) => x.id)).toEqual(["c"]);
    expect(picked(Array.from({ length: 150 }, (_, i) => g(`g${i}`, now, "rapid")), { days: null, speeds: ["rapid"] }, new Set(), now)).toHaveLength(ADD_MAX);
  });
});

it("what is kept of a site is checked", () => {
  const f = { site: "lichess", name: "Ana", speeds: ["rapid", "x"], auto: true, last: 5, at: -1 };
  expect(parseFollow(JSON.stringify(f))).toEqual({ ...f, speeds: ["rapid"], at: 0 });
  expect(parseFollow(JSON.stringify({ ...f, name: "a/../b" }))).toBeNull();
  expect(parseFollow("{")).toBeNull();
});
