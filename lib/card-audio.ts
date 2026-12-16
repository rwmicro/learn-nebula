// The card player's rules (components/review/CardAudio.tsx,
// lib/client/use-card-audio.ts), pure so they can be tested without a page.

/** The speeds the player cycles through: a slower clip is how a learner
 *  catches a sound, and pitch is kept (HTMLMediaElement.preservesPitch). */
export const CARD_AUDIO_RATES = [1, 0.75, 0.5] as const;

/** localStorage key of the chosen speed, the same for every deck. */
export const CARD_AUDIO_RATE_KEY = "gk-card-audio-rate";

export function nextRate(rate: number): number {
  const i = (CARD_AUDIO_RATES as readonly number[]).indexOf(rate);
  return CARD_AUDIO_RATES[(i + 1) % CARD_AUDIO_RATES.length];
}

/** A stored speed, or 1 when it is missing or not one we offer. */
export function readRate(raw: string | null | undefined): number {
  const n = Number(raw);
  return (CARD_AUDIO_RATES as readonly number[]).includes(n) ? n : 1;
}

/** "0.75×" in the reader's locale ("0,75×" in French). */
export function rateLabel(rate: number, locale = "fr"): string {
  return `${rate.toLocaleString(locale)}×`;
}

/** The longest text taken as a clip's name. Past it, the text beside the
 *  clip is the card itself (a sentence, a whole field), not a label. */
export const CLIP_LABEL_MAX = 24;

/**
 * A clip's name from the text the deck sets beside it ("♂ word",
 * "Sentence"), or "" when there is none or it is too long to be one: the
 * player then numbers the clip.
 */
export function clipLabel(text: string): string {
  const s = text.replace(/\s+/g, " ").trim();
  return s.length <= CLIP_LABEL_MAX ? s : "";
}

/** The same clip twice on a face (a back that repeats its front) is one. */
export function uniqueClips<T extends { src: string }>(clips: T[]): T[] {
  const seen = new Set<string>();
  return clips.filter((c) => !seen.has(c.src) && !!seen.add(c.src));
}
