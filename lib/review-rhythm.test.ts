import { describe, expect, it } from "vitest";
import { rhythm, todayShare } from "./review-rhythm";

describe("rhythm", () => {
  const log = { "2026-12-01": [12, 2], "2026-12-03": [4, 0], "2026-11-01": [9, 1] } as Record<string, [number, number]>;
  const days = rhythm(log, [5, 3, 0, 7, 0, 0, 1], "2026-12-03", 21);

  it("spans the week before, today and six days after", () => {
    expect(days).toHaveLength(14);
    expect(days[0]).toMatchObject({ day: "2026-11-26", offset: -7 });
    expect(days[13]).toMatchObject({ day: "2026-12-09", offset: 6 });
  });
  it("takes the past from the log, nothing due", () => {
    expect(days[5]).toEqual({ day: "2026-12-01", offset: -2, done: 12, due: 0 });
    expect(days[6]).toEqual({ day: "2026-12-02", offset: -1, done: 0, due: 0 });
  });
  it("splits today into done and still to do", () => {
    expect(days[7]).toEqual({ day: "2026-12-03", offset: 0, done: 4, due: 21 });
  });
  it("plans the next days from the forecast, skipping its today", () => {
    expect(days.slice(8).map((d) => d.due)).toEqual([3, 0, 7, 0, 0, 1]);
    expect(days.slice(8).every((d) => d.done === 0)).toBe(true);
  });
});

describe("todayShare", () => {
  it("is the done share, rounded", () => {
    expect(todayShare(4, 21)).toBe(16);
    expect(todayShare(5, 0)).toBe(100);
    expect(todayShare(0, 0)).toBe(0);
  });
});
