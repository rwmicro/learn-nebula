// The final test of a reading path (/parcours/<slug>/test/): a score of
// questions drawn from the whole path, answered with no help, then marked.
// Pure part: which paths have enough questions, the draw, the marking, and
// the record kept per path (localStorage `gkPathExam`, synced through
// lib/progress-transfer.ts). The page is components/paths/PathExam.tsx.

import type { QuizChoice } from "./note-quiz";

/** Questions in a test, fewer when the path doesn't hold that many. */
export const EXAM_SIZE = 20;
/** Under this many questions in the whole path, there is no test. */
export const MIN_QUESTIONS = 10;
/** Nor when fewer than this share of its notes carry a question: the score
 *  would say nothing about the path. */
export const MIN_COVERAGE = 0.25;
/** Share of right answers that earns the path's badge. */
export const PASS = 0.8;

export interface ExamItem {
  slug: string;
  id: string;
  q: string;
  a: string;
  /** Multiple choice: marked by itself. Without, the reader marks it. */
  choices?: QuizChoice[];
}

export const itemKey = (it: Pick<ExamItem, "slug" | "id">) => `${it.slug}#${it.id}`;

/** Does a path have enough questions for a test? `perNote`: how many each of
 *  its notes carries. */
export function examOpen(perNote: readonly number[]): boolean {
  const total = perNote.reduce((a, b) => a + b, 0);
  const withSome = perNote.filter((n) => n > 0).length;
  return total >= MIN_QUESTIONS && withSome >= perNote.length * MIN_COVERAGE;
}

export const examSize = (questions: number) => Math.min(EXAM_SIZE, questions);

function shuffled<T>(list: readonly T[], rnd: () => number): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Draw a test from a path's questions (given in path order). With more notes
 * than questions to ask, the path is cut into as many equal stretches and one
 * note picked in each, so the end counts as much as the beginning; with
 * fewer, every note gives one, then a second… The draw keeps the path's order.
 */
export function drawExam<T extends ExamItem>(items: readonly T[], size = EXAM_SIZE, rnd: () => number = Math.random): T[] {
  const byNote = new Map<string, T[]>();
  for (const it of items) byNote.set(it.slug, [...(byNote.get(it.slug) ?? []), it]);
  const notes = [...byNote.values()].map((l) => shuffled(l, rnd));
  const picked = new Set<T>();
  if (notes.length > size) {
    for (let k = 0; k < size; k++) {
      const from = Math.floor((k * notes.length) / size);
      const to = Math.floor(((k + 1) * notes.length) / size);
      picked.add(notes[from + Math.floor(rnd() * (to - from))][0]);
    }
  } else {
    for (let round = 0; picked.size < Math.min(size, items.length); round++)
      // The last round may not reach every note: a random few get it.
      for (const l of shuffled(notes, rnd)) if (l[round] && picked.size < size) picked.add(l[round]);
  }
  return items.filter((it) => picked.has(it));
}

// --- a test under way -------------------------------------------------------

export interface ExamAnswer {
  /** What the reader wrote. */
  t?: string;
  /** Index of the choice they picked. */
  c?: number;
}

/** A test under way, kept in sessionStorage so a reload loses nothing. */
export interface ExamRun {
  /** itemKey of each question, in order. */
  keys: string[];
  phase: "ask" | "mark";
  /** Question shown (ask), or index among the ones to mark (mark). */
  at: number;
  answers: Record<string, ExamAnswer>;
  /** The reader's own marks on the open questions. */
  marks: Record<string, boolean>;
}

/** A stored run, or null when it can't go on (the questions changed). */
export function parseRun(raw: string | null, known: (key: string) => boolean): ExamRun | null {
  try {
    const r = JSON.parse(raw ?? "null") as ExamRun | null;
    if (!r || !Array.isArray(r.keys) || !r.keys.length || !r.keys.every((k) => typeof k === "string" && known(k))) return null;
    if (r.phase !== "ask" && r.phase !== "mark") return null;
    if (!Number.isInteger(r.at) || r.at < 0 || r.at >= r.keys.length) return null;
    if (!r.answers || typeof r.answers !== "object" || !r.marks || typeof r.marks !== "object") return null;
    return r;
  } catch {
    return null;
  }
}

/** Was the question answered right? A choice by its own mark, else the
 *  reader's; no answer and no mark count as wrong. */
export function isRight(it: ExamItem, run: Pick<ExamRun, "answers" | "marks">): boolean {
  const k = itemKey(it);
  if (!it.choices) return run.marks[k] === true;
  const c = run.answers[k]?.c;
  return c !== undefined && !!it.choices[c]?.ok;
}

