// A deck cut into parts (scripts/build-anki.mjs, read by lib/deck-parts.ts).
//
// A big deck's JSON weighs up to 9 MB, and a reader needs some thirty cards of
// it today. So it is also written as an index (what decides which cards are
// due: their ids, sub-decks and tags, with no text) and parts of PART_SIZE
// cards, in deck order: seen cards sit together at the start, the next new
// ones right after them, so today's session is one or two parts.

/** Cards per part. */
export const PART_SIZE = 200;
/** Decks whose JSON is shorter than this (characters) stay in one file. */
export const SPLIT_ABOVE = 400_000;

// As lib/deck-cards.ts answerPart (this script can't import TS);
// lib/deck-parts.test.ts checks that they agree.
const ANSWER_HR = /<hr\b[^>]*\bid\s*=\s*["']?answer["']?[^>]*>/i;
const ANY_HR = /<hr\b[^>]*>/i;
function hasAnswer(back) {
  const m = ANSWER_HR.exec(back) ?? ANY_HR.exec(back);
  return !!m && back.slice(m.index + m[0].length).trim() !== "";
}

export function splitDeck(deck, size = PART_SIZE) {
  const { cards, ...head } = deck;
  const sample = cards.slice(0, 50);
  const index = {
    ...head,
    size,
    ids: cards.map((c) => c.id),
    rev: sample.length > 0 && sample.filter((c) => hasAnswer(c.back)).length >= sample.length * 0.8,
    audio: cards.slice(0, 200).some((c) => /pron-btn/.test(c.front + c.back)),
    // Cards with no answer apart from the question: no reverse direction.
    flat: cards.flatMap((c, i) => (hasAnswer(c.back) ? [] : [i])),
  };
  if (cards.some((c) => c.sb !== undefined)) index.sb = cards.map((c) => c.sb ?? -1);
  if (cards.some((c) => c.tg)) index.tg = cards.map((c) => c.tg ?? []);
  const parts = [];
  for (let i = 0; i < cards.length; i += size)
    parts.push(cards.slice(i, i + size).map(({ front, back, h, typ }) => ({ front, back, ...(h ? { h } : {}), ...(typ ? { typ } : {}) })));
  return { index, parts };
}
