// Admin-only "what do people ask the assistant" log — surfaces gaps in the
// vault (questions asked but poorly covered) in /admin, next to comment
// moderation. Same bearer-token gate as /api/comments?status=pending.
//
//   GET /api/questions → { questions (latest 100), frequent, weak, weakIgnored, weakScore, window }
//   PATCH /api/questions { key, ignored } → ignore a weak question, or restore it
//
// `frequent` and `weak` are aggregated (server/questions-agg.ts) over the whole
// capped log, not just the 100 rows returned in `questions`.

import { Hono } from "hono";
import { audit, isAdminRequest } from "../auth.ts";
import { getSetting, recentQuestions, setSetting } from "../db.ts";
import { frequentQuestions, normalizeQuestion, weakQuestions, WEAK_SCORE } from "../questions-agg.ts";

export const questionsRoute = new Hono();

const IGNORED_KEY = "weak_questions_ignored";
// Only the newest 300 questions are kept, so older keys match nothing.
const MAX_IGNORED = 1000;

function ignoredKeys(): string[] {
  try {
    const v = JSON.parse(getSetting(IGNORED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

questionsRoute.get("/", (c) => {
  if (!isAdminRequest(c)) {
    return c.json({ error: "Non autorisé." }, 401);
  }
  try {
    const all = recentQuestions(Number.MAX_SAFE_INTEGER);
    const ignored = new Set(ignoredKeys());
    return c.json({
      questions: all.slice(0, 100),
      frequent: frequentQuestions(all),
      weak: weakQuestions(all, 50, (k) => !ignored.has(k)),
      weakIgnored: weakQuestions(all, 50, (k) => ignored.has(k)),
      weakScore: WEAK_SCORE,
      window: all.length,
    });
  } catch (e) {
    console.error("questions: read failed", e);
    return c.json({ error: "Journal indisponible." }, 503);
  }
});

questionsRoute.patch("/", async (c) => {
  if (!isAdminRequest(c)) {
    return c.json({ error: "Non autorisé." }, 401);
  }
  let payload: { key?: unknown; ignored?: unknown };
  try {
    payload = await c.req.json();
  } catch {
    return c.json({ error: "Requête invalide." }, 400);
  }
  const key = typeof payload?.key === "string" ? normalizeQuestion(payload.key) : "";
  if (!key || typeof payload.ignored !== "boolean") return c.json({ error: "Requête invalide." }, 400);
  try {
    const rest = ignoredKeys().filter((k) => k !== key);
    setSetting(IGNORED_KEY, JSON.stringify(payload.ignored ? [...rest, key].slice(-MAX_IGNORED) : rest));
    audit(c, payload.ignored ? "question.ignore" : "question.restore", `« ${key.slice(0, 200)} »`);
    return c.json({ ok: true });
  } catch (e) {
    console.error("questions: ignore failed", e);
    return c.json({ error: "Journal indisponible." }, 503);
  }
});
