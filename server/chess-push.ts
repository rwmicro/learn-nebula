// "It is your move": one notification to each browser of the other player,
// when a move, a draw offer, a joined invitation or the end comes in. Sent at
// once, never retried: the game's page says the same thing.

import webpush from "web-push";
import { t } from "../lib/i18n.ts";
import { sanFor } from "../lib/chess-play.ts";
import { pushConfigured } from "./env.ts";
import { database } from "./db.ts";
import { publicBase } from "./session.ts";
import { pushLocale, type ReminderPayload } from "./push.ts";
import { chessPushes, dropChessPush } from "./push-store.ts";
import type { Acted } from "./chess-store.ts";

export type ChessNews = NonNullable<Acted["tell"]>;

export function chessPayload(news: ChessNews, id: string, lang: string, base: string): ReminderPayload {
  const locale = pushLocale(lang);
  const say = (k: string, v?: Record<string, string>) => t(`chessMail.push_${k}`, v, locale);
  const san = news.san ? `\u2066${sanFor(news.san, locale)}\u2069` : "";
  return {
    web_push: 8030,
    notification: {
      title: say(news.what === "over" ? "overTitle" : news.what === "move" ? "title" : "friend"),
      body: say(news.what === "over" && news.end?.how === "resigned" ? "resigned" : news.what, { name: news.from, san }),
      navigate: `${base}/echecs/#differe=${id}`,
      lang: locale,
      tag: `chess-${id}`,
    },
  };
}

export async function tellPlayer(news: ChessNews, id: string): Promise<void> {
  if (!pushConfigured()) return;
  const db = database();
  await Promise.all(
    chessPushes(db, news.to).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(chessPayload(news, id, s.locale, publicBase())),
          { TTL: 86_400, urgency: "normal", topic: id, timeout: 15_000 },
        );
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) dropChessPush(db, s.endpoint);
        else console.warn("chess push: send failed", status ?? (e instanceof Error ? e.message : e));
      }
    }),
  );
}
