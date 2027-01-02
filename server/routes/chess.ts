// Chess by correspondence (/echecs/#differe, components/play/ChessMail.tsx).
//
//   GET  /api/chess                          → { games }   (signed in)
//   POST /api/chess { days, color, name }    → { id }
//   GET  /api/chess/:id                      → { game } for its two players,
//        { invite } for anyone else who has the link (signed in or not)
//   POST /api/chess/:id { act, … }           → { game }    (lib/chess-mail.ts
//        MailAct: enter, play, tell, offer, decline, accept, concede, cancel)
//
// The acts avoid the names of Unix commands ("join"), which the proxy's WAF
// refuses. Same-site Origin on writes, like every account route.

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { MAIL_DAYS, MAIL_ID, mailName, parseAct } from "../../lib/chess-mail.ts";
import { database } from "../db.ts";
import { Quota } from "../ratelimit.ts";
import { currentUser, noStore, sameOrigin } from "../session.ts";
import { actChess, createChess, listChess, openChess, type ActError } from "../chess-store.ts";
import { tellPlayer } from "../chess-push.ts";

export const chessRoute = new Hono();
chessRoute.use("*", sameOrigin, noStore);
chessRoute.use("*", bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "too-large" }, 413) }));
chessRoute.onError((e, c) => {
  console.error("chess: request failed", e);
  return c.json({ error: "unavailable" }, 503);
});

const acts = new Quota(300, 60 * 60_000);
const creations = new Quota(30, 24 * 60 * 60_000);
const unauthenticated = (c: Context) => c.json({ error: "unauthenticated" }, 401);
const body = async (c: Context): Promise<Record<string, unknown> | null> => {
  try {
    const v = await c.req.json();
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

chessRoute.get("/", (c) => {
  const uid = currentUser(c);
  return uid ? c.json({ games: listChess(database(), uid) }) : unauthenticated(c);
});

chessRoute.post("/", async (c) => {
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  const b = await body(c);
  const name = mailName(b?.name);
  const days = MAIL_DAYS.find((d) => d === b?.days);
  const color = b?.color === "w" || b?.color === "b" ? b.color : null;
  if (!name || !days || !color) return c.json({ error: "invalid" }, 400);
  if (creations.exceeded(`u:${uid}`)) return c.json({ error: "rate-limited" }, 429);
  const id = createChess(database(), uid, { name, days, color });
  return id ? c.json({ id }) : c.json({ error: "too-many" }, 409);
});

chessRoute.get("/:id", (c) => {
  const id = c.req.param("id");
  const found = MAIL_ID.test(id) ? openChess(database(), id, currentUser(c)) : null;
  return found ? c.json(found) : c.json({ error: "not-found" }, 404);
});

const STATUS: Record<ActError, 404 | 409 | 422> = { "not-found": 404, taken: 409, "not-now": 409, illegal: 422, "too-many": 409 };

chessRoute.post("/:id", async (c) => {
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  const id = c.req.param("id");
  const act = parseAct(await body(c));
  if (!MAIL_ID.test(id) || !act) return c.json({ error: "invalid" }, 400);
  if (acts.exceeded(`u:${uid}`)) return c.json({ error: "rate-limited" }, 429);
  const r = actChess(database(), id, uid, act);
  if (typeof r === "string") return c.json({ error: r }, STATUS[r]);
  // Not awaited: the player shouldn't wait for the friend's push service.
  if (r.tell) void tellPlayer(r.tell, id);
  return c.json({ game: r.game });
});
