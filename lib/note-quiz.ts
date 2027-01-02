/**
 * Note questions (`> [!quiz]` callouts, lib/node/markdown/callouts.ts) saved for spaced
 * repetition — pure, React-free, shared by public/js/quiz.js (note pages) and
 * components/note/NoteReview.tsx (/cartes/revision/).
 *
 * Same scheduler and same stored shape as the Anki decks (lib/srs.ts,
 * `srs:<deck-slug>` in localStorage, read by components/review/Flashcards.tsx), one
 * entry per note under its own namespace — `srs:note:<note-slug>` — so a note
 * question can never collide with a deck card id. On top of the deck
 * `Progress` the entry keeps each saved question's content (`items`): the
 * review page works from storage alone, without fetching the notes.
 *
 * Only questions the reader explicitly added are stored. A card with no
 * scheduling state yet (added without a self-grade) is due right away.
 */
import {
  dayKey,
  emptyProgress,
  grade as gradeCard,
  parseProgress,
  type CardState,
  type Grade,
  type Progress,
} from "./srs";

export const NOTE_PREFIX = "srs:note:";

/** What makes a chess card playable (components/review/ChessCard.tsx): the
 *  reader answers on the board. `q` and `a` stay full pictures of it, for the
 *  lists and for cards made before this existed. */
export interface ChessTask {
  /** Position to play from; its side to move is the reader's. */
  fen: string;
  /** Moves to find, in UCI: the reader's, the reply, the reader's… */
  line: string[];
  /** The opponent's last move (UCI), shown on the board. */
  last?: string;
  /** The move the reader had played in their game (SAN). */
  had?: string;
  /** Day of that game, "YYYY-MM-DD". */
  day?: string;
  /** Tactical motif, for a card made from a problem (lib/chess-train.ts). */
  motif?: string;
}

export interface NoteQuestion {
  /** Question and answer as rendered HTML (from the note's own page). */
  q: string;
  a: string;
  /** Note page URL (pathname) and title, for the "back to the note" link. */
  url: string;
  title: string;
  /** Day it was added, "YYYY-MM-DD". */
  added: string;
  chess?: ChessTask;
}

export interface NoteDeck extends Progress {
  items: Record<string, NoteQuestion>;
  /** Question id → last day it was answered correctly ("YYYY-MM-DD"): a
   *  "Je savais" on the note page, a good/easy grade in a review. Kept for
   *  every question, saved or not — it is what "maîtrisée" (lib/client/path-study.ts)
   *  is derived from. Optional: entries written before it existed have none,
   *  and fall back on their scheduling state (see answeredCorrectly). */
  ok?: Record<string, string>;
}

/** Longest stored HTML per side — a runaway answer shouldn't eat the quota. */
export const MAX_HTML = 20_000;

export const noteKey = (slug: string) => `${NOTE_PREFIX}${slug}`;

/** "/posts/a/b/" → "a/b" (decoded); null off a note page. */
export function noteSlugFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/posts\/(.+?)\/?$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export function emptyNoteDeck(): NoteDeck {
  return { ...emptyProgress(), items: {}, ok: {} };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const FEN_RE = /^[1-8pnbrqkPNBRQK/]{15,71} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36])(?: \d{1,3} \d{1,4})?$/;
const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** A stored chess task, or undefined when it can't be played. */
export function parseChessTask(x: unknown): ChessTask | undefined {
  const o = x as Partial<ChessTask> | null | undefined;
  if (!o || typeof o !== "object" || typeof o.fen !== "string" || !FEN_RE.test(o.fen)) return undefined;
  if (!Array.isArray(o.line) || !o.line.length || o.line.length > 20) return undefined;
  if (!o.line.every((m) => typeof m === "string" && UCI_RE.test(m))) return undefined;
  return {
    fen: o.fen,
    line: [...o.line],
    ...(typeof o.last === "string" && UCI_RE.test(o.last) ? { last: o.last } : {}),
    ...(typeof o.had === "string" ? { had: o.had.slice(0, 10) } : {}),
    ...(typeof o.day === "string" && DAY_RE.test(o.day) ? { day: o.day } : {}),
    ...(typeof o.motif === "string" ? { motif: o.motif.slice(0, 24) } : {}),
  };
}

