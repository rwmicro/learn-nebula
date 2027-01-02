// Chess by correspondence: the SQLite side (schema executed by db.ts). The
// server is the referee here: it checks every move (lib/chess-mail.ts) and
// keeps the time, which is settled when somebody looks. Every function takes
// the database, so the tests run on one in memory. Deleting an account takes
// its games with it.

import { randomBytes } from "node:crypto";
import type Database from "better-sqlite3";
import type { Over } from "../lib/chess-friend.ts";
import {
  DAY_MS,
  TALK_MAX,
  mailFlag,
  mailLeft,
  mailTurn,
  playMail,
  type MailAct,
  type MailGame,
  type MailInvite,
} from "../lib/chess-mail.ts";

type DB = Database.Database;
type Color = "w" | "b";

/** Games and invitations one account may have open at once. */
export const MAX_OPEN = 30;
const INVITE_DAYS = 30;
/** A finished game stays this long for both to open it (each browser keeps
 *  its own copy in "Mes parties"). */
const OVER_DAYS = 60;

export const CHESS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS chess_mail (
    id TEXT PRIMARY KEY,
    host INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    guest INTEGER REFERENCES users(id) ON DELETE CASCADE,
    host_name TEXT NOT NULL,
    guest_name TEXT,
    host_color TEXT NOT NULL,
    days INTEGER NOT NULL,
    sans TEXT NOT NULL DEFAULT '',
    -- When the current turn began (the invitation, the join, each move, the end).
    at INTEGER NOT NULL,
    offer TEXT,
    over_how TEXT,
    over_white REAL,
    talk TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_chess_mail_host ON chess_mail(host);
  CREATE INDEX IF NOT EXISTS idx_chess_mail_guest ON chess_mail(guest);
`;

interface Row {
  id: string;
  host: number;
  guest: number | null;
  host_name: string;
  guest_name: string | null;
  host_color: Color;
  days: number;
  sans: string;
  at: number;
  offer: Color | null;
  over_how: Over["how"] | null;
  over_white: number | null;
  talk: string;
}

const swap = (c: Color): Color => (c === "w" ? "b" : "w");
const sansOf = (r: Row): string[] => (r.sans ? r.sans.split(" ") : []);

function newId(): string {
  const abc = "abcdefghijklmnopqrstuvwxyz234567";
  return Array.from(randomBytes(24), (b) => abc[b & 31]).join("");
}

function close(db: DB, id: string, over: Over, at: number): void {
  db.prepare("UPDATE chess_mail SET over_how = ?, over_white = ?, offer = NULL, at = ? WHERE id = ?").run(over.how, over.white, at, id);
}

/** The row, its time settled: a move that never came loses the game. */
function read(db: DB, id: string, now: number): Row | null {
  const get = () => (db.prepare("SELECT * FROM chess_mail WHERE id = ?").get(id) as Row | undefined) ?? null;
  const r = get();
  if (!r || r.guest === null || r.over_how || mailLeft(r.days, r.at, now) > 0) return r;
  close(db, id, mailFlag(sansOf(r)), r.at + r.days * DAY_MS);
  return get();
}

const colorOf = (r: Row, uid: number): Color | null => (uid === r.host ? r.host_color : uid === r.guest ? swap(r.host_color) : null);

function view(r: Row, uid: number, now: number): MailGame {
  const host = uid === r.host;
  const talk = JSON.parse(r.talk) as { h: 0 | 1; x: string; t: number }[];
  return {
    id: r.id,
    state: r.over_how ? "over" : r.guest === null ? "invite" : "on",
    me: colorOf(r, uid)!,
    them: host ? r.guest_name : r.host_name,
    days: r.days,
    sans: sansOf(r),
    left: r.over_how || r.guest === null ? 0 : mailLeft(r.days, r.at, now),
    at: r.at,
    offer: r.offer,
    over: r.over_how ? { how: r.over_how, white: r.over_white as Over["white"] } : null,
    talk: talk.map((m) => ({ mine: !!m.h === host, x: m.x, at: m.t })),
  };
}

export function pruneChess(db: DB, now = Date.now()): void {
  db.prepare("DELETE FROM chess_mail WHERE (guest IS NULL AND at < ?) OR (over_how IS NOT NULL AND at < ?)").run(
    now - INVITE_DAYS * DAY_MS,
    now - OVER_DAYS * DAY_MS,
  );
}

const openCount = (db: DB, uid: number): number =>
  (db.prepare("SELECT count(*) AS n FROM chess_mail WHERE (host = ? OR guest = ?) AND over_how IS NULL").get(uid, uid) as { n: number }).n;

/** The address of a new game, null when the account has too many. */
export function createChess(db: DB, uid: number, o: { name: string; color: Color; days: number }, now = Date.now()): string | null {
  pruneChess(db, now);
  if (openCount(db, uid) >= MAX_OPEN) return null;
  const id = newId();
  db.prepare("INSERT INTO chess_mail (id, host, host_name, host_color, days, at) VALUES (?, ?, ?, ?, ?, ?)").run(id, uid, o.name, o.color, o.days, now);
  return id;
}

export function listChess(db: DB, uid: number, now = Date.now()): MailGame[] {
  const ids = db.prepare("SELECT id FROM chess_mail WHERE host = ? OR guest = ?").all(uid, uid) as { id: string }[];
  return ids.map(({ id }) => view(read(db, id, now)!, uid, now));
}

/** The game for its players, the invitation for anyone else with the link. */
export function openChess(db: DB, id: string, uid: number | null, now = Date.now()): { game: MailGame } | { invite: MailInvite } | null {
  const r = read(db, id, now);
  if (!r) return null;
  if (uid !== null && colorOf(r, uid)) return { game: view(r, uid, now) };
  return { invite: { id, state: r.guest === null ? "open" : "taken", from: r.guest === null ? r.host_name : "", color: swap(r.host_color), days: r.days } };
}

export type ActError = "not-found" | "taken" | "not-now" | "illegal" | "too-many";
export interface Acted {
  /** Null once an invitation is taken back. */
  game: MailGame | null;
  /** Who to tell, and what about. */
  tell?: { to: number; what: "joined" | "move" | "over" | "offer"; from: string; san?: string; end?: Over };
}

export function actChess(db: DB, id: string, uid: number, a: MailAct, now = Date.now()): Acted | ActError {
  const r = read(db, id, now);
  if (!r) return "not-found";
  const done = (tell?: Acted["tell"]): Acted => ({ game: view(read(db, id, now)!, uid, now), tell });
  const me = colorOf(r, uid);

  if (a.act === "enter") {
    if (me) return done();
    if (r.guest !== null) return "taken";
    if (openCount(db, uid) >= MAX_OPEN) return "too-many";
    db.prepare("UPDATE chess_mail SET guest = ?, guest_name = ?, at = ? WHERE id = ? AND guest IS NULL").run(uid, a.name, now, id);
    return done({ to: r.host, what: "joined", from: a.name });
  }
  if (!me) return "not-found";
  if (a.act === "cancel") {
    if (r.guest !== null) return "not-now";
    db.prepare("DELETE FROM chess_mail WHERE id = ?").run(id);
    return { game: null };
  }
  if (r.guest === null) return "not-now";
  const host = uid === r.host;
  const other = { to: host ? r.guest : r.host, from: host ? r.host_name : r.guest_name! };
  if (a.act === "tell") {
    const talk = [...(JSON.parse(r.talk) as object[]), { h: host ? 1 : 0, x: a.x, t: now }].slice(-TALK_MAX);
    db.prepare("UPDATE chess_mail SET talk = ? WHERE id = ?").run(JSON.stringify(talk), id);
    return done();
  }
  if (r.over_how) return "not-now";
  const end = (over: Over) => {
    close(db, id, over, now);
    return done({ ...other, what: "over", end: over });
  };
  switch (a.act) {
    case "play": {
      const sans = sansOf(r);
      // `n`: the move was chosen on the position the server has.
      if (mailTurn(sans) !== me || a.n !== sans.length) return "not-now";
      const next = playMail(sans, a.san);
      if (!next) return "illegal";
      // Playing on answers a draw offer, and keeps one's own on the table.
      db.prepare("UPDATE chess_mail SET sans = ?, at = ?, offer = ? WHERE id = ?").run(next.sans.join(" "), now, r.offer === me ? me : null, id);
      const san = next.sans.at(-1)!;
      if (!next.over) return done({ ...other, what: "move", san });
      close(db, id, next.over, now);
      return done({ ...other, what: "over", san, end: next.over });
    }
    case "offer":
      if (r.offer === swap(me)) return end({ white: 0.5, how: "agreed" });
      if (r.offer === me) return done();
      db.prepare("UPDATE chess_mail SET offer = ? WHERE id = ?").run(me, id);
      return done({ ...other, what: "offer" });
    case "decline":
      if (r.offer === swap(me)) db.prepare("UPDATE chess_mail SET offer = NULL WHERE id = ?").run(id);
      return done();
    case "accept":
      return r.offer === swap(me) ? end({ white: 0.5, how: "agreed" }) : "not-now";
    case "concede":
      return end({ white: me === "w" ? 0 : 1, how: "resigned" });
  }
}