export const passed = (right: number, total: number) => total > 0 && right / total >= PASS;

/** Right answers needed out of `total`. */
export const passMark = (total: number) => Math.ceil(total * PASS);

/** The notes of the missed questions, the most missed first, then in path
 *  order. */
export function notesToReread(missed: readonly Pick<ExamItem, "slug">[]): { slug: string; n: number }[] {
  const n = new Map<string, number>();
  for (const it of missed) n.set(it.slug, (n.get(it.slug) ?? 0) + 1);
  return [...n].map(([slug, count]) => ({ slug, n: count })).sort((a, b) => b.n - a.n);
}

// --- the record per path ------------------------------------------------------

export const EXAM_KEY = "gkPathExam";

export interface ExamRecord {
  /** Tests finished. */
  n: number;
  /** Best score, right answers out of questions. */
  best: number;
  of: number;
  /** Day of the last test, "YYYY-MM-DD". */
  last: string;
  /** Day the badge was earned, if it was. */
  pass?: string;
  /** The path's name in the vault and its colour family, for the badge. */
  name: string;
  family?: string;
}
export type ExamRecords = Record<string, ExamRecord>;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const count = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;

export function parseExams(raw: string | null): ExamRecords {
  const out: ExamRecords = {};
  let data: unknown;
  try {
    data = JSON.parse(raw ?? "null");
  } catch {
    return out;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return out;
  for (const [slug, v] of Object.entries(data as Record<string, unknown>)) {
    const r = v as Partial<ExamRecord> | null;
    if (!slug || !r || typeof r !== "object") continue;
    if (!count(r.n, 1e6) || !r.n || !count(r.of, 1000) || !r.of || !count(r.best, r.of)) continue;
    if (typeof r.last !== "string" || !DAY_RE.test(r.last)) continue;
    out[slug] = {
      n: r.n,
      best: r.best!,
      of: r.of,
      last: r.last,
      ...(typeof r.pass === "string" && DAY_RE.test(r.pass) ? { pass: r.pass } : {}),
      name: typeof r.name === "string" && r.name ? r.name.slice(0, 200) : slug,
      ...(typeof r.family === "string" && /^[a-z]{1,20}$/.test(r.family) ? { family: r.family } : {}),
    };
  }
  return out;
}

const better = (a: ExamRecord, b: ExamRecord) => (b.best * a.of > a.best * b.of ? b : a);

/** One more test finished. */
export function addExam(
  all: ExamRecords,
  slug: string,
  r: { right: number; total: number; name: string; family?: string | null },
  day: string,
): ExamRecords {
  const prev = all[slug];
  const now: ExamRecord = {
    n: (prev?.n ?? 0) + 1,
    best: r.right,
    of: r.total,
    last: day,
    name: r.name,
    ...(r.family ? { family: r.family } : {}),
  };
  const top = prev ? better(prev, now) : now;
  const pass = prev?.pass ?? (passed(r.right, r.total) ? day : undefined);
  return { ...all, [slug]: { ...now, best: top.best, of: top.of, ...(pass ? { pass } : {}) } };
}

/** Two devices' records: the best score, the first day it was passed, the
 *  most tests (a sum would count the synced ones twice). */
export function mergeExams(a: ExamRecords, b: ExamRecords): ExamRecords {
  const out = { ...a };
  for (const [slug, y] of Object.entries(b)) {
    const x = a[slug];
    if (!x) {
      out[slug] = y;
      continue;
    }
    const top = better(x, y);
    const late = y.last > x.last ? y : x;
    const pass = [x.pass, y.pass].filter((d): d is string => !!d).sort()[0];
    const { pass: _, ...rest } = late;
    out[slug] = { ...rest, n: Math.max(x.n, y.n), best: top.best, of: top.of, ...(pass ? { pass } : {}) };
  }
  return out;
}

export function loadExams(): ExamRecords {
  try {
    return parseExams(localStorage.getItem(EXAM_KEY));
  } catch {
    return {};
  }
}

/** The badges earned, the latest first. */
export function examBadges(all: ExamRecords): (ExamRecord & { slug: string })[] {
  return Object.entries(all)
    .filter(([, r]) => r.pass)
    .map(([slug, r]) => ({ slug, ...r }))
    .sort((a, b) => (a.pass! < b.pass! ? 1 : a.pass! > b.pass! ? -1 : 0));
}

/** A cup: the badge of a passed path, here and in "Jalons". */
export const EXAM_ICON = "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M9.5 18h5";