function validItem(x: unknown): x is NoteQuestion {
  const o = x as NoteQuestion;
  return (
    !!o &&
    typeof o.q === "string" &&
    typeof o.a === "string" &&
    typeof o.url === "string" &&
    /^\/(?!\/)/.test(o.url) &&
    typeof o.title === "string"
  );
}

/** Parse a stored note entry, dropping anything malformed. Scheduling state
 *  is kept only for questions that are still saved. */
export function parseNoteDeck(raw: string | null): NoteDeck {
  const p = parseProgress(raw);
  const items: Record<string, NoteQuestion> = {};
  const ok: Record<string, string> = {};
  try {
    const obj = raw ? (JSON.parse(raw) as { items?: unknown; ok?: unknown }) : null;
    if (obj && obj.ok && typeof obj.ok === "object" && !Array.isArray(obj.ok)) {
      for (const [id, day] of Object.entries(obj.ok as Record<string, unknown>))
        if (id && typeof day === "string" && DAY_RE.test(day)) ok[id] = day;
    }
    if (obj && obj.items && typeof obj.items === "object") {
      for (const [id, it] of Object.entries(obj.items as Record<string, unknown>)) {
        if (validItem(it)) {
          const chess = parseChessTask(it.chess);
          items[id] = {
            q: it.q,
            a: it.a,
            url: it.url,
            title: it.title,
            added: typeof it.added === "string" ? it.added : "",
            ...(chess ? { chess } : {}),
          };
        }
      }
    }
  } catch {
    /* parseProgress already fell back to empty */
  }
  const cards: Record<string, CardState> = {};
  for (const id of Object.keys(items)) if (p.cards[id]) cards[id] = p.cards[id];
  return { ...p, cards, items, ok };
}

/** Save `item` as `id`; `g` (the reader's self-grade, if any) schedules it. */
export function addQuestion(
  deck: NoteDeck,
  id: string,
  item: Omit<NoteQuestion, "added">,
  g: Grade | null,
  today: string = dayKey(),
): NoteDeck {
  const clean: NoteQuestion = {
    ...item,
    q: item.q.slice(0, MAX_HTML),
    a: item.a.slice(0, MAX_HTML),
    added: deck.items[id]?.added || today,
  };
  const next: NoteDeck = { ...deck, items: { ...deck.items, [id]: clean } };
  return g ? gradeQuestion(next, id, g, today) : next;
}

export function removeQuestion(deck: NoteDeck, id: string): NoteDeck {
  const items = { ...deck.items };
  const cards = { ...deck.cards };
  delete items[id];
  delete cards[id];
  return { ...deck, items, cards };
}

/** Grade a saved question (no-op for one that isn't saved). */
export function gradeQuestion(
  deck: NoteDeck,
  id: string,
  g: Grade,
  today: string = dayKey(),
): NoteDeck {
  if (!deck.items[id]) return deck;
  const graded = { ...gradeCard(deck, id, g, today), items: deck.items, ok: deck.ok ?? {} };
  return isCorrect(g) ? recordCorrect(graded, id, today) : graded;
}

/** A grade that counts as a correct answer for mastery: good or easy (the
 *  note page's "Je savais" is good). */
export const isCorrect = (g: Grade) => g === "good" || g === "easy";

/** Remember that question `id` was answered correctly on `today` — saved in
 *  the reviews or not. */
export function recordCorrect(deck: NoteDeck, id: string, today: string = dayKey()): NoteDeck {
  return { ...deck, ok: { ...deck.ok, [id]: today } };
}

/** Has question `id` ever been answered correctly? Entries from before `ok`
 *  existed: a saved card with a success streak (reps > 0) counts. */
export function answeredCorrectly(deck: NoteDeck | null | undefined, id: string): boolean {
  if (!deck) return false;
  if (deck.ok?.[id]) return true;
  return (deck.cards[id]?.reps ?? 0) > 0;
}

