// Daily review reminders (Web Push), opt-in from /compte.
//
//   GET    /api/push/config                   → { enabled, publicKey? }
//   GET    /api/push/subscribe?endpoint=…      → { hour } | 404 (signed in)
//   POST   /api/push/subscribe { subscription, hour, tz, locale } → { ok }
//   DELETE /api/push/subscribe { endpoint }    → { ok, kept }
//   GET, POST, DELETE /api/push/chess          the same for "it is your move"
//                                              (chess by correspondence), no hour
//
// `kept`: the browser still has the other kind of notification on, so it
// must not give its subscription up.
//
// Signed-in readers only (the reminder counts their synced cards), same-site
// Origin on writes like every account route. VAPID unset → 503 / enabled:false.

import { Hono, type Context } from "hono";
import { env, pushConfigured } from "../env.ts";
import { database } from "../db.ts";
import { Quota } from "../ratelimit.ts";
import { validTimezone } from "../accounts.ts";
import { currentUser, noStore, sameOrigin } from "../session.ts";
import { parseSubscription, pushLocale, validHour } from "../push.ts";
import { addChessPush, deleteSubscription, dropChessPush, hasChessPush, subscriptionFor, upsertSubscription } from "../push-store.ts";

export const pushRoute = new Hono();
pushRoute.use("*", sameOrigin, noStore);
pushRoute.onError((e, c) => {
  console.error("push: request failed", e);
  return c.json({ error: "unavailable" }, 503);
});

const quota = new Quota(30, 60 * 60_000);
const disabled = (c: Context) => c.json({ error: "disabled" }, 503);
const unauthenticated = (c: Context) => c.json({ error: "unauthenticated" }, 401);

pushRoute.get("/config", (c) =>
  c.json(pushConfigured() ? { enabled: true, publicKey: env.vapidPublicKey } : { enabled: false }),
);

pushRoute.get("/subscribe", (c) => {
  if (!pushConfigured()) return disabled(c);
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  const endpoint = c.req.query("endpoint") ?? "";
  const s = endpoint ? subscriptionFor(database(), endpoint, uid) : null;
  return s ? c.json(s) : c.json({ error: "not-found" }, 404);
});

pushRoute.post("/subscribe", async (c) => {
  if (!pushConfigured()) return disabled(c);
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  if (quota.exceeded(`u:${uid}`)) return c.json({ error: "rate-limited" }, 429);
  let body: { subscription?: unknown; hour?: unknown; tz?: unknown; locale?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid" }, 400);
  }
  const sub = parseSubscription(body?.subscription);
  const hour = validHour(body?.hour);
  const tz = validTimezone(body?.tz);
  if (!sub || hour == null || !tz) return c.json({ error: "invalid" }, 400);
  const ok = upsertSubscription(database(), { ...sub, userId: uid, hour, tz, locale: pushLocale(body.locale) });
  return ok ? c.json({ ok: true }) : c.json({ error: "too-many" }, 409);
});

async function endpointIn(c: Context): Promise<string | null> {
  try {
    const { endpoint } = (await c.req.json()) as { endpoint?: unknown };
    return typeof endpoint === "string" && endpoint && endpoint.length <= 1024 ? endpoint : null;
  } catch {
    return null;
  }
}

pushRoute.delete("/subscribe", async (c) => {
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  const endpoint = await endpointIn(c);
  if (!endpoint) return c.json({ error: "invalid" }, 400);
  deleteSubscription(database(), endpoint, uid);
  return c.json({ ok: true, kept: hasChessPush(database(), endpoint, uid) });
});

pushRoute.get("/chess", (c) => {
  if (!pushConfigured()) return disabled(c);
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  const endpoint = c.req.query("endpoint") ?? "";
  return c.json({ on: !!endpoint && hasChessPush(database(), endpoint, uid) });
});

pushRoute.post("/chess", async (c) => {
  if (!pushConfigured()) return disabled(c);
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  if (quota.exceeded(`u:${uid}`)) return c.json({ error: "rate-limited" }, 429);
  let body: { subscription?: unknown; locale?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid" }, 400);
  }
  const sub = parseSubscription(body?.subscription);
  if (!sub) return c.json({ error: "invalid" }, 400);
  const ok = addChessPush(database(), { ...sub, userId: uid, locale: pushLocale(body.locale) });
  return ok ? c.json({ ok: true }) : c.json({ error: "too-many" }, 409);
});

pushRoute.delete("/chess", async (c) => {
  const uid = currentUser(c);
  if (!uid) return unauthenticated(c);
  const endpoint = await endpointIn(c);
  if (!endpoint) return c.json({ error: "invalid" }, 400);
  dropChessPush(database(), endpoint, uid);
  return c.json({ ok: true, kept: !!subscriptionFor(database(), endpoint, uid) });
});
