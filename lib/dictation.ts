/**
 * /dictee/: the reader hears a clip of the language notes and writes it.
 * Pure (tested in dictation.test.ts): which clips a note offers with their
 * meaning, how an answer is compared and explained, and what a session asks.
 * The index is built by lib/node/dictation.ts; the page is
 * components/play/Dictation.tsx.
 */
import { lcsMarks, type Seg } from "./typed-answer";

// ---------------------------------------------------------------------------
// Languages
// ---------------------------------------------------------------------------

export const DICTATION_LANGS = [
  "it", "es", "de", "en", "ro", "tr", "az", "id", "ms", "sbs", "zh", "lb", "ar", "hi", "ta",
] as const;
export type DictationLang = (typeof DICTATION_LANGS)[number];
export const isDictationLang = (v: unknown): v is DictationLang =>
  (DICTATION_LANGS as readonly unknown[]).includes(v);

export interface LangInfo {
  /** Folder under Languages - Dialects. */
  folder: string;
  /** BCP 47 tag for `lang` attributes. */
  tag: string;
  /** What its card says. */
  hello: string;
  /** Written in another alphabet: pieces to put in order, or the note's transcription. */
  script?: "han" | "arabic" | "indic";
}

export const LANG_INFO: Record<DictationLang, LangInfo> = {
  it: { folder: "Italien", tag: "it", hello: "Ciao!" },
  es: { folder: "Espagnol", tag: "es", hello: "¡Hola!" },
  de: { folder: "Allemand", tag: "de", hello: "Hallo!" },
  en: { folder: "Anglais", tag: "en", hello: "Hello!" },
  ro: { folder: "Roumain", tag: "ro", hello: "Bună!" },
  tr: { folder: "Turc", tag: "tr", hello: "Merhaba!" },
  az: { folder: "Azéri", tag: "az", hello: "Salam!" },
  id: { folder: "Indonésien", tag: "id", hello: "Halo!" },
  ms: { folder: "Malais", tag: "ms", hello: "Hai!" },
  sbs: { folder: "Sambas", tag: "ms", hello: "Kamek" },
  zh: { folder: "Mandarin", tag: "zh", hello: "你好！", script: "han" },
  lb: { folder: "Arabe/Libanais", tag: "ar-LB", hello: "مرحبا", script: "arabic" },
  ar: { folder: "Arabe/Littéraire", tag: "ar", hello: "أهلاً", script: "arabic" },
  hi: { folder: "Hindi", tag: "hi", hello: "नमस्ते", script: "indic" },
  ta: { folder: "Tamoul", tag: "ta", hello: "வணக்கம்", script: "indic" },
};

/** The language of a vault path, or null. */
export function dictationLangOfPath(rawPath: string): DictationLang | null {
  const parts = rawPath.normalize("NFC").split("/");
  const i = parts.indexOf("Languages - Dialects");
  if (i < 0 || parts.length < i + 3) return null;
  const at = (f: string) => DICTATION_LANGS.find((l) => LANG_INFO[l].folder === f) ?? null;
  return at(`${parts[i + 1]}/${parts[i + 2]}`) ?? at(parts[i + 1]);
}

// ---------------------------------------------------------------------------
// The clips of a note
// ---------------------------------------------------------------------------

export interface Clip {
  /** What is said. */
  t: string;
  /** Its meaning, as the note words it. */
  s: string;
  /** Its transcription, for a language in another alphabet. */
  r?: string;
  /** The file, as the note writes it. */
  a: string;
}

/** Columns that say what the row means. */
const SENSE_H =
  /^(?:sens\b|fran[cç]ais|fr$|traduction|vraie traduction|signification|chiffre|nombre|jour|mois\b|saison|concept|mot$|couleur|situation)/i;
const READING_H = /pinyin|prononc|transcri|translit|romani/i;
/** Columns whose clips the row's meaning doesn't describe: another word
 *  (a contrary), a piece of it (a root, a letter), an example. */
const ASIDE_H =
  /contraire|oppos|antonym|exemple|example|phrase|structure|compar|note|remarque|usage|contexte|pronom|personne|racine|radical|lettre|signe|groupe|voyelle|consonne|aspir|symbole|particule|classificateur|analyse|script/i;
const EXAMPLE_H = /exemple|example/i;

