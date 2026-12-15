// The motion of the phone tab bar's lens (components/layout/MobileTabBar.tsx):
// the glass pill under the current tab, which lifts into a clear lens while a
// finger holds the bar and follows it from tab to tab, as on iOS 26.
//
// Measured against UIKit by liquid_glass_widgets (sdegenaar, MIT; its
// IndicatorJellyPhysics and TabDragGestureMixin log a native UITabBar's lens
// every frame), and redone here for the DOM:
// - The lens lifts as soon as the bar is pressed (a snappy 300 ms spring),
//   not only once the finger moves, and stays lifted while it travels.
// - Its position is a spring: a critically damped 150 ms one that tracks the
//   finger, a snappy 350 ms one that lands it on a tab.
// - Two edges, "gel": the leading edge is that position, the trailing edge
//   follows on a spring of its own (185 ms while dragging, 660 ms with a 0.31
//   bounce once let go). While the trailing edge lags, the lens stretches
//   (soft-limited to 12% of a tab while dragging, 19% in flight) and thins;
//   when it overshoots on landing, the lens squishes (at most 40%) and bulges.
// - Past either end of the bar the finger meets a rubber band.
// - Let go with speed (half the bar per second) and the lens is flung one tab
//   further that way.
// Pure functions and plain objects, so the component's frame loop does the
// drawing and the tests run without a browser.

/** A spring's state: position and velocity. */
export type Spring = { x: number; v: number };
/** Stiffness and damping, for a mass of 1. */
export type SpringSpec = { k: number; c: number };

/** A spring from its duration and bounce, as SwiftUI and UIKit describe one. */
export function spring(durationMs: number, bounce = 0): SpringSpec {
  const d = durationMs / 1000;
  const k = ((2 * Math.PI) / d) ** 2;
  const c = (4 * Math.PI * (1 - bounce)) / d;
  return { k, c };
}

export const LENS = {
  /** The lens lifts and lands. */
  lift: spring(300, 0.15),
  /** The position while a finger drags it. */
  track: spring(150),
  /** The position landing on a tab (after a tap, a release, a new page). */
  land: spring(350, 0.15),
  /** The trailing edge while dragging, and once let go. */
  trailDrag: spring(185),
  trailLand: spring(660, 0.31),
  /** Stretch, as a fraction of a tab: largest while dragging, in flight. */
  maxDragStretch: 0.12,
  maxTravelStretch: 0.19,
  /** Thinning per unit of stretch, while dragging and in flight. */
  dragThinning: 1.65,
  travelThinning: 0.55,
  /** The landing squish: largest, and its bulge per unit. */
  maxCompression: 0.4,
  compressionBulge: 1.15,
  /** How big the lifted lens grows, across and up. */
  liftX: 0.18,
  liftY: 0.28,
  /** How far past an end the rubber band lets the lens go, × a tab. */
  overdrag: 0.3,
  /** A release faster than this (× the bar's width per second) flings one tab on. */
  fling: 0.5,
} as const;

/** Moves `s` towards `target` by `dt` seconds (small fixed steps, stable at any frame rate). */
export function stepSpring(
  s: Spring,
  target: number,
  spec: SpringSpec,
  dt: number,
): void {
  const h = 1 / 240;
  let left = Math.min(dt, 0.1);
  while (left > 1e-6) {
    const t = Math.min(h, left);
    const a = -spec.k * (s.x - target) - spec.c * s.v;
    s.v += a * t;
    s.x += s.v * t;
    left -= t;
  }
}

/** Whether `s` has come to rest at `target` (within `eps`, and slow). */
export function atRest(s: Spring, target: number, eps = 0.5): boolean {
  return Math.abs(s.x - target) < eps && Math.abs(s.v) < eps * 10;
}

/** `x` eased towards `max` as it grows: linear near 0, never past `max`. */
export function softLimit(x: number, max: number): number {
  return max <= 0 ? 0 : max * Math.tanh(x / max);
}

/** `x` kept within [min, max], with a rubber band of `reach` beyond either end (UIKit's 0.55 curve). */
export function rubberBand(
  x: number,
  min: number,
  max: number,
  reach: number,
): number {
  const band = (over: number) => reach * (1 - 1 / ((over * 0.55) / reach + 1));
  if (x < min) return min - band(min - x);
  if (x > max) return max + band(x - max);
  return x;
}

/** The slot (0 = left) a lens whose left edge is at `x` lands on, flung on by `velocity` (px/s). */
export function releaseSlot(
  x: number,
  velocity: number,
  cell: number,
  pad: number,
  count: number,
): number {
  const near = Math.max(
    0,
    Math.min(count - 1, Math.round((x - pad) / (cell || 1))),
  );
  const speed = velocity / ((cell || 1) * count);
  if (speed > LENS.fling && near < count - 1) return near + 1;
  if (speed < -LENS.fling && near > 0) return near - 1;
  return near;
}

/**
 * The lens's shape from its two edges' springs: `lead` (its left edge, where
 * it is heading) and `trail` (its own left edge, lagging or overshooting).
 * `dir` is the way it last moved (1 right, -1 left). Returns its left edge,
 * width and vertical scale, before the lift.
 */
export function jelly(
  lead: number,
  trail: number,
  dir: number,
  cell: number,
  dragging: boolean,
): { left: number; width: number; scaleY: number } {
  if (!cell) return { left: lead, width: cell, scaleY: 1 };
  const d = lead - trail;
  const gap = Math.abs(d) / cell;
  if (gap < 1e-4) return { left: lead, width: cell, scaleY: 1 };
  // The leading edge, which stays put whatever the trailing one does.
  const edge = dir > 0 ? lead + cell : lead;
  let width: number;
  let scaleY: number;
  if (Math.sign(d) === dir) {
    // The trailing edge lags: stretched towards it, thinner.
    const s = softLimit(
      gap,
      dragging ? LENS.maxDragStretch : LENS.maxTravelStretch,
    );
    width = cell * (1 + s);
    scaleY = 1 - (dragging ? LENS.dragThinning : LENS.travelThinning) * s;
  } else {
    // It overshot (landing): squished from behind, bulging.
    const c = Math.min(gap, LENS.maxCompression);
    width = cell * (1 - c);
    scaleY = 1 + LENS.compressionBulge * c;
  }
  return {
    left: dir > 0 ? edge - width : edge,
    width,
    scaleY: Math.max(0.6, scaleY),
  };
}
