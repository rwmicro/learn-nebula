import { describe, expect, it } from "vitest";
import {
  bestWords,
  countSet,
  directionOf,
  explainMistake,
  gradeOf,
  hanOf,
  hanziLangOfPath,
  recordHanzi,
  series,
  strokesFile,
  wordsOf,
  type Median,
} from "./hanzi";
import { emptyProgress } from "./srs";

describe("the words of a note", () => {
  it("reads a table: characters, pinyin, meaning, clip", () => {
    const md = `| Caractères | Pinyin | Sens |\n|---|---|---|\n| ![是的](audio/a.mp3) | shì de | Oui (formel) |\n| ![这是什么](audio/b.mp3)? | zhè shì shénme? | Qu'est-ce que c'est ? |`;
    expect(wordsOf(md)).toEqual([
      { w: "是的", r: "shì de", s: "Oui (formel)", a: "audio/a.mp3" },
      { w: "这是什么", r: "zhè shì shénme?", s: "Qu'est-ce que c'est ?", a: "audio/b.mp3" },
    ]);
  });
  it("joins clips that touch, and reads the bracket after them", () => {
    const md = `| Structure | Exemple | Sens |\n|---|---|---|\n| Nombre | ![三](a.mp3)**![本](b.mp3)**![书](c.mp3) (sān **běn** shū) | trois livres |`;
    expect(wordsOf(md)).toEqual([{ w: "三本书", r: "sān běn shū", s: "trois livres" }]);
  });
  it("tells a French bracket from pinyin", () => {
    expect(wordsOf("![妈](a.mp3) (mère), ![你](b.mp3) (toi), ![好](c.mp3) (hǎo)")).toEqual([
      { w: "妈", s: "mère", a: "a.mp3" },
      { w: "你", s: "toi", a: "b.mp3" },
      { w: "好", r: "hǎo", a: "c.mp3" },
    ]);
  });
  it("pairs several words of one cell, and says nothing when they don't match", () => {
    const t = (r: string) => `| Français | Teochew | Sinogrammes |\n|---|---|---|\n${r}`;
    expect(wordsOf(t("| aller · venir | khe · lai | 去 · 來 |"), "tec")).toEqual([
      { w: "去", r: "khe", s: "aller" },
      { w: "來", r: "lai", s: "venir" },
    ]);
    expect(wordsOf(t("| aujourd'hui · demain · hier | kinjit · maca · caujit | 今日 · · 昨日 |"), "tec")).toEqual([
      { w: "今日", r: "kinjit", s: "aujourd'hui" },
      { w: "昨日", r: "caujit", s: "hier" },
    ]);
    expect(wordsOf(t("| père | pa / papa | 爸 · 阿爸 |"), "tec").map((w) => w.r)).toEqual(["pa", "papa"]);
  });
  it("reads a Hakka cell that holds both, and leaves Mandarin out", () => {
    const md = `| English | Hakka |\n|---|---|\n| Take | na  拿 |\n| Urinate | onio / o-ngiau (屙尿) |\n\n| English | Hakka | Mandarin |\n|---|---|---|\n| Eat | Sit | Chī (吃) |`;
    expect(wordsOf(md, "hak")).toEqual([
      { w: "拿", r: "na", s: "Take" },
      { w: "屙尿", r: "onio / o-ngiau", s: "Urinate" },
    ]);
    expect(wordsOf("(客家, *kèjiā*)", "hak").every((w) => !w.r)).toBe(true);
  });
  it("presents a character by the word that says the most, then the shortest", () => {
    const best = bestWords([
      { w: "水果", r: "shuǐguǒ", s: "fruit" },
      { w: "水", r: "shuǐ", s: "eau" },
      { w: "果" },
    ]);
    expect(best.get("水")!.s).toBe("eau");
    expect(best.get("果")!.w).toBe("水果");
  });
  it("names files and languages", () => {
    expect(strokesFile("水")).toBe("6c34.json");
    expect(strokesFile("𢱤")).toBe("22c64.json");
    expect(hanOf("你好,你好 〇々!")).toEqual(["你", "好"]);
    expect(hanziLangOfPath("Social Sciences/Languages - Dialects/Hakka-Khek/05-Culture/Song")).toBe("hak");
    expect(hanziLangOfPath("Social Sciences/Languages - Dialects/Turc/05-Culture/Culture")).toBeNull();
  });
});

// 三's three strokes and 丿-like, 丨-like ones, y upwards.
const SAN: Median[] = [
  [[316, 655], [416, 648], [722, 692]],
  [[331, 407], [628, 443], [700, 432]],
  [[127, 152], [500, 178], [955, 174]],
];
const draw = (m: Median) => m.map(([x, y]) => ({ x: x + 12, y: y - 9 }));

describe("a wrong stroke, explained", () => {
  it("names the stroke drawn too early, or again", () => {
    expect(explainMistake(draw(SAN[2]), SAN, 0)).toEqual({ why: "later", n: 3 });
    expect(explainMistake(draw(SAN[0]), SAN, 1)).toEqual({ why: "done", n: 1 });
  });
  it("sees a stroke drawn backwards and says which way it goes", () => {
    expect(explainMistake(draw(SAN[0]).reverse(), SAN, 0)).toEqual({ why: "backwards", dir: "right" });
  });
  it("else, too short or the wrong shape", () => {
    expect(explainMistake(draw(SAN[2]).slice(0, 2).map((p) => ({ x: p.x / 3 + 90, y: p.y })), SAN, 2)).toEqual({ why: "short" });
    expect(explainMistake([{ x: 900, y: 900 }, { x: 100, y: 500 }, { x: 900, y: 100 }], SAN, 0)).toEqual({ why: "shape" });
    expect(explainMistake([{ x: 1, y: 1 }], SAN, 0)).toEqual({ why: "short" });
  });
  it("reads a stroke's direction by its first leg", () => {
    expect(directionOf([[500, 800], [505, 100]])).toBe("down");
    expect(directionOf([[500, 800], [420, 500], [200, 200]])).toBe("downLeft");
    expect(directionOf([[400, 700], [600, 400], [850, 200]])).toBe("downRight");
    expect(directionOf([[100, 200], [250, 320]])).toBe("up");
    expect(directionOf([[200, 700], [700, 720], [690, 200]])).toBe("right");
  });
});

describe("grades and series", () => {
  it("forgives one slip, not a forgotten character", () => {
    expect(gradeOf(8, 0, false)).toBe("good");
    expect(gradeOf(8, 0, true)).toBe("hard");
    expect(gradeOf(4, 1, false)).toBe("hard");
    expect(gradeOf(4, 2, false)).toBe("again");
    expect(gradeOf(18, 3, false)).toBe("hard");
  });
  it("gives what is due first, then new characters, ten at most", () => {
    const chars = [..."一二三四五六七八九十水火"];
    let p = emptyProgress();
    expect(series(chars, p, "2027-01-02")).toEqual(chars.slice(0, 10));
    for (const c of chars.slice(0, 10)) p = recordHanzi(p, c, "good", "2027-01-02");
    // The day's ten are done: asking again gives the rest, not an empty page.
    expect(series(chars, p, "2027-01-02")).toEqual(["水", "火"]);
    expect(countSet(chars, p, "2027-01-02")).toEqual({ due: 0, known: 10, total: 12, fresh: 0 });
    expect(series(chars, p, "2027-02-02").slice(0, 2)).toEqual(["一", "二"]);
  });
});
