import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import fr from "../messages/fr.json";
import { agenda, branchesOf, countLines, dayLines, drillOf, gamesIn, lineById, OPENING_SET, openingOfLine, siblingLine, stepDays } from "./chess-openings";
import { START } from "./chess-play";
import { LINE_STEPS, lineStatus, mergeLines, parseLines, playLine, setOpening, type GameRecord } from "./chess-records";

const empty = parseLines(null);
const day = "2026-12-30";

describe("the openings", () => {
  it("every line is legal, ends on the reader's move and has its idea written", () => {
    const ids = new Set<string>();
    for (const o of OPENING_SET)
      for (const l of o.lines) {
        expect(ids.has(l.id)).toBe(false);
        ids.add(l.id);
        const d = drillOf(o, l);
        const c = new Chess(d.fen);
        expect(c.turn()).toBe(o.side);
        for (const u of d.line) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        expect(c.turn()).not.toBe(o.side);
        expect((fr.chessOpen as Record<string, string>)[`l_${l.id}`], l.id).toBeTruthy();
        // Notation as chess.js writes it, or sibling lines would not match.
        const w = new Chess();
        for (const s of `${o.sans} ${l.sans}`.split(" ")) expect(w.move(s).san).toBe(s);
      }
  });
  it("tells another variation from a mistake", () => {
    const l = lineById("it-two")!;
    const o = openingOfLine(l.id)!;
    const upto = drillOf(o, l).sans.slice(0, 6);
    expect(siblingLine(o, l, upto, "Ng5")?.id).toBe("it-knight");
    expect(siblingLine(o, l, upto, "h4")).toBeNull();
  });
  it("orders the replies by how often they are played", () => {
    const o = OPENING_SET[0];
    const b = branchesOf(o, { italian: { share: { Bc5: 40, Nf6: 30, d6: 20 }, games: 10 } });
    expect(b[0]).toMatchObject({ san: "Bc5", pct: 40 });
    expect(b.at(-1)).toMatchObject({ san: "d6", lines: [] });
    expect(branchesOf(o, {}).every((x) => x.pct === null && x.lines.length)).toBe(true);
  });
  it("counts the games played in one, from its side", () => {
    const g = (over: Partial<GameRecord>) => ({ color: "w", start: START, sans: "e4 e5 Nf3 Nc6 Bc4 Bc5".split(" "), score: 1, ...over }) as GameRecord;
    expect(gamesIn(OPENING_SET[0], [g({}), g({ score: 0 }), g({ color: "b" }), g({ sans: ["d4"] })])).toEqual({ won: 1, all: 2 });
  });
});

describe("the calendar", () => {
  const on = setOpening(empty, "italian", true, 1);
  it("starts with two new lines, and nothing outside the repertoire", () => {
    expect(dayLines(empty, day)).toEqual([]);
    expect(dayLines(on, day)).toEqual(["it-pianissimo", "it-evans"]);
  });
  it("spaces a line that is found, brings a missed one back tomorrow", () => {
    let l = playLine(on, "it-evans", true, day, 2);
    expect(l.lines["it-evans"]).toMatchObject({ s: 1, due: "2026-12-31" });
    expect(lineStatus(l, "it-evans", day)).toBe("known");
    expect(lineStatus(l, "it-evans", "2026-12-31")).toBe("due");
    l = playLine(l, "it-evans", true, "2026-12-31", 3);
    expect(l.lines["it-evans"].due).toBe("2027-01-03");
    l = playLine(l, "it-evans", false, "2027-01-03", 4);
    expect(l.lines["it-evans"]).toMatchObject({ s: 0, due: "2027-01-04" });
    // Not asked again the same day.
    expect(dayLines(l, "2027-01-03")).not.toContain("it-evans");
    expect(dayLines(l, "2027-01-04")[0]).toBe("it-evans");
    expect(stepDays(0)).toBe(LINE_STEPS[0]);
    expect(stepDays(99)).toBe(LINE_STEPS.at(-1));
  });
  it("counts and plans the week, the overdue today", () => {
    const l = playLine(playLine(on, "it-evans", true, "2026-12-01", 2), "it-two", true, day, 3);
    expect(countLines(OPENING_SET[0], l, day)).toEqual({ known: 2, due: 1, all: 5 });
    expect(agenda(l, [day, "2026-12-31"])).toEqual([1, 1]);
  });
  it("merges both devices, the latest of each line", () => {
    const a = playLine(on, "it-evans", true, day, 10);
    const b = playLine(playLine(empty, "it-evans", false, day, 5), "it-two", true, day, 6);
    const m = mergeLines(a, b);
    expect(m.lines["it-evans"].s).toBe(1);
    expect(m.lines["it-two"].s).toBe(1);
    expect(mergeLines(b, a)).toEqual(m);
    expect(parseLines(JSON.stringify(m))).toEqual(m);
    expect(parseLines('{"v":1,"on":{"<b>":{"on":true}},"lines":{"x":{"due":"demain"}}}')).toEqual(empty);
  });
});