const SCRIPTS = {
  han: /\p{Script=Han}/u,
  arabic: /\p{Script=Arabic}/u,
  indic: /[\p{Script=Devanagari}\p{Script=Tamil}]/u,
} as const;
const LATIN = /\p{Script=Latin}/u;
const CLIP = /!\[([^\]]*)\]\(([^)]+\.mp3)\)/gi;
const IPA = /^[/[]|[ɔəɛɲŋʃʒɾˈːθð]/;
const PIN_TONES = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;

const plain = (s: string) =>
  s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[*`_\u200c]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim());

const parts = (s: string) => s.split(/\s+[·/]\s+|\s*;\s*/).map((x) => x.trim());

/** Is this text something one can write down: a word or a sentence, in the
 *  language's own writing, with no blank to fill in and no aside? */
function writable(t: string, lang: DictationLang): boolean {
  const script = LANG_INFO[lang].script;
  if (!t || t.length > 70 || /[…_/+=()[\]<>\d≠→~]|\.\./.test(t)) return false;
  if (script) return SCRIPTS[script].test(t) && !LATIN.test(t) && (script === "han" || unitsOf(t, lang).length > 1);
  // A French sentence read by another voice: two columns swapped in the note.
  if ((lang === "ms" || lang === "id" || lang === "sbs") && /[éèêàçœ]|\b(?:le|la|les|des|du|une|je|est|il)\b/i.test(t)) return false;
  return LATIN.test(t) && [...t].filter((c) => /\p{L}/u.test(c)).length > 1;
}

const cleanSense = (s: string | undefined) => {
  const x = (s ?? "").replace(/^[=≠\s]+/, "").trim();
  return x && x.length <= 90 && /[\p{L}\d]/u.test(x) ? x : "";
};

const cleanReading = (s: string | undefined, lang: DictationLang) => {
  const x = (s ?? "").trim();
  if (!x || x.length > 80 || !LATIN.test(x) || IPA.test(x)) return "";
  return lang === "zh" && !PIN_TONES.test(x) ? "" : x;
};

/** The clips of one table row, each with what the row says of it. */
function rowClips(head: string[], row: string[], lang: DictationLang): Clip[] {
  const script = LANG_INFO[lang].script;
  const h = (i: number) => head[i] ?? "";
  const isSense = (i: number) => SENSE_H.test(h(i));
  const hasClip = (i: number) => /!\[[^\]]*\]\([^)]+\.mp3\)/i.test(row[i] ?? "");
  const senses = row.map((_, i) => i).filter(isSense);
  const targets = row.map((_, i) => i).filter((i) => hasClip(i) && !isSense(i) && !READING_H.test(h(i)));
  if (!targets.length) return [];
  const before = senses.length > 0 && senses[0] < targets[0];

  /** The nearest column of a kind beside `i`, not past another word. */
  const beside = (i: number, step: 1 | -1, is: (k: number) => boolean) => {
    for (let k = i + step; k >= 0 && k < row.length; k += step) {
      if (is(k)) return k;
      if (targets.includes(k)) return -1;
    }
    return -1;
  };
  const senseCol = (i: number): number => {
    const first = beside(i, before ? -1 : 1, isSense);
    // "Contraire | Sens": its own meaning is right there.
    if (first >= 0 && (!ASIDE_H.test(h(i)) || senses.length > 1)) return first;
    return !ASIDE_H.test(h(i)) && senses.length === 1 ? senses[0] : -1;
  };

  const shared = new Map<number, number>();
  for (const i of targets) {
    const c = senseCol(i);
    shared.set(c, (shared.get(c) ?? 0) + 1);
  }

  return targets.flatMap((i) => {
    const cell = (row[i] ?? "").replace(/\*\*/g, "").replace(/\u200c/g, "");
    const clips = [...cell.matchAll(CLIP)];
    // Clips that touch, or joined by + or -, spell out one word in pieces.
    const between = clips.slice(1).map((m, k) => cell.slice(clips[k].index + clips[k][0].length, m.index));
    if (between.some((b) => /^[\s+\-‑=]*$/.test(b.replace(/\([^()]*\)/g, "")))) return [];
    const sc = senseCol(i);
    const all = sc >= 0 ? plain(row[sc]) : "";
    const split = parts(all);
    const rc = script ? beside(i, 1, (k) => READING_H.test(h(k))) : -1;
    const reading = rc >= 0 ? plain(row[rc]) : "";
    const readings = parts(reading);
    return clips.flatMap((m, k): Clip[] => {
      const t = plain(m[1]).normalize("NFC");
      if (!writable(t, lang)) return [];
      const note = plain(cell.slice(m.index + m[0].length).match(/^[?!.]?\s*\*?\(([^()]*)\)/)?.[1] ?? "");
      let s = cleanSense(clips.length > 1 && split.length === clips.length ? split[k] : all);
      let r = "";
      if (script) {
        r = cleanReading(clips.length === 1 ? reading : readings.length === clips.length ? readings[k] : "", lang);
        if (!r && (s || lang === "zh")) r = cleanReading(note, lang);
      }
      if (!s && note && note !== r && (EXAMPLE_H.test(h(i)) || !senses.length)) {
        const fromNote = cleanSense(note);
        if (fromNote.length > 3 && !IPA.test(note) && (!script || (lang === "zh" && !PIN_TONES.test(note)))) s = fromNote;
      }
      if (!s) return [];
      // "Aller", under Passé and under Présent: say which.
      const label = h(i).replace(/\s*\(.*$/, "");
      if (sc >= 0 && (shared.get(sc) ?? 0) > 1 && label && !LANG_NAMES.test(label)) s += ` · ${label.toLowerCase()}`;
      return [{ t, s, ...(r ? { r } : {}), a: m[2] }];
    });
  });
}

const LANG_NAMES =
  /^(?:italien|espagnol|allemand|anglais|english|roumain|turc|az[ée]ri|indon[ée]sien|malais|sambas|mandarin|libanais|arabe|hindi|devanagari|tamoul|caract[èe]res?|standard|expression|forme)\b/i;

/** Every clip of a note whose meaning the note makes clear. Only tables do. */
export function clipsOf(md: string, lang: DictationLang): Clip[] {
  const lines = md.replace(/```[\s\S]*?```/g, "").split("\n");
  const out: Clip[] = [];
  let head: string[] | null = null;
  lines.forEach((raw, i) => {
    const line = raw.replace(/^(?:\s*>)+\s?/, "");
    if (!/^\s*\|/.test(line)) {
      head = null;
      return;
    }
    if (/^\s*\|[\s:|-]+$/.test(line)) return;
    if (!head) {
      head = cellsOf(line).map(plain);
      if (/^\s*\|[\s:|-]+$/.test((lines[i + 1] ?? "").replace(/^(?:\s*>)+\s?/, ""))) return;
    }
    out.push(...rowClips(head, cellsOf(line), lang));
  });
  return out;
}

/** A sentence rather than a word: three words, or four characters in Chinese. */
export function isPhrase(t: string, lang: DictationLang): boolean {
  return lang === "zh" ? unitsOf(t, lang).length > 3 : t.trim().split(/\s+/).length > 2;
}

// ---------------------------------------------------------------------------
// The index the page loads (/dictee-sons/<lang>.json, lib/node/dictation.ts)
// ---------------------------------------------------------------------------

/** [text, meaning, transcription or "", folder in `dirs`, file name, notes]. */
export type SoundTuple = [string, string, string, number, string, number[]];
export interface DictationIndex {
  dirs: string[];
  /** [slug, title]. */
  notes: [string, string][];
  sounds: SoundTuple[];
}

export interface Sound {
  t: string;
  s: string;
  r: string;
  src: string;
  /** Indexes in `notes`; the first is where the clip was read. */
  notes: number[];
}

export const soundsOf = (x: DictationIndex): Sound[] =>
  x.sounds.map(([t, s, r, d, f, notes]) => ({ t, s, r, src: `${x.dirs[d]}/${f}`, notes }));

// ---------------------------------------------------------------------------
// Comparing an answer
// ---------------------------------------------------------------------------

const HARAKAT = /[\u064b-\u0652\u0670\u0640]/g;
/** Letters French keyboards don't have and NFD doesn't take apart. */
const PLAIN: Record<string, string> = { ß: "ss", ı: "i", ə: "e", ø: "o", ł: "l", đ: "d", ʿ: "", ʾ: "", ʼ: "" };

/** Characters as one writes them: a letter with its vowel signs is one. */
export function unitsOf(s: string, lang: DictationLang): string[] {
  const x = s.normalize("NFC");
  if (LANG_INFO[lang].script !== "indic" && LANG_INFO[lang].script !== "arabic") return [...x].filter((c) => !isSkipped(c));
  return [...new Intl.Segmenter(LANG_INFO[lang].tag, { granularity: "grapheme" }).segment(x)]
    .map((g) => g.segment)
    .filter((c) => !isSkipped(c));
}
const isSkipped = (c: string) => /^[\p{P}\p{S}\s\u0640]+$/u.test(c);

/** One unit as it must be written ("strict") or as it may be ("loose":
 *  without accents). Punctuation, capitals and harakat never count. */
function key(c: string, lang: DictationLang, strict: boolean, reading: boolean): string {
  if (isSkipped(c)) return "";
  const script = reading ? undefined : LANG_INFO[lang].script;
  const low = c.toLocaleLowerCase(reading ? "en" : LANG_INFO[lang].tag).replace("i̇", "i").replace(HARAKAT, "");
  // ş and ţ are often typed for the Romanian ș and ț: the same letter.
  const same = low.normalize("NFC").replace(/ş/g, lang === "ro" ? "ș" : "ş").replace(/ţ/g, "ț");
  if (strict || script === "indic") return same;
  return [...same.normalize("NFD").replace(/\p{M}/gu, "")].map((x) => PLAIN[x] ?? x).join("");
}

export type Verdict = "ok" | "accent" | "space" | "ko";
export interface Checked {
  verdict: Verdict;
  /** What the reader wrote, and what was said, cut where they differ. */
  mine: Seg[];
  right: Seg[];
  /** "accent": the letter to mind, as [expected, written]. */
  letter?: [string, string];
  /** Compared with the transcription, not with the writing. */
  reading?: boolean;
  /** Wrong, but at least half of it was there. */
  close?: boolean;
}

/** All the characters, spaces and punctuation included, for display. */
function pieces(s: string, lang: DictationLang, reading: boolean): string[] {
  const x = s.normalize("NFC").trim();
  const script = reading ? undefined : LANG_INFO[lang].script;
  return script === "indic" || script === "arabic"
    ? [...new Intl.Segmenter(LANG_INFO[lang].tag, { granularity: "grapheme" }).segment(x)].map((g) => g.segment)
    : [...x];
}

/** "ham the / ham thīṁ (f.)": the transcriptions a note gives for one sound. */
const readingsOf = (r: string) => {
  const all = r.replace(/\([^)]*\)/g, "").split(/\s+\/\s+/).map((x) => x.trim()).filter(Boolean);
  return all.length ? all : [r];
};

export function check(typed: string, sound: Pick<Sound, "t" | "r">, lang: DictationLang): Checked {
  const script = LANG_INFO[lang].script;
  const reading = !!script && !!sound.r && !SCRIPTS[script].test(typed) && LATIN.test(typed);
  if (!reading) return compare(typed, sound.t, lang, false);
  const rank: Verdict[] = ["ok", "space", "accent", "ko"];
  return readingsOf(sound.r)
    .map((r) => compare(typed, r, lang, true))
    .sort((x, y) => rank.indexOf(x.verdict) - rank.indexOf(y.verdict))[0];
}

function compare(typed: string, target: string, lang: DictationLang, reading: boolean): Checked {
  const script = LANG_INFO[lang].script;
  const a = pieces(typed, lang, reading);
  const b = pieces(target, lang, reading);
  const keys = (xs: string[], strict: boolean) => xs.map((c) => key(c, lang, strict, reading));
  const same = (strict: boolean) => keys(a, strict).join("") === keys(b, strict).join("") && keys(a, strict).join("") !== "";
  const words = (s: string) => s.trim().split(/[\s\p{P}]+/u).filter(Boolean).length;
  const verdict: Verdict = same(true)
    ? script || words(typed) === words(target)
      ? "ok"
      : "space"
    : same(false)
      ? "accent"
      : "ko";
  const strict = verdict === "accent";
  const ka = keys(a, strict);
  const kb = keys(b, strict);
  const [okA, okB] = lcsMarks(ka, kb);
  const segs = (xs: string[], ks: string[], ok: Set<number>): Seg[] => {
    const out: Seg[] = [];
    xs.forEach((text, i) => {
      const good = !ks[i] || ok.has(i);
      const last = out.at(-1);
      if (last && last.ok === good) last.text += text;
      else out.push({ text, ok: good });
    });
    return out;
  };
  const out: Checked = { verdict, mine: segs(a, ka, okA), right: segs(b, kb, okB) };
  if (reading) out.reading = true;
  if (verdict === "ko" && okB.size * 2 >= Math.max(ka.filter(Boolean).length, kb.filter(Boolean).length)) out.close = true;
  if (verdict === "accent") {
    const i = b.findIndex((_, k) => kb[k] && !okB.has(k));
    const j = a.findIndex((_, k) => ka[k] && !okA.has(k));
    if (i >= 0 && j >= 0 && b[i].toLowerCase() !== a[j].toLowerCase()) out.letter = [b[i].toLowerCase(), a[j].toLowerCase()];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pieces to put in order
// ---------------------------------------------------------------------------

/** Above this many letters, or for a sentence, one moves words, not letters. */
const MAX_PIECES = 12;

const byWords = (t: string, lang: DictationLang) =>
  lang !== "zh" && /\s/.test(t.trim()) && (isPhrase(t, lang) || unitsOf(t, lang).length > MAX_PIECES);

/** What the reader is given to rebuild `t`: its pieces and two that don't
 *  belong, taken from `others`, shuffled. */
export function piecesFor(t: string, others: readonly string[], lang: DictationLang, rand: () => number = Math.random): string[] {
  const words = byWords(t, lang);
  const cut = (s: string) =>
    words ? s.trim().split(/\s+/).map((w) => w.replace(/^\p{P}+|\p{P}+$/gu, "")).filter(Boolean) : unitsOf(s, lang);
  const own = cut(t);
  const pool = [...new Set(others.flatMap(cut))].filter((c) => !own.includes(c));
  const all = [...own];
  for (let k = 0; k < 2 && pool.length; k++) all.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

/** The pieces back into a text. */
export const joinPieces = (xs: readonly string[], t: string, lang: DictationLang) => xs.join(byWords(t, lang) ? " " : "");

/** Same pieces in the same order, spacing aside ("باب كبير" in letters). */
export function checkPieces(xs: readonly string[], sound: Pick<Sound, "t">, lang: DictationLang): Checked {
  return check(joinPieces(xs, sound.t, lang), { t: sound.t, r: "" }, lang);
}

// ---------------------------------------------------------------------------
// A session
// ---------------------------------------------------------------------------

export const SESSION_SIZE = 10;
export type Kind = "mots" | "phrases" | "deux";
export const isKind = (v: unknown): v is Kind => v === "mots" || v === "phrases" || v === "deux";

/** The sounds of some notes (null: of them all) that are of the kind asked. */
export function pool(sounds: readonly Sound[], lang: DictationLang, kind: Kind, notes: ReadonlySet<number> | null): Sound[] {
  return sounds.filter(
    (x) =>
      (!notes || x.notes.some((n) => notes.has(n))) &&
      (kind === "deux" || isPhrase(x.t, lang) === (kind === "phrases")),
  );
}

/** Ten sounds: the ones not heard lately first, a word then a sentence in
 *  turn when both are asked. */
export function draw(
  from: readonly Sound[],
  lang: DictationLang,
  kind: Kind,
  recent: ReadonlySet<string>,
  rand: () => number = Math.random,
  size = SESSION_SIZE,
): Sound[] {
  const mixed = from
    .map((x) => ({ x, k: rand() + (recent.has(x.src) ? 1 : 0) }))
    .sort((a, b) => a.k - b.k)
    .map((e) => e.x);
  if (kind !== "deux") return mixed.slice(0, size);
  const long = mixed.filter((x) => isPhrase(x.t, lang));
  const short = mixed.filter((x) => !isPhrase(x.t, lang));
  const out: Sound[] = [];
  while (out.length < size && (long.length || short.length)) {
    const next = (out.length % 2 ? long.shift() : short.shift()) ?? short.shift() ?? long.shift();
    if (next) out.push(next);
  }
  return out;
}

// ---------------------------------------------------------------------------
// What this browser remembers (a preference, not progress: never synced)
// ---------------------------------------------------------------------------

export const DICTATION_KEY = "gkDictee";
export interface DictationPrefs {
  lang?: DictationLang;
  kind?: Kind;
  /** Clips heard lately, the newest last. */
  seen: string[];
}
export const MAX_SEEN = 150;

export function parsePrefs(raw: string | null): DictationPrefs {
  try {
    const o = JSON.parse(raw ?? "null") as Partial<DictationPrefs> | null;
    return {
      ...(isDictationLang(o?.lang) ? { lang: o.lang } : {}),
      ...(isKind(o?.kind) ? { kind: o.kind } : {}),
      seen: Array.isArray(o?.seen) ? o.seen.filter((x): x is string => typeof x === "string").slice(-MAX_SEEN) : [],
    };
  } catch {
    return { seen: [] };
  }
}
