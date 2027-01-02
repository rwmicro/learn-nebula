import { beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { DAY_MS, mailName, mailTime, parseAct, sortMail } from "../lib/chess-mail";
import { ACCOUNT_SCHEMA, deleteUser, upsertUser } from "./account-store";
import { CHESS_SCHEMA, MAX_OPEN, actChess, createChess, listChess, openChess, pruneChess, type Acted } from "./chess-store";
import { PUSH_SCHEMA, addChessPush, chessPushes, hasChessPush } from "./push-store";
import { chessPayload } from "./chess-push";

const T = Date.parse("2027-01-02T10:00:00Z");
let db: Database.Database;
let a: number;
let b: number;
let c: number;
beforeEach(() => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(ACCOUNT_SCHEMA);
  db.exec(PUSH_SCHEMA);
  db.exec(CHESS_SCHEMA);
  [a, b, c] = ["a", "b", "c"].map((x) => upsertUser(db, `${x}@example.org`).id);
});
const ok = (r: ReturnType<typeof actChess>): Acted => {
  if (typeof r === "string") throw new Error(r);
  return r;
};
/** A game between a (white) and b. */
const started = (days = 3) => {
  const id = createChess(db, a, { name: "Alix", color: "w", days }, T)!;
  ok(actChess(db, id, b, { act: "enter", name: "Noa" }, T));
  return id;
};
const play = (id: string, uid: number, n: number, san: string, now = T) => actChess(db, id, uid, { act: "play", n, san }, now);

describe("an invitation", () => {
  it("shows a stranger only what they need to answer it", () => {
    const id = createChess(db, a, { name: "Alix", color: "w", days: 3 }, T)!;
    expect(id).toMatch(/^[a-z2-7]{24}$/);
    expect(openChess(db, id, null, T)).toEqual({ invite: { id, state: "open", from: "Alix", color: "b", days: 3 } });
    expect(listChess(db, a, T)[0]).toMatchObject({ state: "invite", me: "w", them: null });
  });
  it("is taken once", () => {
    const id = createChess(db, a, { name: "Alix", color: "w", days: 3 }, T)!;
    const r = ok(actChess(db, id, b, { act: "enter", name: "Noa" }, T));
    expect(r.game).toMatchObject({ state: "on", me: "b", them: "Alix", left: 3 * DAY_MS });
    expect(r.tell).toEqual({ to: a, what: "joined", from: "Noa" });
    expect(actChess(db, id, c, { act: "enter", name: "Sacha" }, T)).toBe("taken");
    expect(openChess(db, id, c, T)).toMatchObject({ invite: { state: "taken", from: "" } });
  });
  it("can be taken back before, not after", () => {
    const id = createChess(db, a, { name: "Alix", color: "w", days: 3 }, T)!;
    expect(actChess(db, id, b, { act: "cancel" }, T)).toBe("not-found");
    expect(ok(actChess(db, id, a, { act: "cancel" }, T)).game).toBeNull();
    expect(openChess(db, id, a, T)).toBeNull();
    expect(actChess(db, started(), a, { act: "cancel" }, T)).toBe("not-now");
  });
  it("is limited in number, and forgotten after a month", () => {
    for (let i = 0; i < MAX_OPEN; i++) expect(createChess(db, a, { name: "Alix", color: "w", days: 1 }, T)).not.toBeNull();
    expect(createChess(db, a, { name: "Alix", color: "w", days: 1 }, T)).toBeNull();
    pruneChess(db, T + 31 * DAY_MS);
    expect(listChess(db, a, T)).toEqual([]);
  });
});

