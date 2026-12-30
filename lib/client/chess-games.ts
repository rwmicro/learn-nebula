import { useSyncExternalStore } from "react";
import {
  GAMES_KEY,
  LINES_KEY,
  addGame,
  parseGames,
  parseLines,
  type GameRecord,
  type Games,
  type Lines,
} from "../chess-records";

// The reader's games and opening lines as live stores: several screens of
// /echecs/ (and the analysis running behind them) read and write them. Each
// write starts from what is stored now, another tab may have written since.

function store<T>(key: string, parse: (raw: string | null) => T) {
  const empty = parse(null);
  const listeners = new Set<() => void>();
  let raw: string | null | undefined;
  let value = empty;
  const load = (): T => {
    let now: string | null = null;
    try {
      now = localStorage.getItem(key);
    } catch {
      return value;
    }
    if (now !== raw) {
      raw = now;
      value = parse(now);
    }
    return value;
  };
  const tell = () => listeners.forEach((f) => f());
  return {
    load,
    update(f: (v: T) => T): T {
      const next = f(load());
      const json = JSON.stringify(next);
      try {
        localStorage.setItem(key, json);
        raw = json;
      } catch {
        /* storage full or blocked: kept for this visit */
      }
      value = next;
      tell();
      return next;
    },
    use: (): T =>
      useSyncExternalStore(
        (f) => {
          listeners.add(f);
          window.addEventListener("gk:progress-imported", f);
          window.addEventListener("storage", f);
          return () => {
            listeners.delete(f);
            window.removeEventListener("gk:progress-imported", f);
            window.removeEventListener("storage", f);
          };
        },
        load,
        () => empty,
      ),
  };
}

const games = store<Games>(GAMES_KEY, parseGames);
export const loadGames = games.load;
export const updateGames = games.update;
export const useGames = games.use;

const lines = store<Lines>(LINES_KEY, parseLines);
export const loadLines = lines.load;
export const updateLines = lines.update;
export const useLines = lines.use;

/** Sorts by time: the oldest ids are the ones dropped first. */
export const newGameId = (t = Date.now()) => t.toString(36) + Math.random().toString(36).slice(2, 7).padEnd(5, "0");

export function saveGame(g: GameRecord): void {
  updateGames((s) => addGame(s, g));
}
