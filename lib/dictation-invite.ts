// The way into /dictee/ from a language note: under it, a card that opens the
// page on that note's sounds (/dictee/#note=<slug>).

import { SESSION_SIZE } from "./dictation";
import { BIRD } from "./dictation-art";
import { escapeHtml } from "./escape";
import { i18nAttrs, t } from "./i18n";

/** "" for a note with fewer than five sounds: not worth a card. */
export function dictationInviteHtml(slug: string, n: number): string {
  if (n < 5) return "";
  const key = n > SESSION_SIZE ? "dictee.inviteMany" : "dictee.inviteFew";
  const vars: Record<string, number> = n > SESSION_SIZE ? { n, size: SESSION_SIZE } : { n };
  const el = (tag: string, k: string, v?: Record<string, number>) =>
    `<${tag}${i18nAttrs(k, v)}>${escapeHtml(t(k, v))}</${tag}>`;
  return (
    `<aside class="dictee-invite dc-sing" data-pagefind-ignore>${BIRD}` +
    `<div class="dictee-invite-txt">${el("small", "dictee.title")}${el("b", "dictee.write")}${el("span", key, vars)}</div>` +
    `<a class="dictee-invite-go" href="/dictee/#note=${slug}"${i18nAttrs("dictee.start")}>${escapeHtml(t("dictee.start"))}</a>` +
    `</aside>`
  );
}
