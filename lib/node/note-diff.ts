// What really changed between two versions of a note, section by section, for
// "Modifiée depuis ta lecture" (lib/note-changes.ts). Works on the Markdown
// of pensine's history (scripts/build-note-changes.ts). Words only: layout,
// links' targets, audio clips, frontmatter and a fixed typo are not a reason
// to read a note again; a corrected figure or date is.

import type { ChangeStep } from "../note-changes";

export interface Section {
  /** Heading as plain text; "" for what precedes the first section. */
  title: string;
  words: string[];
}

/** Markdown inline markup → what the reader sees. */
function plain(md: string): string {
  return md
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-zA-Z][^<>]*>/g, " ")
    .replace(/\{#[^}]*\}/g, " ");
}

/** Han, kana and Thai have no spaces: one character, one word. */
const WORD =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{M}\p{N}]+/gu;

export function wordsOf(md: string): string[] {
  const text = plain(md)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/^[ \t>]*\d+[.)][ \t]/gm, " ")
    // "25 000" and "25000" are the same number.
    .replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, "$1");
  return text.match(WORD) ?? [];
}

/** Title for the eye: markup and a hand-typed number dropped. */
function titleOf(raw: string): string {
  return plain(raw)
    .replace(/[*_`~]|==/g, "")
    .replace(/^\s*(?:\d+(?:\.\d+)+\.?|\d+[.)]|[IVXLC]+[.)])\s+(?=\S)/, "")
    .replace(/\s+#+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The note cut at its sections: `##`, or `###` where there is no `##`
 *  (rehypeOutline lifts those). The first entry is the introduction. */
export function splitSections(md: string): Section[] {
  const body = md.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "");
  let fence = "";
  const lines = body.split(/\r?\n/).map((text) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    const inside = fence !== "";
    if (f && !fence) fence = f;
    else if (f && f[0] === fence[0] && f.length >= fence.length) fence = "";
    const h = inside || f ? null : /^ {0,3}(#{2,3})[ \t]+(.*)$/.exec(text);
    return { text, level: h ? h[1].length : 0, title: h ? h[2] : "" };
  });
  const level = lines.some((l) => l.level === 2) ? 2 : 3;
  const out: { title: string; md: string[] }[] = [{ title: "", md: [] }];
  for (const l of lines) {
    if (l.level === level) out.push({ title: titleOf(l.title), md: [] });
    else out[out.length - 1].md.push(l.text);
  }
  return out.map((s) => ({ title: s.title, words: wordsOf(s.md.join("\n")) }));
}

function tally(words: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
}

/** Words of `a` missing from `b`, with repeats. */
function missing(a: string[], b: string[]): string[] {
  const left = tally(b);
  return a.filter((w) => {
    const n = left.get(w) ?? 0;
    if (n) left.set(w, n - 1);
    return !n;
  });
}

/** The same word, a letter or an accent aside ("parcour" → "parcours"). */
function sameButTypo(a: string, b: string): boolean {
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 4) return false;
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
  const [s, l] = [fold(a), fold(b)].sort((x, y) => x.length - y.length);
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.slice(s.length === l.length ? i + 1 : i) === l.slice(i + 1);
}

/** Worth telling a reader: a figure that changed, or two words or more once
 *  the typos are set aside. */
export function wordsChanged(before: string[], after: string[]): boolean {
  const gone = missing(before, after);
  const come = missing(after, before);
  const rest = come.filter((w) => {
    const i = gone.findIndex((g) => sameButTypo(g, w));
    if (i >= 0) gone.splice(i, 1);
    return i < 0;
  });
  const all = [...gone, ...rest];
  return all.length >= 2 || all.some((w) => /\d/.test(w));
}

/** Share of words two sections have in common (Dice). */
function likeness(a: string[], b: string[]): number {
  const total = a.length + b.length;
  return total ? (2 * (a.length - missing(a, b).length)) / total : 0;
}

/** Sections of `after` that changed since `before`, by their number. A
 *  renamed section is compared with its old self; a removed one is not
 *  listed, there is nothing left to read. */
export function diffSections(
  before: Section[],
  after: Section[],
): { changed: number[]; added: number[] } {
  const key = (s: Section) => s.title.toLowerCase();
  const free = new Set(before.keys());
  const pair = new Map<number, number>();
  after.forEach((s, i) => {
    const j = i === 0 ? 0 : [...free].find((k) => k > 0 && key(before[k]) === key(s));
    if (j == null) return;
    pair.set(i, j);
    free.delete(j);
  });
  after.forEach((s, i) => {
    if (pair.has(i)) return;
    let best = -1;
    let score = 0.5;
    for (const k of free) {
      const l = likeness(before[k].words, s.words);
      if (l > score) [best, score] = [k, l];
    }
    if (best < 0) return;
    pair.set(i, best);
    free.delete(best);
  });
  const changed: number[] = [];
  const added: number[] = [];
  after.forEach((s, i) => {
    const j = pair.get(i);
    if (j == null) {
      if (s.words.length >= 2) added.push(i);
    } else if (wordsChanged(before[j].words, s.words)) changed.push(i);
  });
  return { changed, added };
}

export interface NoteChanges {
  /** Reads older than this are left alone (see changesOf). */
  from: number;
  steps: ChangeStep[];
  /** Section titles of the current version, [0] being the introduction. */
  titles: string[];
}

/**
 * The whole history of a note against its current version. `revisions`:
 * oldest first, each with the time it went in. Someone who read revision i
 * gets the difference between it and today's text, so a passage edited three
 * times counts once and one put back as it was counts for nothing. Null when
 * no version differs.
 */
export function changesOf(revisions: { t: number; md: string }[]): NoteChanges | null {
  const last = revisions.at(-1);
  if (!last) return null;
  const now = splitSections(last.md);
  const steps: ChangeStep[] = [];
  let from = 0;
  // End of the latest stretch whose text is already today's.
  let same = 0;
  for (let i = 0; i < revisions.length - 1; i++) {
    const until = revisions[i + 1].t;
    const d = diffSections(splitSections(revisions[i].md), now);
    if (!d.changed.length && !d.added.length) {
      same = until;
      continue;
    }
    // An edit made then undone between two that differ: the index holds one
    // range per note, the latest.
    if (same > from && steps.length) steps.length = 0;
    if (same > from) from = same;
    const prev = steps.at(-1);
    if (prev && String([prev.changed, "", prev.added]) === String([d.changed, "", d.added]))
      prev.until = until;
    else steps.push({ until, ...d });
  }
  return steps.length ? { from, steps, titles: now.map((s) => s.title) } : null;
}