/** Every one of `ids` (a note's questions) answered correctly at least once;
 *  false for a note with no question. */
export function allAnsweredCorrectly(deck: NoteDeck | null | undefined, ids: readonly string[]): boolean {
  return ids.length > 0 && ids.every((id) => answeredCorrectly(deck, id));
}

/** The note page's two self-grade buttons, on the deck's four-grade scale. */
export const SELF_GRADE: Record<"knew" | "notYet", Grade> = {
  knew: "good",
  notYet: "again",
};

export interface DueItem {
  slug: string;
  id: string;
  item: NoteQuestion;
  state: CardState | undefined;
}

/** Every saved question due on `today` (never graded, or due ≤ today),
 *  most overdue first, never-graded ones last in the order they were added. */
export function dueQuestions(
  decks: Record<string, NoteDeck>,
  today: string = dayKey(),
): DueItem[] {
  const out: DueItem[] = [];
  for (const [slug, d] of Object.entries(decks))
    for (const [id, item] of Object.entries(d.items)) {
      const state = d.cards[id];
      if (!state || state.due <= today) out.push({ slug, id, item, state });
    }
  const rank = (x: DueItem) => x.state?.due ?? `9999-${x.item.added}`;
  return out.sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
}

/** Questions answered before and due again, by note slug: what has started
 *  to fade (a saved question never answered is new, not forgotten). */
export function fadingBySlug(
  decks: Record<string, NoteDeck>,
  today: string = dayKey(),
): Map<string, number> {
  const out = new Map<string, number>();
  for (const [slug, d] of Object.entries(decks))
    for (const id of Object.keys(d.items)) {
      const state = d.cards[id];
      if (state && state.due <= today) out.set(slug, (out.get(slug) ?? 0) + 1);
    }
  return out;
}

/** What a note's answered questions still hold: how many were answered
 *  (`saved`), how many are due again, and the day of the latest review. */
export interface Retention {
  saved: number;
  due: number;
  last: string | null;
}

export function retentionBySlug(
  decks: Record<string, NoteDeck>,
  today: string = dayKey(),
): Map<string, Retention> {
  const out = new Map<string, Retention>();
  for (const [slug, d] of Object.entries(decks)) {
    const r: Retention = { saved: 0, due: 0, last: null };
    for (const id of Object.keys(d.items)) {
      const state = d.cards[id];
      if (!state) continue;
      r.saved++;
      if (state.due <= today) r.due++;
      if (state.last && (!r.last || state.last > r.last)) r.last = state.last;
    }
    if (r.saved) out.set(slug, r);
  }
  return out;
}

/** "il y a 5 semaines" for a day count, in days, weeks or months. */
export function daysAgo(days: number, locale: string): string {
  const [n, unit]: [number, Intl.RelativeTimeFormatUnit] =
    days < 14 ? [-days, "day"] : days < 60 ? [-Math.round(days / 7), "week"] : [-Math.round(days / 30), "month"];
  try {
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(n, unit);
  } catch {
    return `${days} j`;
  }
}

export function countSaved(decks: Record<string, NoteDeck>): number {
  return Object.values(decks).reduce((n, d) => n + Object.keys(d.items).length, 0);
}

/** Earliest day after `today` on which a saved question comes due, or null. */
export function nextDueDay(
  decks: Record<string, NoteDeck>,
  today: string = dayKey(),
): string | null {
  let next: string | null = null;
  for (const d of Object.values(decks))
    for (const id of Object.keys(d.items)) {
      const due = d.cards[id]?.due;
      if (due && due > today && (!next || due < next)) next = due;
    }
  return next;
}

// --- Storage (localStorage, or any Storage-like for tests) -----------------

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export function loadNoteDeck(store: Store, slug: string): NoteDeck {
  return parseNoteDeck(store.getItem(noteKey(slug)));
}

/** Persist one note's entry (removed once it holds neither a saved question
 *  nor a correct-answer record). */
