import { describe, expect, it } from "vitest";
import { CLIP, SILENCE, buildSteps, pickCards, readThink, sessionMinutes, stepOf, type CardSpeech } from "./hands-free";
import { deckSpeech } from "./card-speech";

const card = (n: number, lang = "fr"): CardSpeech => ({
  q: [{ lang, text: `q${n}` }],
  a: [{ lang: CLIP, text: `/a${n}.mp3` }],
});

describe("buildSteps", () => {
  const steps = buildSteps([card(0), card(1)], 5);
  it("question, silence, answer, a breath, next card", () => {
    expect(steps.map((s) => [s.card, s.part, s.lang, s.text])).toEqual([
      [0, "q", "fr", "q0"],
      [0, "think", SILENCE, "5000"],
      [0, "a", CLIP, "/a0.mp3"],
      [0, "gap", SILENCE, "1500"],
      [1, "q", "fr", "q1"],
      [1, "think", SILENCE, "5000"],
      [1, "a", CLIP, "/a1.mp3"],
      [1, "gap", SILENCE, "1500"],
    ]);
  });
  it("finds where a card, or its answer, starts", () => {
    expect(stepOf(steps, 1)).toBe(4);
    expect(stepOf(steps, 1, "a")).toBe(6);
    expect(stepOf(steps, 2)).toBe(-1);
  });
  it("gives a length of a minute at least", () => {
    expect(sessionMinutes(steps)).toBe(1);
    expect(sessionMinutes(buildSteps(Array.from({ length: 20 }, (_, i) => card(i)), 12))).toBe(5);
  });
});

describe("pickCards", () => {
  const all: (CardSpeech | null)[] = [card(0), null, card(2, "hak"), card(3), { q: [], a: [] }, card(5)];
  const canSay = (l: string) => l === "fr";
  it("leaves out what can't be said whole, and counts it", () => {
    const p = pickCards(all, (x) => x, canSay);
    expect(p.cards.map((c) => c.item)).toEqual([all[0], all[3], all[5]]);
    expect(p).toMatchObject({ skipped: 3, next: 6 });
  });
  it("stops at the session's size and goes on from there", () => {
    const p = pickCards(all, (x) => x, canSay, 0, 2);
    expect(p).toMatchObject({ skipped: 2, next: 4 });
    expect(pickCards(all, (x) => x, canSay, p.next, 2).cards.map((c) => c.item)).toEqual([all[5]]);
  });
});

describe("readThink", () => {
  it("keeps only a length on offer", () => {
    expect(readThink("8")).toBe(8);
    expect(readThink("7")).toBe(5);
    expect(readThink(null)).toBe(5);
  });
});

describe("deckSpeech", () => {
  it("tells which way round a two-way deck asks", () => {
    const toeic = "vocabulaire-anglais-franais-toeic";
    expect(deckSpeech(toeic, "suitcase <p><strong>EN</strong></p>", "", false)).toMatchObject({ front: "en", back: "fr" });
    expect(deckSpeech(toeic, "valise <p><strong>FR</strong></p>", "", false)).toMatchObject({ front: "fr", back: "en" });
    const xef = "xefjord-s-complete-indonesian";
    expect(deckSpeech(xef, "Hello", "Hello<hr>Halo", false)).toMatchObject({ front: "en", back: "id" });
    expect(deckSpeech(xef, "Halo", 'Halo<hr id="answer">Hello', false)).toMatchObject({ front: "id", back: "en" });
  });
  it("swaps the sides of a reversed card", () => {
    expect(deckSpeech("indonesian-vocabulary-beginner-to-intermediate", "", "", true)).toMatchObject({ front: "en", back: "id" });
  });
  it("reads an unknown deck as French, and none of the unreadable ones", () => {
    expect(deckSpeech("un-nouveau-paquet", "", "", false)).toEqual({ front: "fr", back: "fr" });
    expect(deckSpeech("darija-franais", "", "", false)).toBeNull();
  });
});
