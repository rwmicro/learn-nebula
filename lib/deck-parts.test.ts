import { describe, expect, it } from "vitest";
import { PART_SIZE, splitDeck } from "../scripts/deck-parts.mjs";
import { canReverse, hasAudio, studyCards, type DeckData } from "./deck-cards";
import { hasLegacyIds, openDeck, partsOf, type DeckIndex, type DeckPart } from "./deck-parts";
import { emptyProgress, type Progress } from "./srs";

const deck: DeckData = {
  slug: "d",
  name: "D",
  css: ".card{}",
  subs: ["Un", "Deux"],
  tags: ["x", "y"],
  cards: Array.from({ length: 450 }, (_, i) => ({
    id: `g${i}:0`,
    front: `q${i}`,
    // One card in ten has no answer apart from the question.
    back: i % 10 === 9 ? `q${i}` : `q${i}<hr id=answer>a${i}`,
    ...(i % 3 ? { sb: i % 2 } : {}),
    ...(i % 4 ? {} : { tg: [i % 8 ? 1 : 0] }),
    ...(i === 3 ? { typ: "a3" } : {}),
  })),
};
const split = splitDeck(deck) as { index: DeckIndex; parts: DeckPart[] };
const files: Record<string, unknown> = {
  "/anki/d.json": deck,
  "/anki/d.h1.index.json": split.index,
  ...Object.fromEntries(split.parts.map((p, i) => [`/anki/d.h1.${i}.json`, p])),
};
const server = (drop: string[] = []) => {
  const asked: string[] = [];
  const get = async (url: string) => {
    asked.push(url);
    if (drop.includes(url) || !(url in files)) throw new Error(`404 ${url}`);
    return JSON.parse(JSON.stringify(files[url]));
  };
  return { asked, get };
};
const progress = (...ids: string[]): Progress => ({
  ...emptyProgress(),
  cards: Object.fromEntries(ids.map((id) => [id, {} as Progress["cards"][string]])),
});

describe("a deck in parts", () => {
  it("puts the same cards in play from its index as from the whole deck", async () => {
    const { get } = server();
    const { deck: bare } = await openDeck("d", "h1", emptyProgress(), () => [], { get });
    expect(bare.cards.every((c) => c.todo)).toBe(true);
    expect(canReverse(bare)).toBe(canReverse(deck));
    expect(hasAudio(bare)).toBe(hasAudio(deck));
    for (const sub of ["", "Un", "Deux"])
      for (const tag of ["", "y"])
        for (const dir of ["fwd", "rev", "both"] as const)
          expect(studyCards(bare, { sub, tag, dir })).toEqual(studyCards(deck, { sub, tag, dir }));
  });

  it("fetches the parts of the wanted cards, then the whole file", async () => {
    const { asked, get } = server();
    const o = await openDeck("d", "h1", progress("g1:0", "g2:0~r"), () => [3, PART_SIZE + 1], { get });
    expect(asked).toEqual(["/anki/d.h1.index.json", "/anki/d.h1.0.json", "/anki/d.h1.1.json"]);
    expect(o.deck.cards[3]).toMatchObject({ id: "g3:0", front: "q3", typ: "a3" });
    expect(o.deck.cards[3].todo).toBeUndefined();
    expect(o.deck.cards[PART_SIZE + 1].front).toBe(`q${PART_SIZE + 1}`);
    expect(o.deck.cards[2 * PART_SIZE].todo).toBe(true);
    expect(await o.rest!()).toEqual(deck);
  });

  it("takes the whole file when a part is gone, the deck is small, or ids are old", async () => {
    const gone = server(["/anki/d.h1.0.json"]);
    expect(await openDeck("d", "h1", emptyProgress(), () => [0], { get: gone.get, pause: 1 })).toEqual({ deck, rest: null });
    const small = server();
    await openDeck("d", undefined, emptyProgress(), () => [0], { get: small.get });
    expect(small.asked).toEqual(["/anki/d.json"]);
    const old = server();
    await openDeck("d", "h1", progress("1x2y3z"), () => [0], { get: old.get });
    expect(old.asked).toEqual(["/anki/d.json"]);
  });

  it("fails when nothing answers", async () => {
    await expect(openDeck("nope", "h1", emptyProgress(), () => [0], { get: server().get, pause: 1 })).rejects.toThrow();
  });
});

describe("helpers", () => {
  it("names each part once, in order", () => expect(partsOf([450, 3, 7, 201], 200)).toEqual([0, 1, 2]));
  it("tells old ids from stable ones", () => {
    expect(hasLegacyIds(progress("a:b:12", "x:0~r"))).toBe(false);
    expect(hasLegacyIds(progress("2k5s8d1"))).toBe(true);
  });
});
