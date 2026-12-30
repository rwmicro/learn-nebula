import { describe, expect, it } from "vitest";
import {
  again,
  clockText,
  finish,
  flagged,
  hello,
  move,
  newFriend,
  parseFriend,
  parseSaved,
  parseTime,
  pause,
  receive,
  resigned,
  timeLeft,
  timeRef,
  type Friend,
  type FriendMsg,
} from "./chess-friend";

const time = parseTime("5-5-w")!;
const host = () => newFriend(time, "host");
const guest = () => newFriend(time, "guest");
/** What one side sends reaches the other as JSON. */
const over = (m: FriendMsg) => parseFriend(JSON.stringify(m))!;

describe("the room's reference", () => {
  it("round-trips, and refuses other times", () => {
    expect(timeRef(time)).toBe("5-5-w");
    for (const bad of ["7-5-w", "5-4-w", "5-5-x", "", null]) expect(parseTime(bad)).toBeNull();
  });
});

describe("messages", () => {
  it("keeps only the ones we know", () => {
    expect(parseFriend('{"t":"mv","n":0,"i":0,"san":"e4","ms":1000}')).toEqual({ t: "mv", n: 0, i: 0, san: "e4", ms: 1000 });
    for (const bad of ["", "[]", "null", "x", '{"t":"mv","n":0,"i":0,"san":"<img>","ms":1}', '{"t":"mv","n":0,"i":-1,"san":"e4","ms":1}', '{"t":"over","n":0,"over":{"white":3,"how":"mate"}}', '{"t":"say","x":" "}', 12])
      expect(parseFriend(bad)).toBeNull();
    expect(parseFriend(JSON.stringify({ t: "say", x: "a".repeat(999) }))).toEqual({ t: "say", x: "a".repeat(200) });
  });
});

describe("a game", () => {
  it("gives each side its colour, and swaps them for the next", () => {
    expect([host().me, guest().me]).toEqual(["w", "b"]);
    let h = finish(host(), resigned("b"));
    h = again(again(h, "theirs", "host"), "mine", "host");
    expect(h).toMatchObject({ n: 1, me: "b", tally: [1, 0], over: null });
    expect(h.log).toHaveLength(1);
  });
  it("starts the clocks after the first move and adds the increment", () => {
    let g = move(host(), "e4", 300_000, 1000);
    expect(g.left.w).toBe(300_000);
    expect(timeLeft(g, "b", 11_000)).toBe(290_000);
    g = move(g, "e5", 290_000, 11_000);
    expect(g.left.b).toBe(295_000);
    // Nobody gives themselves time.
    expect(move(g, "Nf3", 999_999, 12_000).left.w).toBe(305_000);
    expect(move(g, "Ke3", 1, 1)).toBe(g);
  });
  it("ends on mate, and against a bare king the flag is a draw", () => {
    let g = host();
    for (const [i, s] of ["f3", "e5", "g4", "Qh4#"].entries()) g = move(g, s, 300_000, i);
    expect(g.over).toEqual({ white: 0, how: "mate" });
    expect(g.tally).toEqual([0, 1]);
    expect(flagged(host(), "w")).toEqual({ white: 0, how: "flag" });
  });
  it("accepts a move only in turn and from the other side", () => {
    const h = move(host(), "e4", 300_000, 0);
    const g = receive(guest(), over({ t: "mv", n: 0, i: 0, san: "e4", ms: 300_000 }), "guest", 0);
    expect(g.sans).toEqual(h.sans);
    expect(receive(host(), { t: "mv", n: 0, i: 0, san: "e4", ms: 1 }, "host", 0).sans).toEqual([]);
    expect(receive(g, { t: "mv", n: 0, i: 0, san: "e4", ms: 1 }, "guest", 0)).toBe(g);
  });
  it("doesn't let the other one declare their own win", () => {
    const h = move(host(), "e4", 300_000, 0);
    expect(receive(h, { t: "over", n: 0, over: { white: 0, how: "resigned" } }, "host", 1).over).toBeNull();
    expect(receive(h, { t: "over", n: 0, over: { white: 0, how: "mate" } }, "host", 1).over).toBeNull();
    expect(receive(h, { t: "over", n: 0, over: { white: 0, how: "flag" } }, "host", 1).over).toBeNull();
    expect(receive(h, { t: "over", n: 0, over: { white: 0.5, how: "agreed" } }, "host", 1).over).toBeNull();
    expect(receive({ ...h, offer: "mine" }, { t: "over", n: 0, over: { white: 0.5, how: "agreed" } }, "host", 1).over?.how).toBe("agreed");
    expect(receive(h, { t: "over", n: 0, over: { white: 1, how: "resigned" } }, "host", 1).over).toEqual({ white: 1, how: "resigned" });
  });
});

describe("a lost network", () => {
  const played = (f: Friend, sans: string[]) => sans.reduce((g, s, i) => move(g, s, 300_000, i * 1000), f);
  it("stops the clocks, then picks the game up where it was", () => {
    const h = pause(played(host(), ["e4", "e5"]), 6000);
    expect(h.since).toBeNull();
    expect(timeLeft(h, "w", 99_000)).toBe(295_000);
    // The guest reloaded and only knows the first move.
    const g = receive(played(guest(), ["e4"]), over(hello(h, 99_000)), "guest", 99_000);
    expect(g.sans).toEqual(["e4", "e5"]);
    expect(g.left).toEqual(h.left);
    expect(g.since).toBe(99_000);
  });
  it("the host's game stands when the two differ", () => {
    const h = played(host(), ["e4", "e5"]);
    const g = played(guest(), ["e4", "c5"]);
    expect(receive(g, over(hello(h, 0)), "guest", 0).sans).toEqual(["e4", "e5"]);
    expect(receive(h, over(hello(g, 0)), "host", 0).sans).toEqual(["e4", "e5"]);
  });
  it("ignores an impossible game", () => {
    const h = played(host(), ["e4"]);
    expect(receive(h, { t: "hi", n: 0, sans: ["e4", "Ke4"], w: 1, b: 1, over: null }, "host", 0).sans).toEqual(["e4"]);
  });
  it("comes back from storage for three hours, clocks stopped", () => {
    const s = { code: "a".repeat(24), key: "k", at: 1000, game: played(host(), ["e4"]), relay: false };
    expect(parseSaved(JSON.stringify(s), 2000)?.game).toMatchObject({ sans: ["e4"], since: null });
    expect(parseSaved(JSON.stringify(s), 1000 + 4 * 3_600_000)).toBeNull();
    expect(parseSaved("{}", 0)).toBeNull();
  });
});

it("writes the time left", () => {
  expect(clockText(425_000)).toBe("7:05");
  expect(clockText(59_999)).toBe("1:00");
  expect(clockText(9_400)).toBe("0:09.4");
});
