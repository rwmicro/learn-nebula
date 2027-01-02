/**
 * Chess by correspondence (/echecs/#differe): each plays when they can, with
 * a number of days per move. Unlike the live game (lib/chess-friend.ts) the
 * server keeps it, so both players need an account. The pure part, shared by
 * the server (server/chess-store.ts), which checks every move, and the page
 * (components/play/ChessMail.tsx).
 */
import type { Color } from "chess.js";
import { SAY_MAX, boardOf, ending, flagged, type Over } from "./chess-friend";

export const MAIL_DAYS = [1, 3, 7] as const;
export const DAY_MS = 86_400_000;
export const NAME_MAX = 30;
/** Most moves of one game, both sides counted, and messages kept. */
export const PLIES_MAX = 600;
export const TALK_MAX = 60;
/** The address of a game, and its invitation: 120 random bits. */
export const MAIL_ID = /^[a-z2-7]{24}$/;

/** A game as one of its two players sees it. */
export interface MailGame {
  id: string;
  state: "invite" | "on" | "over";
  me: Color;
  /** The other player's name; null while nobody took the seat. */
  them: string | null;
  days: number;
  sans: string[];
  /** Milliseconds the side to move still has; 0 once it is over. */
  left: number;
  /** When the last move, or the game, began, in milliseconds. */
  at: number;
  /** Who offers a draw. */
  offer: Color | null;
  over: Over | null;
  talk: { mine: boolean; x: string; at: number }[];
}
/** What the holder of a link sees before taking the seat. */
export interface MailInvite {
  id: string;
  state: "open" | "taken";
  from: string;
  /** The colour the guest will have. */
  color: Color;
  days: number;
}
export type MailAct =
  | { act: "enter"; name: string }
  | { act: "play"; n: number; san: string }
  | { act: "tell"; x: string }
  | { act: "offer" }
  | { act: "decline" }
  | { act: "accept" }
  | { act: "concede" }
  | { act: "cancel" };

/** A name or a message on one line, without control characters. */
const line = (v: unknown, max: number): string =>
  typeof v === "string"
    ? [...v.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()].slice(0, max).join("").trim()
    : "";
export const mailName = (v: unknown): string => line(v, NAME_MAX);

export function parseAct(v: unknown): MailAct | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== "object") return null;
  switch (o.act) {
    case "enter": {
      const name = mailName(o.name);
      return name ? { act: "enter", name } : null;
    }
    case "play":
      return typeof o.san === "string" && /^[A-Za-z0-9+#=-]{2,10}$/.test(o.san) && Number.isInteger(o.n) ? { act: "play", n: o.n as number, san: o.san } : null;
    case "tell": {
      const x = line(o.x, SAY_MAX);
      return x ? { act: "tell", x } : null;
    }
    case "offer":
    case "decline":
    case "accept":
    case "concede":
    case "cancel":
      return { act: o.act };
    default:
      return null;
  }
}

export const mailTurn = (sans: readonly string[]): Color => (sans.length % 2 ? "b" : "w");

/** One more move: the moves and the end, null when it can't be played. */
export function playMail(sans: readonly string[], san: string): { sans: string[]; over: Over | null } | null {
  if (sans.length >= PLIES_MAX) return null;
  try {
    const c = boardOf(sans);
    const next = [...sans, c.move(san).san];
    return { sans: next, over: ending(c) ?? (next.length >= PLIES_MAX ? { white: 0.5, how: "draw" } : null) };
  } catch {
    return null;
  }
}

/** What the side to move has left; its end when nothing is. */
export const mailLeft = (days: number, at: number, now: number): number => Math.max(0, at + days * DAY_MS - now);
export const mailFlag = (sans: string[]): Over => flagged({ sans }, mailTurn(sans));

/** "3 j", "14 h", "20 min": hours and minutes rounded down, days to the
 *  nearest (a move of three days must not read "2 j" a second later). */
export function mailTime(ms: number): { n: number; unit: "d" | "h" | "min" } {
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return { n: Math.round(ms / DAY_MS), unit: "d" };
  return h >= 1 ? { n: h, unit: "h" } : { n: Math.max(1, Math.floor(ms / 60_000)), unit: "min" };
}

/** Mine to play first, the most urgent on top; then the ones I wait for. */
export function sortMail(games: readonly MailGame[]): { mine: MailGame[]; theirs: MailGame[]; invites: MailGame[]; over: MailGame[] } {
  const on = games.filter((g) => g.state === "on").sort((a, b) => a.left - b.left);
  return {
    mine: on.filter((g) => mailTurn(g.sans) === g.me),
    theirs: on.filter((g) => mailTurn(g.sans) !== g.me),
    invites: games.filter((g) => g.state === "invite").sort((a, b) => b.at - a.at),
    over: games.filter((g) => g.state === "over").sort((a, b) => b.at - a.at),
  };
}