describe("a game", () => {
  it("takes legal moves, in turn, on the position the server has", () => {
    const id = started();
    expect(play(id, b, 0, "e5")).toBe("not-now");
    expect(play(id, c, 0, "e4")).toBe("not-found");
    expect(play(id, a, 0, "e5")).toBe("illegal");
    expect(ok(play(id, a, 0, "e4")).tell).toMatchObject({ to: b, what: "move", san: "e4", from: "Alix" });
    expect(play(id, b, 0, "e5")).toBe("not-now");
    expect(ok(play(id, b, 1, "e5", T + DAY_MS)).game).toMatchObject({ sans: ["e4", "e5"], left: 3 * DAY_MS });
  });
  it("ends by mate, with the points", () => {
    const id = started();
    ["f3", "e5", "g4"].forEach((s, i) => ok(play(id, i % 2 ? b : a, i, s)));
    const r = ok(play(id, b, 3, "Qh4#"));
    expect(r.game).toMatchObject({ state: "over", over: { how: "mate", white: 0 } });
    expect(r.tell?.what).toBe("over");
    expect(play(id, a, 4, "a3")).toBe("not-now");
  });
  it("is lost on time by the side to move, whoever looks", () => {
    const id = started(1);
    ok(play(id, a, 0, "e4"));
    expect(openChess(db, id, a, T + DAY_MS - 1)).toMatchObject({ game: { state: "on", left: 1 } });
    expect(openChess(db, id, a, T + 5 * DAY_MS)).toMatchObject({ game: { state: "over", over: { how: "flag", white: 1 }, at: T + DAY_MS } });
    expect(play(id, b, 1, "e5", T + 5 * DAY_MS)).toBe("not-now");
  });
  it("is drawn when both want it, and a move answers the offer", () => {
    const id = started();
    ok(play(id, a, 0, "e4"));
    expect(ok(actChess(db, id, a, { act: "offer" }, T)).tell?.what).toBe("offer");
    expect(actChess(db, id, a, { act: "accept" }, T)).toBe("not-now");
    expect(ok(play(id, b, 1, "e5")).game!.offer).toBeNull();
    ok(actChess(db, id, a, { act: "offer" }, T));
    ok(actChess(db, id, b, { act: "decline" }, T));
    ok(actChess(db, id, b, { act: "offer" }, T));
    expect(ok(actChess(db, id, a, { act: "accept" }, T)).game!.over).toEqual({ how: "agreed", white: 0.5 });
  });
  it("is resigned, and messages carry who said them", () => {
    const id = started();
    ok(actChess(db, id, a, { act: "tell", x: "Bonne partie" }, T));
    expect(openChess(db, id, b, T)).toMatchObject({ game: { talk: [{ mine: false, x: "Bonne partie" }] } });
    expect(ok(actChess(db, id, b, { act: "concede" }, T)).game!.over).toEqual({ how: "resigned", white: 1 });
  });
  it("goes with the account of either player", () => {
    started();
    deleteUser(db, b);
    expect(listChess(db, a, T)).toEqual([]);
  });
});

describe("what the page sends", () => {
  it("is checked", () => {
    expect(mailName("  Alix\n\u202e  B ")).toBe("Alix B");
    expect(mailName("x".repeat(99))).toHaveLength(30);
    expect(parseAct({ act: "enter", name: " \n" })).toBeNull();
    expect(parseAct({ act: "play", n: 0, san: "e4; DROP" })).toBeNull();
    expect(parseAct({ act: "delete" })).toBeNull();
    expect(parseAct({ act: "play", n: 2, san: "O-O-O+", more: 1 })).toEqual({ act: "play", n: 2, san: "O-O-O+" });
  });
});

describe("the list", () => {
  it("puts the most urgent of my turns first", () => {
    const slow = started(7);
    const fast = started(1);
    const sent = started(3);
    ok(play(sent, a, 0, "d4"));
    const s = sortMail(listChess(db, a, T));
    expect(s.mine.map((g) => g.id)).toEqual([fast, slow]);
    expect(s.theirs.map((g) => g.id)).toEqual([sent]);
  });
  it("says the time in one unit", () => {
    const h = 3_600_000;
    expect(mailTime(71.9 * h)).toEqual({ n: 3, unit: "d" });
    expect(mailTime(47 * h)).toEqual({ n: 47, unit: "h" });
    expect(mailTime(0.5 * h)).toEqual({ n: 30, unit: "min" });
    expect(mailTime(10)).toEqual({ n: 1, unit: "min" });
  });
});

describe("the notification", () => {
  it("says who played what, in the reader's language, and opens the game", () => {
    const p = chessPayload({ to: a, what: "move", from: "Alix", san: "Qb6" }, "abc", "fr", "https://x.net");
    expect(p.notification.body).toContain("Alix");
    expect(p.notification.body).toContain("Db6");
    expect(p.notification.navigate).toBe("https://x.net/echecs/#differe=abc");
    expect(chessPayload({ to: a, what: "over", from: "Alix", end: { how: "resigned", white: 1 } }, "abc", "en", "").notification.body).toBe("Alix resigned. You win.");
  });
  it("is a choice of its own, per browser", () => {
    const s = { endpoint: "https://fcm.googleapis.com/1", userId: a, p256dh: "k", auth: "a", locale: "fr" };
    expect(addChessPush(db, s)).toBe(true);
    expect(hasChessPush(db, s.endpoint, a)).toBe(true);
    addChessPush(db, { ...s, userId: b });
    expect(chessPushes(db, a)).toEqual([]);
    expect(chessPushes(db, b)).toHaveLength(1);
  });
});
