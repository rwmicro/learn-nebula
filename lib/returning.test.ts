import { describe, expect, it } from "vitest";
import { returningReader } from "./returning";
import { serializeStore } from "./reading-progress";

describe("returningReader", () => {
  const cases = (fn: typeof returningReader) => {
    expect(fn(null, null)).toBe(null);
    expect(fn("{}", "{}")).toBe(null);
    expect(fn("not json", "")).toBe(null);
    expect(fn(serializeStore({ "a/b": { p: 300, t: 1_700_000_000 } }), null)).toBe("glance");
    expect(fn(serializeStore({ "a/b": { p: 1000, t: 1_700_000_000, r: 1_700_000_100 } }), null)).toBe("regular");
    expect(fn(null, JSON.stringify({ "2026-12-16": { c: 3 } }))).toBe("regular");
    expect(fn("{}", JSON.stringify({ "2026-12-16": { r: 1 } }))).toBe("regular");
  };

  it("reads the stored strings without parsing them", () => cases(returningReader));

  it("works from its source, as the <head> bootstrap inlines it", () => {
    const fn = new Function(`return (${returningReader.toString()})`)() as typeof returningReader;
    cases(fn);
  });
});
