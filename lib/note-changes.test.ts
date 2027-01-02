import { describe, expect, it } from "vitest";
import { isChanged, type ChangeIndex } from "./note-changes";
import { changesOf, diffSections, splitSections, wordsChanged, wordsOf } from "./node/note-diff";
import { markChangesSeen, markRead, parseStore, recordProgress, type ReadingStore } from "./reading-progress";
import { mergeValue } from "./progress-transfer";

const note = (...s: string[]) => `---\ntitle: X\n---\nIntro du sujet.\n\n${s.join("\n\n")}\n`;
const diff = (a: string, b: string) => diffSections(splitSections(a), splitSections(b));

describe("splitSections", () => {
  it("cuts at ##, drops the frontmatter and hand-typed numbers", () => {
    const s = splitSections(note("## 1. Un **mot** {#a}\ntexte\n### Détail\nsuite", "## [[Autre note|Deux]]\nfin"));
    expect(s.map((x) => x.title)).toEqual(["", "Un mot", "Deux"]);
    expect(s[1].words).toEqual(["texte", "détail", "suite"]);
  });
  it("falls back to ### and ignores headings in code", () => {
    expect(splitSections("### A\n```md\n## non\n```\n### B\n").map((x) => x.title)).toEqual(["", "A", "B"]);
  });
});

describe("wordsChanged", () => {
  const c = (a: string, b: string) => wordsChanged(wordsOf(a), wordsOf(b));
  it("ignores layout, links, clips and typos", () => {
    expect(c("Un **mot** [ici](a.md)", "un mot\n\n[ici](b.md) ![[mot.mp3]]")).toBe(false);
    expect(c("| a | b |\n|---|:-:|", "| a   | b |\n|-----|---|")).toBe(false);
    expect(c("le parcour deja fait", "le parcours déjà fait")).toBe(false);
    expect(c("il y a 25 000 notes", "il y a 25\u202f000 notes")).toBe(false);
  });
  it("sees a corrected figure, a replaced word and added text", () => {
    expect(c("né en 1874", "né en 1875")).toBe(true);
    expect(c("né en Italie", "né en Espagne")).toBe(true);
    expect(c("Un début.", "Un début. Puis une suite.")).toBe(true);
    expect(c("我喜欢茶", "我喜欢咖啡")).toBe(true);
  });
});

describe("diffSections", () => {
  it("lists changed and new sections, not moved, renamed or removed ones", () => {
    const a = note("## A\nle chat dort bien ici", "## B\nun deux trois quatre", "## C\nà retirer demain");
    const b = note("## B\nun deux trois quatre", "## Alpha\nle chat dort bien ici", "## D\ntout nouveau texte");
    expect(diff(a, b)).toEqual({ changed: [], added: [3] });
  });
});

describe("changesOf", () => {
  const v1 = note("## A\nun texte court");
  const v2 = note("## A\nun texte court", "## B\nune section ajoutée");
  const v2typo = v2.replace("ajoutée", "ajoutee");
  const v3 = v2.replace("court", "long et refait");
  it("compares each version with today's", () => {
    const c = changesOf([v1, v2, v3].map((md, i) => ({ t: (i + 1) * 100, md })))!;
    expect(c.steps).toEqual([
      { until: 200, changed: [1], added: [2] },
      { until: 300, changed: [1], added: [] },
    ]);
    expect(c.titles).toEqual(["", "A", "B"]);
  });
  it("keeps an older change through later typo fixes", () => {
    const c = changesOf([v1, v2, v2typo, v2].map((md, i) => ({ t: (i + 1) * 100, md })))!;
    expect([c.from, c.steps]).toEqual([0, [{ until: 200, changed: [], added: [2] }]]);
  });
  it("says nothing of an edit undone, and keeps the latest range", () => {
    expect(changesOf([v2, v2typo].map((md, i) => ({ t: i, md })))).toBeNull();
    const c = changesOf([v1, v3, v1, v3].map((md, i) => ({ t: (i + 1) * 100, md })))!;
    expect([c.from, c.steps.at(-1)!.until]).toEqual([300, 400]);
  });
});

describe("isChanged", () => {
  const index: ChangeIndex = { n: [0, 500] };
  const at = (e: object): ReadingStore => parseStore(JSON.stringify({ n: { p: 0, t: 1, ...e } }));
  it("goes by the version read, else by the day", () => {
    expect(isChanged(at({ r: 400 }), "n", index)).toBe(true);
    expect(isChanged(at({ r: 600 }), "n", index)).toBe(false);
    // Read after the edit, on a page built before it.
    expect(isChanged(at({ r: 600, v: 300 }), "n", index)).toBe(true);
    expect(isChanged(at({}), "n", index)).toBe(false);
    expect(isChanged(at({ r: 400 }), "autre", index)).toBe(false);
  });
  it("stops once seen, and keeps the day of the read", () => {
    const s = markChangesSeen(at({ r: 400 }), "n", 500, 900_000);
    expect(s.n).toEqual({ p: 0, t: 900, r: 400, v: 500 });
    expect(isChanged(s, "n", index)).toBe(false);
    expect(recordProgress(s, "n", 0.3, 950_000).n.v).toBe(500);
    expect(markRead({}, "n", 900_000, 700).n).toEqual({ p: 0, t: 900, r: 900, v: 700 });
  });
  it("stays seen when merged with a device that hasn't", () => {
    const seen = { n: { p: 0, t: 900, r: 400, v: 500 } };
    const other = { n: { p: 0, t: 950, r: 400 } };
    for (const [a, b] of [[seen, other], [other, seen]])
      expect((mergeValue("gkReading", a, b) as ReadingStore).n.v).toBe(500);
  });
});
