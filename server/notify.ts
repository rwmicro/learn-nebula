// One plain-text line to the owner's webhook (COMMENT_WEBHOOK_URL: an ntfy
// topic, or anything that takes a text POST): a new comment, published or held,
// or a passage a reader reported. Fire-and-forget: a broken or unreachable
// webhook must never affect what the reader was doing.

import { env } from "./env.ts";

const PREVIEW = 200;

export function preview(s: string): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW ? `${flat.slice(0, PREVIEW)}…` : flat;
}

export function notifyOwner(line: string): void {
  if (!env.commentWebhookUrl) return;
  fetch(env.commentWebhookUrl, {
    method: "POST",
    headers: { "content-type": "text/plain; charset=utf-8" },
    body: line,
    signal: AbortSignal.timeout(10_000),
  }).catch((e) => {
    console.warn("notify: webhook failed", e instanceof Error ? e.message : e);
  });
}
