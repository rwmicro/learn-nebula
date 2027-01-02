import { describe, expect, it } from "vitest";
import { homeSlots, keptRest, type HomeKept } from "./home-kept";

const msg = {
  dash: {
    hiFirst: "Bienvenue au", hiFirstEm: "jardin",
    hiDay: "Belle journée au", hiDayEm: "jardin",
    hiEvening: "Belle soirée au", hiEveningEm: "jardin",
    weekNone: "Rien", weekOne: "1 jour", weekN: "{n} jours",
  },
};
// A Friday.
const at = (h: number) => new Date(2027, 0, 1, h);
const kept: HomeKept = {
  v: 1,
  lang: "fr",
  card: true,
  days: ["2026-12-27", "2026-12-28"],
  due: '<a class="dash-quiet-due" href="/cartes/">7 cartes à revoir ›</a>',
  rest: '<ul class="dash-mine"><li data-family="arts"><a href="/parcours/x/"><svg viewBox="0 0 1 1"><path d="M0 0"/></svg><b>Peinture</b></a></li></ul>',
};
const raw = (k: unknown, activity = "{}") => ({ reading: '{"a":{"t":1}}', activity, kept: k === null ? null : JSON.stringify(k) });

const cases = (fn: typeof homeSlots) => {
  const s = fn(raw(kept, '{"2026-12-30":{"r":0,"c":4}}'), msg, "fr", at(10));
  expect(s.hello).toContain("vendredi 1 janvier");
  expect(s.hello).toContain("Belle journée au <em>jardin</em>");
  // Monday (kept) and Wednesday (the activity log since); Sunday was last week.
  expect(s.quiet).toContain("2 jours");
  expect(s.quiet.match(/is-on/g)).toHaveLength(2);
  expect(s.quiet.match(/is-now/g)).toHaveLength(1);
  expect(s.quiet).toContain("7 cartes");
  expect(s.rest).toBe(kept.rest);
  expect(s.kept).toBe("card");
  // The greeting follows the hour and the history.
  expect(fn(raw(null), msg, "fr", at(19)).hello).toContain("soirée");
  expect(fn({ reading: null, activity: "{}", kept: null }, msg, "fr", at(19)).hello).toContain("Bienvenue");
  expect(fn(raw({ ...kept, card: false }), msg, "fr", at(10)).kept).toBe("welcome");
  // Nothing kept, another language, unreadable, no messages.
  for (const k of [null, { ...kept, lang: "en" }, { ...kept, v: 0 }]) expect(fn(raw(k), msg, "fr", at(10)).kept).toBe(null);
  expect(fn({ ...raw(null), kept: "{" }, msg, "fr", at(10))).toMatchObject({ rest: "", kept: null });
  expect(fn(raw(kept), null, "fr", at(10)).hello).toBe("");
  // Only the dashboard's own tags, and no handler.
  for (const bad of ["<script>x</script>", '<img src="x">', '<a onclick="x">y</a>', '<a href="javascript:x">y</a>', "<b\nonfocus=x>"])
    expect(fn(raw({ ...kept, rest: bad }), msg, "fr", at(10)).rest).toBe("");
};

describe("homeSlots", () => {
  it("writes the greeting, the week and the kept blocks", () => cases(homeSlots));
  it("works from its source, as the page inlines it", () => cases(new Function(`return (${homeSlots.toString()})`)() as typeof homeSlots));
});

describe("keptRest", () => {
  it("joins the blocks, cuts a long row, and drops ids", () => {
    const items = ["a", "b", "c"].map((x) => `<li>${x}</li>`);
    expect(
      keptRest([{ outerHTML: '<section aria-labelledby="h"><h2 id="h">T</h2></section>' }, { outerHTML: `<ul>${items.join("")}</ul>`, items }], 2),
    ).toBe("<section><h2>T</h2></section><ul><li>a</li><li>b</li></ul>");
  });
});
