/**
 * Working on what costs the reader the most (/echecs/#plan=<area>): a short
 * list drawn once, the mistakes of that area to find again, positions to
 * play out, problems. Its progress is read from the stores those screens
 * already write, so nothing has to report back to the plan. Pure; the plan
 * itself stays in this browser.
 */
import { isArea, toRedo, type Area, type GameRecord, type Motif, type PositionRecords, type Train } from "./chess-records";

export const PLAN_KEY = "gkChessPlan";

export interface Plan {
  area: Area;
  /** When it was drawn, in milliseconds. */
  t: number;
  redo: { id: string; ply: number }[];
  /** Positions, and how often each was already won. */
  positions: { id: string; wins: number }[];
  problems: number;
}

const POSITIONS_OF: Partial<Record<Area, string[]>> = {
  rooks: ["lucena", "philidor", "tour"],
  endgames: ["opposition", "carre", "passe", "zugzwang", "percee"],
};

export function drawPlan(area: Area, games: readonly GameRecord[], played: PositionRecords, now: number): Plan {
  const pool = (POSITIONS_OF[area] ?? []).map((id) => ({ id, wins: played[id]?.wins ?? 0 }));
  return {
    area,
    t: now,
    redo: toRedo(games, { area }).slice(0, 3),
    positions: pool.sort((a, b) => a.wins - b.wins).slice(0, 2),
    problems: area === "tactics" ? 10 : area === "strategy" || area === "openings" ? 5 : 0,
  };
}

export function parsePlan(raw: string | null): Plan | null {
  try {
    const o = raw ? JSON.parse(raw) : null;
    if (!o || !isArea(o.area) || typeof o.t !== "number") return null;
    const redo = (Array.isArray(o.redo) ? o.redo : []).filter((x: { id?: unknown; ply?: unknown }) => typeof x?.id === "string" && Number.isInteger(x.ply));
    const positions = (Array.isArray(o.positions) ? o.positions : []).filter((x: { id?: unknown; wins?: unknown }) => typeof x?.id === "string" && typeof x.wins === "number");
    return { area: o.area, t: o.t, redo, positions, problems: Number.isInteger(o.problems) ? o.problems : 0 };
  } catch {
    return null;
  }
}

export interface PlanState {
  redo: [number, number];
  positions: [number, number];
  /** Tried since the plan was drawn, and how many were found. */
  problems: [number, number];
  found: number;
  done: boolean;
}
export function planState(p: Plan, games: readonly GameRecord[], played: PositionRecords, train: Pick<Train, "log">): PlanState {
  // A game deleted since takes its mistakes with it.
  const redo = p.redo.filter((x) => games.some((g) => g.id === x.id));
  const again = redo.filter((x) => games.find((g) => g.id === x.id)!.redo?.includes(x.ply)).length;
  const won = p.positions.filter((x) => (played[x.id]?.wins ?? 0) > x.wins).length;
  const since = train.log.filter((a) => a.t >= p.t);
  const tried = Math.min(p.problems, since.length);
  return {
    redo: [again, redo.length],
    positions: [won, p.positions.length],
    problems: [tried, p.problems],
    found: since.slice(-p.problems || since.length).filter((a) => a.ok).length,
    done: again === redo.length && won === p.positions.length && tried === p.problems,
  };
}

/** The problems that go with an area: the tactics the reader finds least. */
export function weakMotif(train: Pick<Train, "motifs">): Motif | null {
  const rows = Object.entries(train.motifs).filter(([, m]) => m && m.n >= 5) as [Motif, { n: number; ok: number }][];
  return rows.sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n)[0]?.[0] ?? null;
}

/** Mistakes per game in an area, over the games played since `t` (seconds)
 *  and the ones just before: whether the work shows. */
export function beforeAfter(area: Area, games: readonly GameRecord[], t: number, areaOf: (topic: string) => Area, n = 5): { before: number; after: number; played: number } {
  const read = games.filter((g) => g.sum);
  const per = (list: readonly GameRecord[]) =>
    list.length ? list.reduce((s, g) => s + g.sum!.errs.filter(([, k]) => areaOf(k) === area).length, 0) / list.length : 0;
  const after = read.filter((g) => g.t >= t).slice(-n);
  return { before: per(read.filter((g) => g.t < t).slice(0, n)), after: per(after), played: after.length };
}
