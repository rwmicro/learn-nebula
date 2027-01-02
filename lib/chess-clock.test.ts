import { describe, expect, it } from "vitest";
import { botDelay, clockLeft, newClock, parseClock, pressClock, startClock, stopClock } from "./chess-clock";

describe("the clock against Stockfish", () => {
  it("starts with the first move, and adds the increment from the second", () => {
    let c = newClock({ min: 3, inc: 5 });
    expect(clockLeft(c, "w", 99_999)).toBe(180_000);
    c = pressClock(c, 1000);
    expect(c.left.w).toBe(180_000);
    expect(clockLeft(c, "b", 11_000)).toBe(170_000);
    c = pressClock(c, 11_000);
    expect(c.left.b).toBe(175_000);
    expect(c.turn).toBe("w");
  });
  it("stops and goes on from where it was", () => {
    let c = pressClock(newClock({ min: 3, inc: 0 }), 0);
    c = stopClock(c, 20_000);
    expect(clockLeft(c, "b", 90_000)).toBe(160_000);
    c = startClock(c, 100_000);
    expect(clockLeft(c, "b", 101_000)).toBe(159_000);
    expect(clockLeft(c, "b", 9_999_999)).toBe(0);
  });
  it("reads back a kept clock, and refuses another shape", () => {
    const c = stopClock(pressClock(newClock({ min: 10, inc: 5 }), 0), 4000);
    expect(parseClock(JSON.parse(JSON.stringify(c)), "b")).toEqual(c);
    expect(parseClock({ ...c, min: 7 }, "b")).toBeNull();
    expect(parseClock({ ...c, left: { w: -1, b: 2 } }, "b")).toBeNull();
    expect(parseClock(null, "b")).toBeNull();
  });
  it("gives the engine a time it can afford", () => {
    for (const left of [0, 800, 30_000, 600_000, 1_800_000])
      for (const chance of [0, 0.5, 1]) {
        const d = botDelay(left, 5, 30, false, chance);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(Math.min(20_000, left / 8 + 1));
      }
    expect(botDelay(600_000, 0, 2, false, 0.5)).toBeLessThan(botDelay(600_000, 0, 30, false, 0.5));
    expect(botDelay(600_000, 0, 30, true, 0.5)).toBeLessThanOrEqual(500);
  });
});
