import { describe, expect, it } from "vitest";
import { HISTORY_KEY } from "./partner";
import {
  addDuel,
  bestRunSpan,
  busiestWeekday,
  exportDue,
  favouritePart,
  hourProfile,
  monthBadges,
  monthFamily,
  newFamilySince,
  nextTier,
  parseDuels,
  PARTNER_HISTORY_KEY,
  parseWeekGoal,
  scenePassedSince,
  pathsFinishedIn,
  seasonOf,
  STREAK_TIERS,
} from "./progress-extras";

const d = (r: number, c = 0) => ({ r, c });
const sec = (y: number, m: number, day: number, h = 12) => new Date(y, m - 1, day, h).getTime() / 1000;

describe("progress extras", () => {
  it("finds the longest run with its dates, the latest of equal ones", () => {
    const days = { "2026-11-02": d(1), "2026-11-03": d(0, 4), "2026-11-04": d(1), "2026-11-06": d(1), "2026-11-07": d(1), "2026-11-08": d(1), "2026-11-05": d(0) };
    expect(bestRunSpan(days)).toEqual({ len: 3, start: "2026-11-06", end: "2026-11-08" });
    expect(bestRunSpan({})).toEqual({ len: 0, start: "", end: "" });
    expect(bestRunSpan({ "2026-12-31": d(1), "2027-01-01": d(1) }).len).toBe(2);
  });

  it("gives the next streak tier from the server's milestones", () => {
    expect(STREAK_TIERS).toEqual([7, 30, 100]);
    expect(nextTier(0)).toEqual({ at: 7, coins: 50 });
    expect(nextTier(7)?.at).toBe(30);
    expect(nextTier(100)).toBeNull();
  });

  it("tells when in the day notes are finished", () => {
    const h = hourProfile([sec(2026, 12, 1, 20), sec(2026, 12, 2, 21), sec(2026, 12, 3, 9), sec(2026, 12, 4, 19)]);
    expect(h[20]).toBe(1);
    expect(h.reduce((a, b) => a + b)).toBe(4);
    expect(favouritePart(h)).toEqual({ part: "evening", from: 18, to: 23 });
    const late = hourProfile([sec(2026, 12, 1, 23), sec(2026, 12, 2, 1), sec(2026, 12, 3, 2)]);
    expect(favouritePart(late)?.part).toBe("night");
    expect(favouritePart(late)?.to).toBe(5);
    expect(favouritePart(hourProfile([sec(2026, 12, 1)]))).toBeNull();
  });

  it("finds the busiest weekday, Monday first", () => {
    // 2026-12-14 is a Monday.
    expect(busiestWeekday({ "2026-12-14": d(1), "2026-12-07": d(1), "2026-12-15": d(0, 2), "2026-12-16": d(1) })).toEqual({ day: 0, n: 2 });
    expect(busiestWeekday({ "2026-12-14": d(1) })).toBeNull();
  });

  it("finds the month's discipline", () => {
    const store = {
      "social-sciences/languages-dialects/javanais/a": { p: 1000, t: 0, r: sec(2026, 12, 3) },
      "social-sciences/languages-dialects/javanais/b": { p: 1000, t: 0, r: sec(2026, 12, 4) },
      "applied-sciences/physics/c": { p: 1000, t: 0, r: sec(2026, 12, 5) },
      "applied-sciences/physics/old": { p: 1000, t: 0, r: sec(2026, 10, 5) },
      "x/unread": { p: 200, t: 0 },
    };
    expect(monthFamily(store, sec(2026, 12, 1, 0))).toEqual({ family: "langues", n: 2, total: 3 });
    expect(monthFamily(store, sec(2027, 1, 1, 0))).toBeNull();
  });

  it("counts paths finished in a month and the months whose goal was met", () => {
    const store = {
      a: { p: 1000, t: 0, r: sec(2026, 11, 3) },
      b: { p: 1000, t: 0, r: sec(2026, 11, 20) },
      c: { p: 1000, t: 0, r: sec(2026, 10, 1) },
      e: { p: 1000, t: 0, r: sec(2026, 11, 28) },
      f: { p: 500, t: 0 },
    };
    const paths = [{ slugs: ["a", "b"] }, { slugs: ["c", "e"] }, { slugs: ["a", "f"] }, { slugs: [] }];
    expect(pathsFinishedIn(store, paths, sec(2026, 11, 1, 0), sec(2026, 12, 1, 0))).toBe(2);
    expect(monthBadges(store, paths, new Date(2026, 11, 16))).toEqual(["2026-11"]);
    expect(monthBadges(store, paths, new Date(2026, 10, 16))).toEqual([]);
    expect(seasonOf(11)).toBe("winter");
    expect(seasonOf(3)).toBe("spring");
  });

  it("reads the weekly goal, falling back on 5", () => {
    expect(parseWeekGoal("7")).toBe(7);
    expect(parseWeekGoal("4")).toBe(5);
    expect(parseWeekGoal(null)).toBe(5);
  });

  it("spots a discipline read for the first time this week", () => {
    const since = sec(2026, 12, 14, 0);
    const store = {
      "applied-sciences/physics/a": { p: 1000, t: 0, r: sec(2026, 12, 1) },
      "applied-sciences/physics/b": { p: 1000, t: 0, r: sec(2026, 12, 15) },
      "social-sciences/history/c": { p: 1000, t: 0, r: sec(2026, 12, 15) },
    };
    expect(newFamilySince(store, since)).toBe("pensee");
    expect(newFamilySince({ "applied-sciences/physics/b": store["applied-sciences/physics/b"], "applied-sciences/physics/a": store["applied-sciences/physics/a"] }, since)).toBeNull();
  });

  it("keeps a short duel log", () => {
    expect(parseDuels("nope")).toEqual([]);
    expect(parseDuels('[{"at":"2026-12-15T10:00:00Z","won":1},{"x":1}]')).toEqual([{ at: "2026-12-15T10:00:00Z", won: true }]);
    const many = Array.from({ length: 40 }, (_, i) => ({ at: String(i), won: false }));
    expect(addDuel(many, { at: "new", won: true })).toHaveLength(30);
  });

  it("says when an export reminder is due", () => {
    const now = Date.UTC(2026, 11, 16);
    expect(exportDue(true, null, true, now)).toBe(true);
    expect(exportDue(true, now - 10 * 86_400_000, true, now)).toBe(false);
    expect(exportDue(true, now - 31 * 86_400_000, true, now)).toBe(true);
    expect(exportDue(false, null, true, now)).toBe(false);
    expect(exportDue(true, null, false, now)).toBe(false);
  });

  it("finds a partner scene passed this week", () => {
    const since = Date.UTC(2026, 11, 14);
    const raw = JSON.stringify([{ at: "2026-12-15T10:00:00Z", passed: true }, { at: "2026-12-01T10:00:00Z", passed: true }]);
    expect(scenePassedSince(raw, since)).toBe(true);
    expect(scenePassedSince(JSON.stringify([{ at: "2026-12-15T10:00:00Z", passed: false }]), since)).toBe(false);
    expect(scenePassedSince("{", since)).toBe(false);
    expect(PARTNER_HISTORY_KEY).toBe(HISTORY_KEY);
  });
});
