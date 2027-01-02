import { FETCH_MAX, SITE_KEY, fromChessCom, fromLichess, monthsOf, parseFollow, picked, toRecord, type Follow, type RemoteGame, type Site } from "../chess-sites";
import { addGame, type GameRecord } from "../chess-records";
import { loadGames, updateGames } from "./chess-games";

// The requests of "#importer", from this browser to the site's public API:
// Lichess streams games as ndjson, Chess.com has one file per month. Both
// allow any origin; the CSP names them (lib/site.ts).

/** `none`: no such player. `refused`: the site doesn't serve us. */
export type SiteError = "none" | "refused" | "rate" | "network";
export class SiteFailure extends Error {
  constructor(readonly why: SiteError) {
    super(why);
  }
}

async function get(url: string, signal?: AbortSignal, accept = "application/json"): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(url, { signal, headers: { Accept: accept }, credentials: "omit", referrerPolicy: "no-referrer" });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new SiteFailure("network");
  }
  if (r.ok) return r;
  throw new SiteFailure(r.status === 404 || r.status === 410 ? "none" : r.status === 429 ? "rate" : "refused");
}

async function lichess(name: string, since: number, signal: AbortSignal | undefined, onCount: (n: number) => void): Promise<RemoteGame[]> {
  const who = encodeURIComponent(name);
  const q = new URLSearchParams({ max: String(FETCH_MAX), perfType: "ultraBullet,bullet,blitz,rapid,classical,correspondence", tags: "false" });
  if (since) q.set("since", String(since * 1000 + 1));
  let r: Response;
  try {
    r = await get(`https://lichess.org/api/games/user/${who}?${q}`, signal, "application/x-ndjson");
  } catch (e) {
    // It says 404 to the browsers it doesn't serve, too.
    if (e instanceof SiteFailure && e.why === "none" && (await get(`https://lichess.org/api/user/${who}`, signal).then(() => true, () => false))) throw new SiteFailure("refused");
    throw e;
  }
  const out: RemoteGame[] = [];
  const line = (s: string) => {
    if (!s.trim()) return;
    try {
      const g = fromLichess(JSON.parse(s));
      if (g) out.push(g);
    } catch {
      /* a line cut short */
    }
  };
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    lines.forEach(line);
    onCount(out.length);
  }
  line(rest);
  return out;
}

async function chessCom(name: string, since: number, signal: AbortSignal | undefined, onCount: (n: number) => void): Promise<RemoteGame[]> {
  const out: RemoteGame[] = [];
  const months = monthsOf(await (await get(`https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}/games/archives`, signal)).json());
  // One after the other, as they ask; two years back at most.
  for (const url of months.slice(0, 24)) {
    const [y, m] = url.split("/").slice(-2).map(Number);
    if (Date.UTC(y, m, 1) / 1000 < since) break;
    out.push(...fromChessCom(await (await get(url, signal)).json()).filter((g) => g.t > since));
    onCount(out.length);
    if (out.length >= FETCH_MAX) break;
  }
  return out.slice(0, FETCH_MAX);
}

/** A player's latest games, latest first; only those after `since` (s). */
export const fetchGames = (site: Site, name: string, opts: { since?: number; signal?: AbortSignal; onCount?: (n: number) => void } = {}): Promise<RemoteGame[]> =>
  (site === "lichess" ? lichess : chessCom)(name, opts.since ?? 0, opts.signal, opts.onCount ?? (() => {}));

export const knownIds = (): Set<string> => {
  const s = loadGames();
  return new Set([...s.games.map((g) => g.id), ...s.gone]);
};

/** Writes them all at once: the list is one value, stored whole. */
export function addRemote(games: readonly RemoteGame[], name: string): GameRecord[] {
  const made = games.map((g) => toRecord(g, name)).filter((g): g is GameRecord => g !== null);
  if (made.length) updateGames((s) => made.reduce(addGame, s));
  return made;
}

export function loadFollow(): Follow | null {
  try {
    return parseFollow(localStorage.getItem(SITE_KEY));
  } catch {
    return null;
  }
}
export function saveFollow(f: Follow): void {
  try {
    localStorage.setItem(SITE_KEY, JSON.stringify(f));
  } catch {
    /* storage blocked: asked again next time */
  }
}

const EVERY = 600;
let looking = false;

/** On each visit of "Mes parties": the games played there since. */
export async function followGames(): Promise<GameRecord[]> {
  const f = loadFollow();
  const now = Math.round(Date.now() / 1000);
  if (!f?.auto || looking || now - f.at < EVERY) return [];
  looking = true;
  try {
    const games = await fetchGames(f.site, f.name, { since: f.last });
    const made = addRemote(picked(games, { days: null, speeds: f.speeds }, knownIds(), now), f.name);
    // The reader may have changed it while we looked.
    const cur = loadFollow();
    if (cur && cur.name === f.name && cur.site === f.site) saveFollow({ ...cur, at: now, last: Math.max(cur.last, ...games.map((g) => g.t)) });
    return made;
  } catch {
    return [];
  } finally {
    looking = false;
  }
}
