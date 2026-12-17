import { describe, expect, it } from "vitest";
import { resumeVars, type ResumeSnap } from "./home-resume";

const snap: ResumeSnap = {
  v: 1,
  lang: "fr",
  slug: "langues/espagnol/salutations",
  at: 1000,
  k: "Espagnol · étape 2 sur 9",
  t: 'Salutations — "Hola"',
  lt: "{m} min restantes",
  cta: "Reprendre la lecture",
  m: 10,
  read: 1,
  total: 9,
  art: "/images/paintings/alhambra.webp",
  focus: "50% 40%",
  h: "270",
  s: "45%",
};
const store = (x: Record<string, { p: number; t: number; r?: number }>) => JSON.stringify(x);

describe("resumeVars", () => {
  const cases = (fn: typeof resumeVars) => {
    const v = fn(JSON.stringify(snap), store({ "langues/espagnol/salutations": { p: 300, t: 1200 }, "x/y": { p: 1000, t: 900, r: 900 } }), "fr")!;
    expect(v["--gk-r-t"]).toBe('"Salutations — \\"Hola\\""');
    expect(v["--gk-r-left"]).toBe('"7 min restantes"');
    expect(v["--gk-r-line"]).toBe(`${((100 * 1.3) / 9).toFixed(1)}%`);
    expect(v["--gk-r-art"]).toBe('url("/images/paintings/alhambra.webp")');
    expect(v["--gk-r-h"]).toBe("270");
    // Nothing kept, another language, broken JSON.
    expect(fn(null, "{}", "fr")).toBe(null);
    expect(fn(JSON.stringify(snap), "{}", "en")).toBe(null);
    expect(fn("{", "{}", "fr")).toBe(null);
    // The note finished since, or another note opened since.
    expect(fn(JSON.stringify(snap), store({ "langues/espagnol/salutations": { p: 1000, t: 1200, r: 1200 } }), "fr")).toBe(null);
    expect(fn(JSON.stringify(snap), store({ "a/b": { p: 10, t: 1001 } }), "fr")).toBe(null);
    // A value that could break out of its declaration is dropped.
    const bad = fn(JSON.stringify({ ...snap, focus: "0;}body{display:none", t: "a\nb" }), "{}", "fr")!;
    expect(bad["--gk-r-focus"]).toBeUndefined();
    expect(bad["--gk-r-t"]).toBe('"a b"');
  };

  it("draws the kept card from the reading store", () => cases(resumeVars));

  it("works from its source, as the <head> bootstrap inlines it", () => {
    cases(new Function(`return (${resumeVars.toString()})`)() as typeof resumeVars);
  });
});
