import type { MailAct, MailGame, MailInvite } from "../chess-mail";

// The browser's side of chess by correspondence (server/routes/chess.ts).

export type MailError = "signin" | "gone" | "taken" | "many" | "net";
type Answer<T> = { ok: true; v: T } | { ok: false; e: MailError };

async function call<T>(path: string, body?: object): Promise<Answer<T>> {
  try {
    const r = await fetch(`/api/chess${path}`, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      credentials: "same-origin",
      ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    if (r.ok) return { ok: true, v: (await r.json()) as T };
    if (r.status === 401) return { ok: false, e: "signin" };
    if (r.status === 404) return { ok: false, e: "gone" };
    const { error } = (await r.json().catch(() => ({}))) as { error?: string };
    return { ok: false, e: error === "taken" ? "taken" : error === "too-many" ? "many" : "net" };
  } catch {
    return { ok: false, e: "net" };
  }
}

export const mailGames = () => call<{ games: MailGame[] }>("");
export const openMail = (id: string) => call<{ game?: MailGame; invite?: MailInvite }>(`/${id}`);
export const createMail = (o: { days: number; color: "w" | "b"; name: string }) => call<{ id: string }>("", o);
export const actMail = (id: string, a: MailAct) => call<{ game: MailGame | null }>(`/${id}`, a);

/** The name last given to a friend, proposed again. Stays on this device. */
const NAME_KEY = "gkChessName";
export function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
}
export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* storage blocked: asked again next time */
  }
}
