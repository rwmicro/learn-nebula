// The way into /terminal/ from an LFCS note: under it, a card per mission that
// practises it (/terminal/#mission=<id>). Same look as the card of /parler/
// (lib/partner-invite.ts). The index note of the series opens the list.

import { escapeHtml } from "./escape";
import { i18nAttrs, t } from "./i18n";
import { MISSIONS } from "./shell-missions";

const PROMPT =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7 5 5-5 5M12.5 17H19"/></svg>';

const card = (href: string, text: string, attrs: string) =>
  `<aside class="partner-invite shell-invite" data-pagefind-ignore>` +
  `<span class="partner-invite-ic">${PROMPT}</span>` +
  `<span class="partner-invite-txt">` +
  `<b${i18nAttrs("terminal.inviteTitle")}>${escapeHtml(t("terminal.inviteTitle"))}</b>` +
  `<small${attrs}>${escapeHtml(text)}</small>` +
  `</span>` +
  `<span class="partner-invite-actions">` +
  `<a class="partner-invite-go" href="${href}"${i18nAttrs("terminal.inviteGo")}>${escapeHtml(t("terminal.inviteGo"))}</a>` +
  `</span>` +
  `</aside>`;

export function shellInviteHtml(slug: string): string {
  if (slug.endsWith("certifications/lfcs/notes"))
    return card("/terminal/", t("terminal.intro"), i18nAttrs("terminal.intro"));
  return MISSIONS.filter((m) => slug.endsWith(m.note))
    .map((m) => {
      const vars = { title: m.title };
      return card(`/terminal/#mission=${m.id}`, t("terminal.inviteText", vars), i18nAttrs("terminal.inviteText", vars));
    })
    .join("");
}
