/**
 * A sound missed on /dictee/, saved as a question of the note it comes from:
 * the clip on the front (public/js/pronounce.js plays it), what it says on
 * the back.
 */
import { LANG_INFO, type DictationLang, type Sound } from "../dictation";
import { escapeHtml } from "../escape";
import { addQuestion, loadNoteDeck, removeQuestion, saveNoteDeck } from "../note-quiz";

const ICON =
  '<svg class="pron-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 9v6h4l5 4V5L8 9H4z"/><path class="pron-wave" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M15.5 8.5a5 5 0 0 1 0 7"/><path class="pron-wave" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M18.2 5.8a9 9 0 0 1 0 12.4"/></svg>';

const cardId = (s: Sound) => `dictee-${s.src.split("/").pop()!.replace(/\.\w+$/, "")}`;

/** Saves the sounds; returns the ones that weren't saved yet. */
export function saveDictationCards(
  sounds: readonly Sound[],
  notes: readonly [string, string][],
  lang: DictationLang,
  text: { question: string; play: string },
): Sound[] {
  const fresh: Sound[] = [];
  try {
    for (const s of sounds) {
      const [slug, title] = notes[s.notes[0]];
      const deck = loadNoteDeck(localStorage, slug);
      if (!deck.items[cardId(s)]) fresh.push(s);
      const q =
        `<p>${escapeHtml(text.question)}</p><p><span class="pron"><button type="button" class="pron-btn" data-state="idle" ` +
        `data-pron-src="${escapeHtml(s.src)}" aria-label="${escapeHtml(text.play)}">${ICON}</button></span></p>`;
      const a =
        `<p lang="${LANG_INFO[lang].tag}" dir="auto"><strong>${escapeHtml(s.t)}</strong></p>` +
        (s.r ? `<p>${escapeHtml(s.r)}</p>` : "") +
        `<p lang="fr">${escapeHtml(s.s)}</p>`;
      saveNoteDeck(localStorage, slug, addQuestion(deck, cardId(s), { q, a, url: `/posts/${slug}/`, title }, null));
    }
    if (fresh.length) window.dispatchEvent(new CustomEvent("gk:activity", { detail: { kind: "card" } }));
  } catch {
    /* storage blocked: nothing is kept */
  }
  return fresh;
}

export function removeDictationCards(sounds: readonly Sound[], notes: readonly [string, string][]): void {
  try {
    for (const s of sounds) {
      const slug = notes[s.notes[0]][0];
      saveNoteDeck(localStorage, slug, removeQuestion(loadNoteDeck(localStorage, slug), cardId(s)));
    }
  } catch {
    /* storage blocked: there was no card */
  }
}
