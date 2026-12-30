import { useSyncExternalStore } from "react";
import { Chess } from "chess.js";
import { analysed, positionsOf, type PlyEval } from "@/lib/chess-review";
import { editGame, type GameRecord } from "@/lib/chess-records";
import { loadGames, updateGames } from "@/lib/client/chess-games";
import { Engine } from "./chess-engine";

// The analysis of finished games, one at a time, in an engine of its own:
// it starts when a game ends and goes on while the reader moves between the
// screens of /echecs/. The result is written in the game's record.

const DEPTH = 11;

interface State {
  /** The game being read, and how far (0–100). */
  id: string | null;
  pct: number;
  failed: string | null;
}
let state: State = { id: null, pct: 0, failed: null };
const IDLE = state;
const listeners = new Set<() => void>();
const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  listeners.forEach((f) => f());
};

let engine: Promise<Engine> | null = null;
/** The engine of the review screens; they ask for one position at a time. */
export function reviewEngine(): Promise<Engine> {
  engine ??= (async () => {
    const e = new Engine();
    await e.init();
    return e;
  })().catch((err) => {
    engine = null;
    throw err;
  });
  return engine;
}

const queue: string[] = [];
let running = false;

async function read(g: GameRecord): Promise<void> {
  const e = await reviewEngine();
  const { fens } = positionsOf(g);
  const evals: PlyEval[] = [];
  for (let i = 0; i < fens.length; i++) {
    const c = new Chess(fens[i]);
    evals.push(c.isGameOver() ? { best: null, score: c.isCheckmate() ? -10000 : 0 } : await e.go(fens[i], { depth: DEPTH, movetime: 1500 }));
    set({ pct: Math.round((100 * (i + 1)) / fens.length) });
  }
  const done = analysed(g, evals);
  updateGames((s) => editGame(s, g.id, (x) => ({ ...x, curve: done.curve, best: done.best, sum: done.sum })));
}

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.length) {
    const id = queue.shift()!;
    const g = loadGames().games.find((x) => x.id === id);
    if (!g || g.sum) continue;
    set({ id, pct: 0, failed: null });
    try {
      await read(g);
      set({ id: null });
    } catch {
      set({ id: null, failed: id });
    }
  }
  running = false;
}

/** Queue a game; `first` puts it ahead of the others. */
export function analyse(id: string, first = false): void {
  if (state.id === id) return;
  const at = queue.indexOf(id);
  if (at >= 0) {
    if (!first) return;
    queue.splice(at, 1);
  }
  if (first) queue.unshift(id);
  else queue.push(id);
  void drain();
}

/** Progress of one game's analysis: null when it isn't the one being read. */
export function useAnalysis(id: string): { pct: number | null; failed: boolean } {
  const s = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => state,
    () => IDLE,
  );
  return { pct: s.id === id ? s.pct : null, failed: s.failed === id };
}
