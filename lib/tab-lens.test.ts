import { describe, expect, it } from "vitest";
import {
  LENS,
  atRest,
  jelly,
  releaseSlot,
  rubberBand,
  softLimit,
  spring,
  stepSpring,
  type Spring,
} from "./tab-lens";

describe("spring", () => {
  it("settles on its target, at any frame rate", () => {
    for (const fps of [30, 60, 120]) {
      const s: Spring = { x: 0, v: 0 };
      for (let i = 0; i < fps; i++) stepSpring(s, 100, LENS.land, 1 / fps);
      expect(atRest(s, 100)).toBe(true);
    }
  });
  it("overshoots only with a bounce", () => {
    const peak = (spec: ReturnType<typeof spring>) => {
      const s: Spring = { x: 0, v: 0 };
      let max = 0;
      for (let i = 0; i < 120; i++) {
        stepSpring(s, 100, spec, 1 / 120);
        max = Math.max(max, s.x);
      }
      return max;
    };
    expect(peak(spring(300))).toBeLessThanOrEqual(100.01);
    expect(peak(spring(660, 0.31))).toBeGreaterThan(102);
  });
});

describe("rubberBand", () => {
  it("leaves the range alone and resists beyond it", () => {
    expect(rubberBand(50, 0, 100, 30)).toBe(50);
    const past = rubberBand(200, 0, 100, 30);
    expect(past).toBeGreaterThan(100);
    expect(past).toBeLessThan(130);
    expect(rubberBand(-1000, 0, 100, 30)).toBeGreaterThan(-30);
  });
});

describe("releaseSlot", () => {
  const cell = 80;
  const pad = 4;
  it("lands on the nearest tab when let go still", () => {
    expect(releaseSlot(pad + 1.4 * cell, 0, cell, pad, 4)).toBe(1);
    expect(releaseSlot(pad + 1.6 * cell, 0, cell, pad, 4)).toBe(2);
    expect(releaseSlot(-50, 0, cell, pad, 4)).toBe(0);
  });
  it("is flung one tab on by a quick release, never off the bar", () => {
    const fast = cell * 4;
    expect(releaseSlot(pad + 1.2 * cell, fast, cell, pad, 4)).toBe(2);
    expect(releaseSlot(pad + 1.2 * cell, -fast, cell, pad, 4)).toBe(0);
    expect(releaseSlot(pad + 3 * cell, fast, cell, pad, 4)).toBe(3);
  });
});

describe("jelly", () => {
  const cell = 80;
  it("is the plain pill at rest", () => {
    expect(jelly(100, 100, 1, cell, false)).toEqual({
      left: 100,
      width: cell,
      scaleY: 1,
    });
  });
  it("stretches back towards a lagging trail and thins, within its limit", () => {
    const j = jelly(200, 100, 1, cell, true);
    expect(j.left + j.width).toBeCloseTo(200 + cell);
    expect(j.width).toBeGreaterThan(cell);
    expect(j.width).toBeLessThanOrEqual(
      cell * (1 + LENS.maxDragStretch) + 1e-9,
    );
    expect(j.scaleY).toBeLessThan(1);
    // The same, leftwards: the left edge leads.
    const k = jelly(100, 200, -1, cell, true);
    expect(k.left).toBe(100);
    expect(k.width).toBeCloseTo(j.width);
  });
  it("squishes and bulges when the trail overshoots on landing", () => {
    const j = jelly(200, 210, 1, cell, false);
    expect(j.width).toBeLessThan(cell);
    expect(j.scaleY).toBeGreaterThan(1);
    expect(j.left + j.width).toBeCloseTo(200 + cell);
    expect(jelly(200, 400, 1, cell, false).width).toBeCloseTo(
      cell * (1 - LENS.maxCompression),
    );
  });
  it("soft-limits", () => {
    expect(softLimit(0.01, 0.12)).toBeCloseTo(0.01, 3);
    expect(softLimit(10, 0.12)).toBeLessThanOrEqual(0.12);
  });
});
