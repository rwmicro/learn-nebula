// The way into /ecrire/ from a Mandarin, Teochew or Hakka note: under it, a
// card that opens the page on that note's characters (/ecrire/#note=<slug>).
// Same look as the card of /parler/ (lib/partner-invite.ts).

import { escapeHtml } from "./escape";
import { i18nAttrs, t } from "./i18n";

const BRUSH =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4 10.5 13.5M20 4l-8 11-2.5-2z"/><path d="M9.5 13c-2.6 0-3.6 1.6-3.8 3.4C5.5 18 4.7 19 3.5 19.5c3 1 8.5.3 8.5-4.5"/></svg>';

/** "" for a note with fewer than four characters to write: not worth a card. */
export function hanziInviteHtml(slug: string, n: number): string {
  if (n < 4) return "";
  return (
    `<aside class="partner-invite hanzi-invite" data-pagefind-ignore>` +
    `<span class="partner-invite-ic">${BRUSH}</span>` +
    `<span class="partner-invite-txt">` +
    `<b${i18nAttrs("ecrire.inviteTitle")}>${escapeHtml(t("ecrire.inviteTitle"))}</b>` +
    `<small${i18nAttrs("ecrire.inviteText", { n })}>${escapeHtml(t("ecrire.inviteText", { n }))}</small>` +
    `</span>` +
    `<span class="partner-invite-actions">` +
    `<a class="partner-invite-go" href="/ecrire/#note=${slug}"${i18nAttrs("ecrire.inviteGo")}>${escapeHtml(t("ecrire.inviteGo"))}</a>` +
    `</span>` +
    `</aside>`
  );
}
