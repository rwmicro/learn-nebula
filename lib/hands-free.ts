// The hands-free review (/cartes/entrainer/mains-libres/,
// components/review/HandsFree.tsx): the question is read, a silence leaves
// time to answer, the answer is read, then the next card. Pure: what a card
// says comes from lib/card-speech-dom.ts, the sequencing is "Écouter"'s
// (lib/read-aloud-player.ts), the sound lib/client/hands-free-audio.ts.

/** Passages that are not speech, by their `lang`: a recorded clip of the
 *  deck (`text` is its URL) and a silence (`text` is its length in ms). */
export const CLIP = "#clip";
export const SILENCE = "#silence";

/** One thing to say: a text in a language, or a clip. */
export interface Say {
  lang: string;
  text: string;
}

/** What a card says: its question, then its answer. */
export interface CardSpeech {
  q: Say[];
  a: Say[];
}

export type StepPart = "q" | "think" | "a" | "gap";

/** One passage of the session, as the player takes them. */
export interface Step extends Say {
  /** Index of the card in the session. */
  card: number;
  part: StepPart;
}

/** Seconds left to answer, as offered to the reader. */
export const THINK_CHOICES = [3, 5, 8, 12] as const;
export const THINK_KEY = "gk-hands-free-think";
/** Between an answer and the next question. */
export const GAP_MS = 1500;
/** Cards per session. */
export const SESSION_SIZE = 20;

export function readThink(raw: string | null | undefined): number {
  const n = Number(raw);
  return (THINK_CHOICES as readonly number[]).includes(n) ? n : 5;
}

export function buildSteps(cards: CardSpeech[], thinkSeconds: number): Step[] {
  return cards.flatMap(({ q, a }, card) => [
    ...q.map((s) => ({ ...s, card, part: "q" as const })),
    { lang: SILENCE, text: String(thinkSeconds * 1000), card, part: "think" as const },
    ...a.map((s) => ({ ...s, card, part: "a" as const })),
    { lang: SILENCE, text: String(GAP_MS), card, part: "gap" as const },
  ]);
}

/** Where `part` of `card` starts, or -1. */
export function stepOf(steps: Step[], card: number, part: StepPart = "q"): number {
  return steps.findIndex((s) => s.card === card && s.part === part);
}

/** Cards looked at before giving up on filling a session: a big deck of
 *  pictures must not hold the page while every card is read. */
const SCAN_MAX = 600;

export interface Picked<T> {
  cards: { item: T; say: CardSpeech }[];
  /** Cards met that can't be done by ear (a picture, a formula, a language
   *  no voice reads here). */
  skipped: number;
  /** Where the next session starts in `items`. */
  next: number;
}

/**
 * The next session's cards, from `from` on. A card is kept only when every
 * piece of it can be said: a question with one of its words missing is
 * worse than no question.
 */
export function pickCards<T>(
  items: readonly T[],
  speechOf: (item: T) => CardSpeech | null,
  canSay: (lang: string) => boolean,
  from = 0,
  size = SESSION_SIZE,
): Picked<T> {
  const cards: Picked<T>["cards"] = [];
  let skipped = 0;
  let i = from;
  const end = Math.min(items.length, from + SCAN_MAX);
  for (; i < end && cards.length < size; i++) {
    const say = speechOf(items[i]);
    const ok =
      say && say.q.length > 0 && say.a.length > 0 && [...say.q, ...say.a].every((s) => s.lang === CLIP || canSay(s.lang));
    if (ok) cards.push({ item: items[i], say });
    else skipped++;
  }
  return { cards, skipped, next: i };
}

/** A rough length, in minutes: voices say about 14 characters a second, a
 *  clip lasts about two. */
export function sessionMinutes(steps: Step[]): number {
  const s = steps.reduce(
    (n, x) => n + (x.lang === SILENCE ? Number(x.text) / 1000 : x.lang === CLIP ? 2 : 0.5 + x.text.length / 14),
    0,
  );
  return Math.max(1, Math.round(s / 60));
}