export function saveNoteDeck(store: Store, slug: string, deck: NoteDeck): void {
  if (!Object.keys(deck.items).length && !Object.keys(deck.ok ?? {}).length)
    store.removeItem(noteKey(slug));
  else store.setItem(noteKey(slug), JSON.stringify(deck));
}

/** Every note entry in storage, by note slug. */
export function loadAllNoteDecks(store: Store): Record<string, NoteDeck> {
  const out: Record<string, NoteDeck> = {};
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith(NOTE_PREFIX)) keys.push(k);
  }
  for (const k of keys) {
    const d = parseNoteDeck(store.getItem(k));
    if (Object.keys(d.items).length) out[k.slice(NOTE_PREFIX.length)] = d;
  }
  return out;
}

// --- Build-time extraction (path revision, /parcours/<slug>/) --------------

/** One answer of a multiple-choice card: its label (HTML), right or wrong. */
export interface QuizChoice {
  t: string;
  ok: boolean;
}

/** One `[!quiz]` card as rendered in a note's HTML. */
export interface QuizItem {
  /** Question id (lib/node/markdown/callouts.ts quizId), the key in the note's entry. */
  id: string;
  /** DOM id of the card on the note page ("q-<id>", "-2"… for repeats). */
  domId: string;
  q: string;
  a: string;
  /** A multiple-choice card's answers, in order. */
  choices?: QuizChoice[];
}

/** The answer buttons of a multiple-choice card (callouts.ts choicesEl). */
function extractChoices(block: string): QuizChoice[] {
  const out: QuizChoice[] = [];
  for (const part of block.split(/(?=<button\b[^>]*\bclass="quiz-choice")/).slice(1)) {
    const label = part.match(
      /<span class="quiz-choice-text">([\s\S]*?)<\/span>\s*(?:<span\b[^>]*\bclass="quiz-why"|<\/button>)/,
    );
    if (label) out.push({ t: label[1].trim(), ok: /^<button\b[^>]*\bdata-ok="1"/.test(part) });
  }
  return out;
}

/** The end of the element whose start tag ends at `from` (exclusive index of
 *  its closing `</div>`'s end), counting nested divs; -1 if unbalanced. */
function closeDiv(html: string, from: number): number {
  const re = /<div\b[^>]*>|<\/div\s*>/gi;
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0][1] === "/") depth--;
    else depth++;
    if (depth === 0) return m.index + m[0].length;
  }
  return -1;
}

const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? "";

/**
 * Every quiz card in a note's rendered HTML (lib/node/markdown/callouts.ts quizCallout), in
 * document order: question and answer HTML exactly as the note page shows
 * them, so a path's revision session works without visiting the notes. Pure
 * string scanning — the markup is our own, from a known pipeline.
 */
export function extractQuizItems(html: string): QuizItem[] {
  const out: QuizItem[] = [];
  const start = /<div\b[^>]*\bclass="callout callout-quiz(?: [^"]*)?"[^>]*>/g;
  for (let m = start.exec(html); m; m = start.exec(html)) {
    const tag = m[0];
    const bodyStart = m.index + tag.length;
    const end = closeDiv(html, bodyStart);
    if (end < 0) break;
    const block = html.slice(bodyStart, end);
    start.lastIndex = end;
    const id = attr(tag, "data-quiz-id");
    if (!id) continue;
    const q = block.match(/<p class="quiz-question">([\s\S]*?)<\/p>/)?.[1] ?? "";
    const aTag = block.match(/<div\b[^>]*\bclass="callout-body quiz-answer"[^>]*>/);
    let a = "";
    if (aTag && aTag.index != null) {
      const from = aTag.index + aTag[0].length;
      const aEnd = closeDiv(block, from);
      if (aEnd > 0) a = block.slice(from, aEnd).replace(/<\/div\s*>$/i, "");
    }
    const choices = extractChoices(block);
    out.push({
      id,
      domId: attr(tag, "id") || `q-${id}`,
      q: q.trim().slice(0, MAX_HTML),
      a: a.trim().slice(0, MAX_HTML),
      ...(choices.length ? { choices } : {}),
    });
  }
  return out;
}
