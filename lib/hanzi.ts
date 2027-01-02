/**
 * /ecrire/: writing the Chinese characters of the vault by hand, stroke by
 * stroke. Pure (tested in hanzi.test.ts): which words a note gives with their
 * reading and meaning, what a wrong stroke was (out of order, backwards…),
 * how a character is graded, and the day's series. The strokes themselves
 * are drawn and matched by hanzi-writer (components/play/HanziPad.tsx).
 */

import { buildQueue, grade, newRoom, type Grade, type Progress } from "./srs";

export { HANZI_KEY } from "./hanzi-key";

export const HANZI_LANGS = ["zh", "tec", "hak"] as const;
export type HanziLang = (typeof HANZI_LANGS)[number];
export const isHanziLang = (v: unknown): v is HanziLang => (HANZI_LANGS as readonly unknown[]).includes(v);

/** Folder of Languages - Dialects → language. */
export const HANZI_FOLDER: Record<HanziLang, string> = { zh: "Mandarin", tec: "Teochew", hak: "Hakka-Khek" };

/** BCP 47 tag for `lang` attributes. */
export const HANZI_TAG: Record<HanziLang, string> = { zh: "zh", tec: "nan", hak: "hak" };

export function hanziLangOfPath(rawPath: string): HanziLang | null {
  const parts = rawPath.split("/");
  const i = parts.indexOf("Languages - Dialects");
  return (i >= 0 && parts.length > i + 2 && HANZI_LANGS.find((l) => HANZI_FOLDER[l] === parts[i + 1])) || null;
}

const HAN = "\\p{Script=Han}";
const HAN_RE = new RegExp(HAN, "u");
// Script=Han also covers 々 and 〇, which have no strokes to look up here.
const isHan = (c: string) => HAN_RE.test(c) && !/[々〇〡-〩]/u.test(c);

/** The characters of a text, each once, in order. */
export const hanOf = (s: string): string[] => [...new Set([...s].filter(isHan))];

/** File of a character's strokes, under /hanzi/ (scripts/build-hanzi.ts). */
export const strokesFile = (c: string) => `${c.codePointAt(0)!.toString(16)}.json`;

// ---------------------------------------------------------------------------
// The words of a note
// ---------------------------------------------------------------------------

export interface HanWord {
  w: string;
  /** Reading: pinyin, or the note's own romanisation. */
  r?: string;
  /** Meaning, as the note words it. */
  s?: string;
  /** The clip's path as written in the note. */
  a?: string;
}

const READING_H = /pinyin|prononc|pronunc|transcri|romani|lecture|^hakka\b|^teochew\b/i;
const SENSE_H = /^(?:sens|fran[cç]ais|english|anglais|traduction|signification|meaning|concept)\b/i;
const HAN_H = /caract|sinogram|hanzi|simplifi|traditionnel|character|chinese/i;
/** A column of another language, for comparison. */
const OTHER_H = /mandarin/i;
/** Pinyin's tone marks; IPA counts as a reading too. */
const TONES = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;
const IPA = /[⁰¹²³⁴⁵⁶⁷⁸⁹ŋɔəɛ]/;
/** Tone marks French doesn't write. */
const SURE_TONES = /[āáǎēěīíǐìōóǒòūúǔǖǘǚǜ]/i;
const FRENCH = /^(?:père|mère|frère|thé|café|où|là|à|clé|blé|pré|été|très|après|être)$/i;

/** "(nǐ hǎo)" is a reading, "(mère)" a meaning: pinyin has a tone mark and
 *  about one vowel group per character. */
function isPinyin(s: string, word: string): boolean {
  if (!TONES.test(s) || FRENCH.test(s.trim())) return false;
  const syl = s.match(/[aeiouü\u00e0-\u01dc]+/gi)?.length ?? 0;
  const n = [...word].length;
  return n === 1 ? syl === 1 : Math.abs(syl - n) <= 1 && (SURE_TONES.test(s) || syl === n);
}

