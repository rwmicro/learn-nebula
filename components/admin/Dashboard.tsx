"use client";

// The "À traiter" section, built from DASHBOARD_TILES (config.tsx). Every tile
// reads its count through an invisible probe that publishes it to a tiny
// store; only urgent counts above zero get a big tile. What can wait is one
// line of links with their numbers, and the rest folds into two quiet ones
// ("rien à signaler : …", and what couldn't be read). The sidebar lights its
// attention dots from the same store without fetching anything itself.

import { useEffect, useSyncExternalStore, type MouseEvent } from "react";
import { FOCUS_RING } from "./shared";
import { DASHBOARD_TILES, type DashboardTile, type TabId, type TileContext } from "./config";

// --- tile counts, shared with the tab bar
const counts = new Map<string, number | null>();
let snapshot: Record<string, number | null> = {};
const listeners = new Set<() => void>();

function report(id: string, n: number | null) {
  if (counts.get(id) === n && id in snapshot) return;
  counts.set(id, n);
  snapshot = Object.fromEntries(counts);
  listeners.forEach((l) => l());
}

export function useTileCounts(): Record<string, number | null> {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => snapshot,
    () => snapshot,
  );
}

/** Forget every count (disconnect), so a new session doesn't flash old ones. */
export function resetTileCounts() {
  counts.clear();
  snapshot = {};
  listeners.forEach((l) => l());
}

/** Per tab, the sum of its urgent tiles above zero (absent = nothing to do). */
export function useTabAttention(): Map<TabId, number> {
  const c = useTileCounts();
  const out = new Map<TabId, number>();
  for (const t of DASHBOARD_TILES) {
    const n = t.later ? 0 : (c[t.id] ?? 0);
    if (n > 0) out.set(t.tab, (out.get(t.tab) ?? 0) + n);
  }
  return out;
}

export function Dashboard({
  ctx,
  onJump,
}: {
  ctx: TileContext;
  onJump: (tab: TabId, target: string) => void;
}) {
  const c = useTileCounts();
  const hot = DASHBOARD_TILES.filter((t) => !t.later && (c[t.id] ?? 0) > 0);
  const later = DASHBOARD_TILES.filter((t) => t.later && (c[t.id] ?? 0) > 0);
  const calm = DASHBOARD_TILES.filter((t) => c[t.id] === 0);
  const unknown = DASHBOARD_TILES.filter((t) => c[t.id] === null || c[t.id] === undefined);
  return (
    <nav aria-label="À traiter" className="admin-dashboard">
      {DASHBOARD_TILES.map((t) => (
        <TileProbe key={t.id} tile={t} ctx={ctx} />
      ))}
      {hot.length > 0 && (
        <ul className="admin-tiles">
          {hot.map((t) => (
            <li key={t.id}>
              <a
                href={`#${t.tab}`}
                onClick={(e: MouseEvent) => {
                  e.preventDefault();
                  onJump(t.tab, t.target);
                }}
                className={`admin-tile is-hot ${FOCUS_RING}`}
              >
                <span className="admin-tile-value tabular-nums">{(c[t.id] ?? 0).toLocaleString("fr-FR")}</span>
                <span className="admin-tile-label">{c[t.id] === 1 && t.labelOne ? t.labelOne : t.label}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {hot.length === 0 && Object.keys(c).length > 0 && unknown.length < DASHBOARD_TILES.length && (
        <p className="admin-allclear">Rien d&apos;urgent.</p>
      )}
      <TileLine label="Quand tu as le temps" tiles={later} counts={c} onJump={onJump} />
      <TileLine label="Rien à signaler" tiles={calm} onJump={onJump} />
      <TileLine label="Pas encore lu" tiles={unknown} onJump={onJump} muted />
    </nav>
  );
}

function TileLine({
  label,
  tiles,
  counts,
  onJump,
  muted = false,
}: {
  label: string;
  tiles: DashboardTile[];
  /** Given: each label starts with its number. */
  counts?: Record<string, number | null>;
  onJump: (tab: TabId, target: string) => void;
  muted?: boolean;
}) {
  if (!tiles.length) return null;
  return (
    <p className={`admin-tileline ${muted ? "is-muted" : ""} ${counts ? "is-later" : ""}`}>
      <span className="admin-tileline-label">{label} :</span>{" "}
      {tiles.map((t, i) => (
        <span key={t.id}>
          {i > 0 && <span className="admin-tileline-sep">, </span>}
          <a
            href={`#${t.tab}`}
            onClick={(e: MouseEvent) => {
              e.preventDefault();
              onJump(t.tab, t.target);
            }}
            className={`rounded underline-offset-2 hover:underline ${FOCUS_RING}`}
          >
            {counts ? (
              <>
                <strong className="tabular-nums">{(counts[t.id] ?? 0).toLocaleString("fr-FR")}</strong>{" "}
                {counts[t.id] === 1 && t.labelOne ? t.labelOne : t.label}
              </>
            ) : (
              t.label
            )}
          </a>
        </span>
      ))}
    </p>
  );
}

/** Reads one tile's count (its hook) and publishes it; renders nothing. */
function TileProbe({ tile, ctx }: { tile: DashboardTile; ctx: TileContext }) {
  const n = tile.useCount(ctx);
  useEffect(() => {
    report(tile.id, n);
  }, [tile.id, n]);
  return null;
}
