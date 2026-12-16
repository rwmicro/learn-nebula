import { describe, expect, it } from "vitest";
import { clipLabel, nextRate, rateLabel, readRate, uniqueClips } from "./card-audio";

describe("card audio", () => {
  it("cycles the speeds and reads back only the offered ones", () => {
    expect(nextRate(1)).toBe(0.75);
    expect(nextRate(0.75)).toBe(0.5);
    expect(nextRate(0.5)).toBe(1);
    expect(nextRate(3)).toBe(1);
    expect(readRate("0.5")).toBe(0.5);
    expect(readRate("2")).toBe(1);
    expect(readRate(null)).toBe(1);
  });
  it("writes the speed in the locale", () => {
    expect(rateLabel(0.75, "fr")).toBe("0,75×");
    expect(rateLabel(1, "en")).toBe("1×");
  });
  it("names a clip by a short text only", () => {
    expect(clipLabel("  ♂\n word ")).toBe("♂ word");
    expect(clipLabel("")).toBe("");
    expect(clipLabel("Numbers that are used as letters: 2 is pronounced")).toBe("");
  });
  it("keeps one clip per file", () => {
    expect(uniqueClips([{ src: "a" }, { src: "b" }, { src: "a" }])).toEqual([{ src: "a" }, { src: "b" }]);
  });
});