const plain = (s: string) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[*`_]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim());

/** "khe · lai", "èr / liǎng" → its parts. */
const split = (s: string) => s.split(/\s*[·/]\s*/);

// A clip or a run of characters.
const TOKEN = new RegExp(`!\\[([^\\]]*)\\]\\(([^)]+)\\)|(${HAN}+)`, "gu");

interface Group extends HanWord {
  /** The bracket right after it. */
  note?: string;
}

/** The words of a cell or a line: runs of clips and characters that touch
 *  make one ("三" + "本" + "书"), with the bracket that follows. */
function groupsOf(text: string): Group[] {
  const s = text.replace(/\*\*/g, "");
  const out: (Group & { end: number; clips: number })[] = [];
  for (const m of s.matchAll(TOKEN)) {
    const w = [...(m[1] ?? m[3])].filter(isHan).join("");
    if (!w) continue;
    const end = m.index + m[0].length;
    const last = out.at(-1);
    if (last && last.end === m.index) {
      last.w += w;
      last.end = end;
      last.clips += 1;
      delete last.a;
    } else out.push({ w, ...(m[2] ? { a: m[2] } : {}), end, clips: 1 });
  }
  return out.map(({ end, clips: _, ...g }) => {
    void _;
    const b = s.slice(end).match(/^\s*\(([^()]*)\)/);
    return b && b[1].trim() && !HAN_RE.test(b[1]) ? { ...g, note: plain(b[1]) } : g;
  });
}

const tidy = (g: HanWord): HanWord => {
  const o: HanWord = { w: g.w };
  const r = g.r?.trim();
  const s = g.s?.trim();
  if (r && r.length <= 60 && !HAN_RE.test(r)) o.r = r;
  if (s && s.length <= 80 && !HAN_RE.test(s)) o.s = s;
  if (g.a) o.a = g.a;
  return o;
};

/** A word with its bracket read for what it is: toned syllables are a
 *  reading, anything else a meaning. */
function withNote({ note, ...g }: Group): HanWord {
  if (!note) return g;
  return isPinyin(note, g.w) || IPA.test(note) ? { ...g, r: note } : { ...g, s: note };
}

/** What a cell says before its one word: "na 拿", "onio (屙尿)", "pu thew /
 *  埔頭" are readings in a reading column; elsewhere only a bracket counts:
 *  "Hero (英雄)". */
function leadOf(head: string, cell: string): Pick<HanWord, "r" | "s"> {
  const at = cell.search(new RegExp(`!\\[|${HAN}`, "u"));
  const lead = plain(cell.slice(0, at));
  const text = lead.replace(/\s*[(/]\s*$/, "").trim();
  if (!text) return {};
  if (READING_H.test(head)) return { r: text };
  return lead.endsWith("(") ? { s: text } : {};
}

function rowWords(head: string[], row: string[]): HanWord[] {
  const main = row.findIndex((c, i) => HAN_RE.test(c) && !OTHER_H.test(head[i] ?? ""));
  if (main < 0) return [];
  const col = (re: RegExp) => row[head.findIndex((h, i) => re.test(h) && !HAN_H.test(h) && !HAN_RE.test(row[i] ?? ""))];
  const reading = plain(col(READING_H) ?? "");
  // No column named for the meaning: a row that opens on plain words
  // ("Town | pu thew / 埔頭") is about them.
  const opens = main > 0 && !HAN_RE.test(row[0]) && !READING_H.test(head[0] ?? "") ? row[0] : "";
  const sense = plain(col(SENSE_H) ?? opens);
  const out: HanWord[] = [];
  row.forEach((cell, i) => {
    if (!HAN_RE.test(cell) || OTHER_H.test(head[i] ?? "")) return;
    const groups = groupsOf(cell);
    // A cell that says more than its words ("Langue officielle (普通话)") isn't
    // what the row's other cells describe.
    const talks = /\p{Script=Latin}{3,}/u.test(plain(cell).replace(/\([^()]*\)/g, "")) && !READING_H.test(head[i] ?? "");
    const keyed = (i === main || HAN_H.test(head[i] ?? "")) && !talks;
    // As many parts on both sides pair off ("去 · 來" / "khe · lai"); one word
    // takes the whole cell; anything else is left unsaid rather than wrong.
    // Empty places count ("今日 · · 昨日"): they are kept by split().
    const places = split(cell.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\([^()]*\)/g, ""));
    const lead = groups.length === 1 ? leadOf(head[i] ?? "", cell) : {};
    const at = (v: string, k: number) => {
      if (!keyed || !v) return undefined;
      if (groups.length === 1 && (places.length === 1 || lead.r)) return v;
      const parts = split(v);
      if (parts.length !== places.length) return undefined;
      return parts[places.findIndex((p) => [...p].filter(isHan).join("") === groups[k].w)];
    };
    groups.forEach((g, k) => {
      const own = withNote(g);
      out.push({ ...own, r: own.r ?? lead.r ?? at(reading, k), s: own.s ?? at(sense, k) ?? lead.s });
    });
  });
  return out;
}

/** The note without what it quotes of another language, for a Teochew or a
 *  Hakka note: its "Mandarin" columns. */
function tablesOf(md: string) {
  const lines = md.replace(/```[\s\S]*?```/g, "").split("\n");
  const rows: { head: string[]; row: string[] }[] = [];
  const text: string[] = [];
  let head: string[] | null = null;
  lines.forEach((line, i) => {
    const isRow = /^\s*\|/.test(line);
    if (!isRow) {
      head = null;
      text.push(line);
      return;
    }
    if (/^\s*\|[\s:|-]+$/.test(line)) return;
    if (!head) {
      head = /^\s*\|[\s:|-]+$/.test(lines[i + 1] ?? "") ? cellsOf(line).map(plain) : [];
      if (head.length) return;
    }
    rows.push({ head, row: cellsOf(line) });
  });
  return { rows, text };
}

/** Every word a note writes in characters, with what it says of it. In a
 *  Teochew or a Hakka note, pinyin is Mandarin's: it is left out. */
export function wordsOf(md: string, lang: HanziLang = "zh"): HanWord[] {
  const { rows, text } = tablesOf(md);
  const out: HanWord[] = rows.flatMap(({ head, row }) => rowWords(head, row));
  // In the text, only a reading that touches its word counts: "(笔画 *bǐhuà*)",
  // "(潮州話, *tiochiu ue*)", "*Kiung hi* (恭喜)".
  const before = new RegExp(`\\*([^*]{1,40})\\*\\s*\\((${HAN}+)\\)`, "gu");
  const after = new RegExp(`(?:(${HAN}+)\\s+|\\((${HAN}+),\\s*)\\*([^*]{1,40})\\*`, "gu");
  for (const raw of text) {
    if (!HAN_RE.test(raw) || raw.startsWith("#")) continue;
    for (const g of groupsOf(raw)) out.push(withNote(g));
    const line = raw.replace(/\*\*/g, "");
    const pairs = [
      ...[...line.matchAll(before)].map((m) => [m[2], m[1]]),
      ...[...line.matchAll(after)].map((m) => [m[1] ?? m[2], m[3]]),
    ];
    for (const [w, r] of pairs) if (lang !== "zh" || isPinyin(r, w)) out.push({ w, r });
  }
  return out
    .filter((g) => g.w)
    .map((g) => (lang !== "zh" && g.r && TONES.test(g.r) ? { ...g, r: undefined } : g))
    .map(tidy);
}

const MAX_WORD = 6;

/** The word that presents each character: the one the notes say the most
 *  about, then the shortest (the character alone when it can be). */
export function bestWords(words: HanWord[]): Map<string, HanWord> {
  const score = (w: HanWord) => (w.r ? 0 : 20) + (w.s ? 0 : 20) + (w.a ? 0 : 1) + [...w.w].length * 3;
  const best = new Map<string, HanWord>();
  for (const w of words) {
    if (!w.r && !w.s && !w.a) continue;
    if ([...w.w].length > MAX_WORD) continue;
    for (const c of hanOf(w.w)) {
      const cur = best.get(c);
      if (!cur || score(w) < score(cur)) best.set(c, w);
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// The index the page loads (/hanzi-index.json, lib/node/hanzi.ts)
// ---------------------------------------------------------------------------

export interface HanziNote {
  slug: string;
  title: string;
  /** Its characters with strokes, in reading order. */
  c: string;
}
/** [word, reading, meaning, clip URL], "" when the notes don't say. */
export type WordTuple = [string, string, string, string];
export interface HanziLangData {
  /** Every character with strokes, the most used in the notes first. */
  c: string;
  words: Record<string, WordTuple>;
  notes: HanziNote[];
  /** Characters of the notes hanzi-writer has no strokes for. */
  missing: string;
}
export type HanziIndex = Record<HanziLang, HanziLangData>;

// ---------------------------------------------------------------------------
// A wrong stroke, explained
// ---------------------------------------------------------------------------

export type Pt = { x: number; y: number };
/** hanzi-writer's medians: the middle line of each stroke, y upwards, in a
 *  square of about 1000. */
export type Median = [number, number][];

const SAMPLES = 16;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function lengthOf(p: Pt[]): number {
  let n = 0;
  for (let i = 1; i < p.length; i++) n += dist(p[i - 1], p[i]);
  return n;
}

/** `SAMPLES` points evenly spaced along a line. */
function resample(p: Pt[]): Pt[] {
  const total = lengthOf(p);
  if (!total) return Array.from({ length: SAMPLES }, () => p[0]);
  const out: Pt[] = [];
  let seg = 1;
  let done = 0;
  for (let k = 0; k < SAMPLES; k++) {
    const want = (total * k) / (SAMPLES - 1);
    while (seg < p.length - 1 && done + dist(p[seg - 1], p[seg]) < want) done += dist(p[seg - 1], p[seg++]);
    const d = dist(p[seg - 1], p[seg]) || 1;
    const f = Math.min(1, Math.max(0, (want - done) / d));
    out.push({ x: p[seg - 1].x + (p[seg].x - p[seg - 1].x) * f, y: p[seg - 1].y + (p[seg].y - p[seg - 1].y) * f });
  }
  return out;
}

const gap = (a: Pt[], b: Pt[]) => a.reduce((n, p, i) => n + dist(p, b[i]), 0) / a.length;
const toPts = (m: Median): Pt[] => m.map(([x, y]) => ({ x, y }));

/** Mean gap (in the 1000-wide square) under which a line is that stroke. */
const SAME = 130;

export type Direction = "right" | "down" | "downLeft" | "downRight" | "up";

/** Where a stroke heads, from its first point to its last; a hooked or bent
 *  one is told by its first leg, which is what the hand starts with. */
export function directionOf(m: Median): Direction {
  const p = toPts(m);
  const total = lengthOf(p);
  // The leg until the line has turned by more than 60°.
  let end = p.length - 1;
  const a0 = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
  let run = 0;
  for (let i = 1; i < p.length; i++) {
    const a = Math.atan2(p[i].y - p[i - 1].y, p[i].x - p[i - 1].x);
    const turn = Math.abs(Math.atan2(Math.sin(a - a0), Math.cos(a - a0)));
    if (turn > Math.PI / 3 && run > total * 0.25) {
      end = i - 1;
      break;
    }
    run += dist(p[i - 1], p[i]);
  }
  const dx = p[end].x - p[0].x;
  const dy = p[end].y - p[0].y;
  if (dy > 0 && dy > Math.abs(dx) * 0.35) return "up";
  if (Math.abs(dx) > Math.abs(dy) * 2.2) return "right";
  if (Math.abs(dy) > Math.abs(dx) * 2.8) return "down";
  return dx < 0 ? "downLeft" : "downRight";
}

export type Mistake =
  /** The stroke drawn is another one, number `n` (from 1), due later. */
  | { why: "later"; n: number }
  /** Already on the page. */
  | { why: "done"; n: number }
  | { why: "backwards"; dir: Direction }
  | { why: "short" }
  | { why: "shape" };

/** What was wrong with a stroke hanzi-writer refused: `points` as drawn, in
 *  the medians' space; `at`, the stroke expected (from 0). */
export function explainMistake(points: Pt[], medians: Median[], at: number): Mistake {
  const expected = toPts(medians[at]);
  if (points.length < 2) return { why: "short" };
  const drawn = resample(points);
  const back = [...drawn].reverse();
  const own = gap(drawn, resample(expected));
  const ownBack = gap(back, resample(expected));
  let best = { i: at, d: Infinity };
  medians.forEach((m, i) => {
    if (i === at) return;
    const s = resample(toPts(m));
    // Another stroke, whichever way it was drawn: its place is what counts.
    const d = Math.min(gap(drawn, s), gap(back, s));
    if (d < best.d) best = { i, d };
  });
  const mine = Math.min(own, ownBack);
  if (best.d < SAME && best.d < mine * 0.7) return best.i > at ? { why: "later", n: best.i + 1 } : { why: "done", n: best.i + 1 };
  if (ownBack < SAME && ownBack < own * 0.7) return { why: "backwards", dir: directionOf(medians[at]) };
  if (lengthOf(points) < lengthOf(expected) * 0.5) return { why: "short" };
  return { why: "shape" };
}

// ---------------------------------------------------------------------------
// Grades and series
// ---------------------------------------------------------------------------

/** How a character written from memory went: `missed` strokes (each counted
 *  once however many tries), `helped` when the model or a hint was shown. */
export function gradeOf(strokes: number, missed: number, helped: boolean): Grade {
  if (missed === 0) return helped ? "hard" : "good";
  // One slip on a long character is not a forgotten character.
  return missed <= Math.max(1, Math.floor(strokes / 6)) ? "hard" : "again";
}

export const SERIES_LEN = 10;
/** New characters a day: each asks for two drawings. */
export const NEW_HANZI = 10;

/** The next series: what is due, then new ones, `SERIES_LEN` at most. Past
 *  the day's new characters, a reader who asks for more still gets some. */
export function series(chars: string[], p: Progress, today: string): string[] {
  const q = buildQueue(chars, p, today, NEW_HANZI).map((i) => chars[i]);
  if (q.length) return q.slice(0, SERIES_LEN);
  return chars.filter((c) => !p.cards[c]).slice(0, SERIES_LEN);
}

export interface SetCount {
  due: number;
  fresh: number;
  known: number;
  total: number;
}
export function countSet(chars: string[], p: Progress, today: string): SetCount {
  let due = 0;
  let known = 0;
  for (const c of chars) {
    const s = p.cards[c];
    if (!s) continue;
    if (s.due <= today) due++;
    else known++;
  }
  const unseen = chars.length - due - known;
  return { due, known, total: chars.length, fresh: Math.min(unseen, newRoom(p, today, NEW_HANZI)) };
}

export const recordHanzi = (p: Progress, c: string, g: Grade, today: string): Progress => grade(p, c, g, today);
