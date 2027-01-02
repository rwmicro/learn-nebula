/**
 * A big Anki deck fetched in parts (scripts/deck-parts.mjs): its index first
 * (ids, sub-decks and tags, no text), from which today's cards are known, then
 * the parts that hold them, then the whole file behind. Shared by the deck page
 * (components/review/Flashcards.tsx) and "Tout réviser" (TodayReview.tsx).
 *
 * Whatever goes wrong with the parts (a page older than the files, a network
 * that drops one) ends with the deck's whole file, as before.
 */
import type { DeckCard, DeckData } from "./deck-cards";
import type { Progress } from "./srs";

export interface DeckIndex extends Omit<DeckData, "cards"> {
  /** Cards per part. */
  size: number;
  ids: string[];
  flat: number[];
  /** Sub-deck of each card, -1 for none. */
  sb?: number[];
  tg?: number[][];
}

export type DeckPart = Pick<DeckCard, "front" | "back" | "h" | "typ">[];

/** The deck as its index knows it: every card, none with its text. */
export function indexDeck(ix: DeckIndex): DeckData {
  const { size: _size, ids, flat, sb, tg, ...head } = ix;
  const none = new Set(flat);
  return {
    ...head,
    cards: ids.map((id, i) => ({
      id,
      front: "",
      back: "",
      ans: !none.has(i),
      todo: true,
      ...(sb && sb[i] >= 0 ? { sb: sb[i] } : {}),
      ...(tg?.[i].length ? { tg: tg[i] } : {}),
    })),
  };
}

/** The deck with the texts of some parts (by part number) put in. */
export function fillDeck(deck: DeckData, size: number, parts: Iterable<readonly [number, DeckPart]>): DeckData {
  const cards = [...deck.cards];
  for (const [n, part] of parts)
    part.forEach((text, i) => {
      const { todo: _todo, ...card } = cards[n * size + i] ?? {};
      if ("id" in card) cards[n * size + i] = { ...card, ...text };
    });
  return { ...deck, cards };
}

/** Which parts hold these cards. */
export const partsOf = (idxs: Iterable<number>, size: number): number[] =>
  [...new Set([...idxs].map((i) => Math.floor(i / size)))].sort((a, b) => a - b);

/** Progress kept under the ids of older builds (a hash of the card's
 *  text, lib/srs.ts cardId): moving it needs every text, so the whole file. */
export const hasLegacyIds = (p: Progress): boolean => Object.keys(p.cards).some((k) => !/:\d+(~r)?$/.test(k));

type Get = (url: string) => Promise<unknown>;

const getJson: Get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};

/** One file, asked again once after a pause: the host answers a burst of
 *  requests with 429 (lib/fetch-pool.ts). */
async function again(get: Get, url: string, pause: number): Promise<unknown> {
  try {
    return await get(url);
  } catch {
    await new Promise((r) => setTimeout(r, pause));
    return get(url);
  }
}

export interface OpenedDeck {
  /** The deck with at least the cards `need` named; the others are `todo`. */
  deck: DeckData;
  /** Fetches the whole deck (its one file, which the service worker keeps for
   *  offline reviews); null when `deck` has everything already. */
  rest: (() => Promise<DeckData>) | null;
}

/**
 * Open a deck on the cards it needs now.
 * @param parts the hash its parts are served under (the manifest's `parts`).
 * @param need the cards wanted first, chosen from the index.
 */
export async function openDeck(
  slug: string,
  parts: string | undefined,
  progress: Progress,
  need: (deck: DeckData) => Iterable<number>,
  { get = getJson, pause = 600 }: { get?: Get; pause?: number } = {},
): Promise<OpenedDeck> {
  const whole = async (): Promise<DeckData> => (await again(get, `/anki/${slug}.json`, pause)) as DeckData;
  if (!parts || hasLegacyIds(progress)) return { deck: await whole(), rest: null };
  const url = (x: string | number) => `/anki/${slug}.${parts}.${x}.json`;
  try {
    const ix = (await again(get, url("index"), pause)) as DeckIndex;
    const bare = indexDeck(ix);
    const got: [number, DeckPart][] = [];
    // One after the other: today's cards are in one part or two.
    for (const n of partsOf(need(bare), ix.size)) got.push([n, (await again(get, url(n), pause)) as DeckPart]);
    const deck = fillDeck(bare, ix.size, got);
    return { deck, rest: deck.cards.some((c) => c.todo) ? whole : null };
  } catch {
    return { deck: await whole(), rest: null };
  }
}
