import { describe, expect, it } from "vitest";
import { REVIEW_DONE_KEY, reviewCard } from "./returning";

const store = (o: Record<string, string>) => ({
  length: Object.keys(o).length,
  key: (i: number) => Object.keys(o)[i] ?? null,
  getItem: (k: string) => o[k] ?? null,
});
const now = new Date(2027, 0, 2, 9);
const deck = '{"v":1,"cards":{"a:0":{"due":"2027-01-02"}}}';

describe("reviewCard", () => {
  const cases = (fn: typeof reviewCard) => {
    const say = (o: Record<string, string>) => fn(store(o), REVIEW_DONE_KEY, now);
    expect(say({ locale: "fr", "srs:x": '{"v":1,"cards":{}}', "srs:probe": "1" })).toEqual({ card: "new", decks: 0 });
    expect(say({ "srs:x": deck, "srs:y": deck })).toEqual({ card: "counts", decks: 2 });
    expect(say({ "srs:note:n": '{"items":{"q":{}},"cards":{"q":{}}}' })).toEqual({ card: "counts", decks: 0 });
    expect(say({ "srs:x": deck, [REVIEW_DONE_KEY]: "2027-01-02" }).card).toBe("done");
    expect(say({ "srs:x": deck, [REVIEW_DONE_KEY]: "2027-01-01" }).card).toBe("counts");
  };
  it("tells the card from storage alone", () => cases(reviewCard));
  it("works from its source, as the <head> bootstrap inlines it", () =>
    cases(new Function(`return (${reviewCard.toString()})`)() as typeof reviewCard));
});
