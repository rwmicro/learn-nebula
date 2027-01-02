import { describe, expect, it } from "vitest";
import {
  addExam,
  drawExam,
  examBadges,
  examOpen,
  isRight,
  itemKey,
  mergeExams,
  notesToReread,
  parseExams,
  parseRun,
  passMark,
  passed,
  type ExamItem,
} from "./path-exam";

const items = (perNote: number[]): ExamItem[] =>
  perNote.flatMap((n, i) => Array.from({ length: n }, (_, k) => ({ slug: `n${i}`, id: `q${k}`, q: "", a: "" })));
/** A repeatable random (LCG). */
const seeded = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const perNote = (l: ExamItem[]) => {
  const m = new Map<string, number>();
  for (const it of l) m.set(it.slug, (m.get(it.slug) ?? 0) + 1);
  return m;
};

describe("examOpen", () => {
  it("wants ten questions, over a quarter of the notes", () => {
    expect(examOpen([4, 4, 2])).toBe(true);
    expect(examOpen([3, 3, 3])).toBe(false);
    // LFCS: 46 notes, all its questions in one.
    expect(examOpen([30, ...Array<number>(45).fill(0)])).toBe(false);
    expect(examOpen([])).toBe(false);
  });
});

describe("drawExam", () => {
  it("covers the whole path when it has more notes than questions to ask", () => {
    const all = items(Array<number>(40).fill(3));
    for (let s = 1; s < 30; s++) {
      const d = drawExam(all, 20, seeded(s));
      expect(d).toHaveLength(20);
      const at = d.map((it) => Number(it.slug.slice(1)));
      // One note in each pair of neighbours, in path order.
      expect(at.map((n) => Math.floor(n / 2))).toEqual(Array.from({ length: 20 }, (_, i) => i));
    }
  });
  it("takes one per note before a second one", () => {
    for (let s = 1; s < 30; s++) {
      const d = drawExam(items([10, 1, 10, 10, 10, 10]), 20, seeded(s));
      expect(d).toHaveLength(20);
      const n = perNote(d);
      expect(n.size).toBe(6);
      expect(n.get("n1")).toBe(1);
      for (const [k, v] of n) if (k !== "n1") expect([3, 4]).toContain(v);
      expect(new Set(d.map(itemKey)).size).toBe(20);
    }
  });
  it("asks everything when there are fewer questions than asked for", () => {
    const all = items([5, 0, 6]);
    expect(drawExam(all, 20, seeded(3))).toEqual(all);
  });
});

describe("marking", () => {
  const open: ExamItem = { slug: "a", id: "1", q: "", a: "" };
  const choice: ExamItem = { slug: "a", id: "2", q: "", a: "", choices: [{ t: "x", ok: false }, { t: "y", ok: true }] };
  it("marks a choice by itself and an open question by the reader", () => {
    const run = (answers: object, marks: object) => ({ answers, marks }) as never;
    expect(isRight(choice, run({ "a#2": { c: 1 } }, {}))).toBe(true);
    expect(isRight(choice, run({ "a#2": { c: 0 } }, { "a#2": true }))).toBe(false);
    expect(isRight(choice, run({}, {}))).toBe(false);
    expect(isRight(open, run({ "a#1": { t: "…" } }, {}))).toBe(false);
    expect(isRight(open, run({}, { "a#1": true }))).toBe(true);
  });
  it("passes at 80 %, and agrees with the mark it announces", () => {
    for (let total = 10; total <= 20; total++) {
      expect(passed(passMark(total), total)).toBe(true);
      expect(passed(passMark(total) - 1, total)).toBe(false);
    }
    expect(passMark(20)).toBe(16);
    expect(passed(0, 0)).toBe(false);
  });
  it("lists the notes to read again, most missed first", () => {
    expect(notesToReread([{ slug: "a" }, { slug: "b" }, { slug: "c" }, { slug: "b" }])).toEqual([
      { slug: "b", n: 2 },
      { slug: "a", n: 1 },
      { slug: "c", n: 1 },
    ]);
  });
});

describe("parseRun", () => {
  const run = { keys: ["a#1", "a#2"], phase: "ask", at: 1, answers: {}, marks: {} };
  it("picks up a test whose questions still exist", () => {
    expect(parseRun(JSON.stringify(run), () => true)).toEqual(run);
    expect(parseRun(JSON.stringify(run), (k) => k === "a#1")).toBeNull();
    expect(parseRun(JSON.stringify({ ...run, at: 2 }), () => true)).toBeNull();
    for (const bad of [null, "", "{", "[]", "{}"]) expect(parseRun(bad, () => true)).toBeNull();
  });
});

describe("records", () => {
  const r = (right: number, total = 20) => ({ right, total, name: "Analyse au lycée", family: "sciences" });
  it("keeps the best score and the first badge", () => {
    let all = addExam({}, "p", r(10), "2027-01-01");
    expect(all.p).toMatchObject({ n: 1, best: 10, of: 20 });
    expect(all.p.pass).toBeUndefined();
    all = addExam(all, "p", r(17), "2027-01-02");
    all = addExam(all, "p", r(5), "2027-01-03");
    expect(all.p).toMatchObject({ n: 3, best: 17, of: 20, last: "2027-01-03", pass: "2027-01-02" });
    expect(parseExams(JSON.stringify(all))).toEqual(all);
    expect(examBadges(all).map((b) => b.slug)).toEqual(["p"]);
  });
  it("drops what isn't a record", () => {
    const ok = { n: 1, best: 2, of: 10, last: "2027-01-01", name: "x" };
    expect(Object.keys(parseExams(JSON.stringify({ ok, a: null, b: { ...ok, best: 11 }, c: { ...ok, last: "x" }, d: { ...ok, n: 0 } })))).toEqual(["ok"]);
    expect(parseExams("nope")).toEqual({});
  });
  it("merges two devices the same way whichever comes first", () => {
    const a = addExam({}, "p", r(17), "2027-01-02");
    const b = addExam(addExam({}, "p", r(12), "2027-01-01"), "p", r(18), "2027-01-04");
    expect(mergeExams(a, b)).toEqual(mergeExams(b, a));
    expect(mergeExams(a, b).p).toMatchObject({ n: 2, best: 18, pass: "2027-01-02", last: "2027-01-04" });
    expect(mergeExams(a, a)).toEqual(a);
  });
});
