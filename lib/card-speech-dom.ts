// What a review card says aloud (lib/hands-free.ts), read from its HTML with
// the walk of "Écouter" (lib/read-aloud-dom.ts): same skips, same cut by
// language. Null for a card the ear can't do: a picture to look at, a
// formula, code, a board to play on.
import type { ReviewItem } from "./client/review-item";
import { deckSpeech, type DeckSpeech } from "./card-speech";
import { answerPart } from "./deck-cards";
import { CLIP, type CardSpeech, type Say } from "./hands-free";
import { htmlPassages } from "./read-aloud-dom";
import { langFromSlug, scriptOf } from "./read-aloud";

const PICTURE = "img, svg, canvas, video, iframe";
const HIDDEN = '[style*="display:none" i], [style*="display: none" i]';
/** A formula short enough to be a word: "n", "42", "x". */
const PLAIN_MATH = /^[\p{L}\p{N}]{1,6}$/u;

/** The card's HTML, inert: nothing loads, no script runs. */
function parse(html: string): HTMLElement {
  const doc = new DOMParser().parseFromString("<body></body>", "text/html");
  doc.body.innerHTML = html.replace(/\{\{[^}]*\}\}/g, " ").replace(/\[(…|\.\.\.)\]/g, "…");
  doc.querySelectorAll(HIDDEN).forEach((n) => n.remove());
  return doc.body;
}

/** Formulas as words where they are one; false when one is not. */
function plainMath(root: Element): boolean {
  for (const k of root.querySelectorAll(".katex")) {
    const tex = k.querySelector("annotation")?.textContent?.trim() ?? "";
    if (!PLAIN_MATH.test(tex)) return false;
    k.replaceWith(tex);
  }
  return true;
}

const hasScript = (s: string) => [...s].some((ch) => scriptOf(ch));
/** A passage without the bracket left open by what was cut out of it. */
const tidy = ({ lang, text }: Say): Say => ({ lang, text: text.replace(/^[\s)\]]+|[\s([]+$/g, "") });
const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function noteSpeech(q: string, a: string, slug: string): CardSpeech | null {
  const sides = [parse(q), parse(a)];
  sides.forEach((s) => s.querySelectorAll(".pron").forEach((p) => p.remove()));
  if (sides[0].querySelector(PICTURE)) return null;
  if (sides.some((s) => s.querySelector("pre, .widget") || !plainMath(s))) return null;
  const studied = langFromSlug(slug);
  const [qs, as] = sides.map((s) => htmlPassages(s, "fr", studied).map(tidy));
  return { q: qs, a: as };
}

/** One side of a deck card. */
function side(root: Element, base: string, d: DeckSpeech, useClips: boolean): Say[] {
  const clips = useClips
    ? [...root.querySelectorAll<HTMLElement>(".pron-btn[data-pron-src]")].map((b) => b.dataset.pronSrc ?? "").filter(Boolean)
    : [];
  root.querySelectorAll(".pron").forEach((p) => p.remove());
  const studied = d.studied ?? null;
  const text = root.textContent ?? "";
  // "*": Latin letters nobody should read, dropped below.
  const latin = d.translit && (clips.length > 0 || hasScript(text)) ? "*" : base;
  const says = htmlPassages(root, latin, studied)
    .filter((p) => p.lang !== "*" && !(clips.length && p.lang === studied))
    .map(tidy);
  // The first clip is the word; the others are another speaker, or the
  // example.
  return clips.length ? [{ lang: CLIP, text: clips[0] }, ...says] : says;
}

export function cardSpeech(item: ReviewItem): CardSpeech | null {
  if (item.kind === "note") return item.item.chess ? null : noteSpeech(item.item.q, item.item.a, item.slug);
  const d = deckSpeech(item.slug, item.front, item.back, item.id.endsWith("~r"));
  if (!d) return null;
  const part = answerPart(item.back);
  if (part === null && d.needsHr) return null;
  // "[Indonesian]": a word about the card, not of it.
  const own = (html: string) => parse(html.replace(/\[(?!…|\.\.\.)[^\]<>]*\]/g, " "));
  const front = own(item.front);
  const whole = own(part ?? item.back);
  const back = part === null && d.answer ? whole.querySelector(d.answer) : whole;
  if (!back) return null;
  if (d.skipBack) back.querySelectorAll(d.skipBack).forEach((n) => n.remove());
  front.querySelectorAll(".pron svg").forEach((n) => n.remove());
  if (!d.decor && front.querySelector(PICTURE)) return null;
  for (const s of [front, back]) {
    if (d.skip) s.querySelectorAll(d.skip).forEach((n) => n.remove());
    if (s.querySelector("pre") || !plainMath(s)) return null;
  }
  const q = side(front, d.front, d, d.clips !== "none");
  const said = new Set(q.map((s) => (s.lang === CLIP ? s.text : same(s.text))));
  // A back that shows its question again doesn't say it twice.
  const a = side(back, d.back, d, !d.clips).filter((s) => !said.has(s.lang === CLIP ? s.text : same(s.text)));
  return { q, a };
}
