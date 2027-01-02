// What the hands-free review reads of an Anki deck: each deck lays its cards
// out its own way, and Latin letters alone don't say whether "air" is French
// or Indonesian. One entry per deck of the vault; a deck without one is read
// as French, other scripts by their own voice. The DOM side is
// lib/card-speech-dom.ts.

export interface DeckSpeech {
  /** The language of the Latin letters on each side. */
  front: string;
  back: string;
  /** The language the deck teaches. A clip beside text in it replaces that
   *  text: a recording says it better than a voice. */
  studied?: string;
  /** Latin letters beside the studied script are its transliteration, which
   *  no voice reads well: they are left out. */
  translit?: boolean;
  /** Elements that aren't part of what to say. */
  skip?: string;
  /** Same, on the back alone. */
  skipBack?: string;
  /** The answer inside the back, when the deck marks it with no `<hr>`. */
  answer?: string;
  /** The question's picture only illustrates it (else the card is left out:
   *  a question about a picture can't be asked aloud). */
  decor?: boolean;
  /** Cards without `<hr>` are not question and answer: left out. */
  needsHr?: boolean;
  /** Clips that are used: both sides' (default), the front's, or none. */
  clips?: "front" | "none";
}

type Rule = DeckSpeech | null | ((front: string, back: string) => DeckSpeech);

const arabic = (more: Partial<DeckSpeech> = {}): DeckSpeech => ({
  front: "en",
  back: "en",
  studied: "ar",
  translit: true,
  ...more,
});

const DECKS: Record<string, Rule> = {
  "figures-de-style": { front: "fr", back: "fr", skip: "h5" },
  "les-prsidents-de-la-rpublique-franaise": { front: "fr", back: "fr", decor: true },
  "great-works-of-art-expanded-v30": { front: "en", back: "en", skip: "a" },
  // Every question is a photo of a building.
  "essential-architecture": null,
  // Transliterated with digits ("Y9dar"), both ways round: nothing tells a
  // Darija word from a French one, and no voice reads it.
  "darija-franais": null,
  "destination-c1-c2-vocabulary-and-exercises": {
    front: "en",
    back: "en",
    skip: ".info, .ipa, .part-of-speech",
    clips: "none",
    needsHr: true,
  },
  "vocabulaire-anglais-franais-toeic": (front) => {
    const fr = /<strong>\s*FR\s*<\/strong>/i.test(front);
    return { front: fr ? "fr" : "en", back: fr ? "en" : "fr", skip: "p, #tag, #bonus" };
  },
  "indonesian-vocabulary-core-1k-from-ling-by-soi": {
    front: "id",
    back: "en",
    studied: "id",
    skipBack: "h1",
    answer: "div:not(.Item)",
    clips: "none",
  },
  "indonesian-vocabulary-beginner-to-intermediate": { front: "id", back: "en", studied: "id", clips: "front" },
  // Two templates: English first ends its question with a plain <hr>.
  "xefjord-s-complete-indonesian": (_front, back) => {
    const en = !/<hr\b[^>]*\bid\s*=\s*["']?answer/i.test(back);
    return { front: en ? "en" : "id", back: en ? "id" : "en", studied: "id" };
  },
  "lebanese-arabic": arabic(),
  "lebanese-arabic-for-ls": arabic(),
  "levantine-arabic-dictionary": arabic(),
  "levantine-arabic-with-audio": arabic(),
  "urban-arabic-lebanese-beginners-book-2-saifi-institute": arabic(),
  "levantine-arabic-conversations-jordanian-palestinian": arabic({ translit: false, skip: ".fn" }),
  "levantine-arabic-syrian-300-free-audio-cards-eidetic": arabic({
    translit: false,
    skip: ".badge-tier, .badge-register, .badge-brand, .translit, .pos-line, .audio-label, .example, .note, .cloze-sentence, .cloze-hint, .plural-line, .gulf-note, .ew",
  }),
};

/** How to read a card of `slug`, or null when it can't be done by ear.
 *  `rev`: the card is asked the other way round (lib/deck-cards.ts faces). */
export function deckSpeech(slug: string, front: string, back: string, rev: boolean): DeckSpeech | null {
  const rule = Object.hasOwn(DECKS, slug) ? DECKS[slug] : { front: "fr", back: "fr" };
  if (!rule) return null;
  // Those decks already ask both ways, and the reversed card no longer shows
  // which way it was.
  if (typeof rule === "function") return rev ? null : rule(front, back);
  return rev ? { ...rule, front: rule.back, back: rule.front } : rule;
}
