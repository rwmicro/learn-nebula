import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  HANZI_LANGS,
  bestWords,
  hanOf,
  hanziLangOfPath,
  wordsOf,
  type HanWord,
  type HanziIndex,
  type HanziLang,
  type WordTuple,
} from "../hanzi";
import { getAllPosts } from "./content";
import { resolveVaultAsset } from "./vault-assets";

/** The stroke data (Make Me a Hanzi, by way of hanzi-writer-data): one
 *  <character>.json each, at the package's root. */
export const STROKES_DIR = path.join(process.cwd(), "node_modules", "hanzi-writer-data");

let drawn: Set<string> | null = null;
function drawable(): Set<string> {
  drawn ??= new Set(
    (fs.existsSync(STROKES_DIR) ? fs.readdirSync(STROKES_DIR) : [])
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -5))
      .filter((c) => [...c].length === 1),
  );
  return drawn;
}

let index: HanziIndex | null = null;

/** The characters of the Mandarin, Teochew and Hakka notes, with the word,
 *  the reading, the meaning and the clip the notes give for each. */
export function getHanziIndex(): HanziIndex {
  if (index) return index;
  const have = drawable();
  const out = {} as HanziIndex;
  const docs = getAllPosts()
    .map((d) => ({ d, lang: hanziLangOfPath(d.rawPath) }))
    .filter((x): x is { d: (typeof x)["d"]; lang: HanziLang } => x.lang !== null)
    .sort((a, b) => a.d.rawPath.localeCompare(b.d.rawPath));
  for (const lang of HANZI_LANGS) {
    const freq = new Map<string, number>();
    const words: HanWord[] = [];
    const missing = new Set<string>();
    const notes: HanziIndex[HanziLang]["notes"] = [];
    for (const { d } of docs.filter((x) => x.lang === lang)) {
      const dir = path.posix.dirname(d.rawPath);
      const own = wordsOf(d.body, lang);
      for (const w of own) {
        words.push(w.a ? { ...w, a: resolveVaultAsset(w.a, dir) ?? undefined } : w);
        for (const c of hanOf(w.w)) freq.set(c, (freq.get(c) ?? 0) + 1);
      }
      const chars = hanOf(own.map((w) => w.w).join(""));
      for (const c of chars) if (!have.has(c)) missing.add(c);
      const c = chars.filter((x) => have.has(x)).join("");
      if (c) notes.push({ slug: d.slug, title: d.frontmatter.title, c });
    }
    const best = bestWords(words);
    const chars = [...freq.keys()].filter((c) => have.has(c)).sort((a, b) => freq.get(b)! - freq.get(a)!);
    out[lang] = {
      c: chars.join(""),
      words: Object.fromEntries(
        chars.flatMap((c): [string, WordTuple][] => {
          const w = best.get(c);
          return w ? [[c, [w.w, w.r ?? "", w.s ?? "", w.a ?? ""]]] : [];
        }),
      ),
      notes,
      missing: [...missing].join(""),
    };
  }
  return (index = out);
}

/** How many characters of a note can be written on /ecrire/. */
export function hanziCount(slug: string, lang: HanziLang): number {
  return [...(getHanziIndex()[lang].notes.find((n) => n.slug === slug)?.c ?? "")].length;
}

let json: { text: string; version: string } | null = null;
function load() {
  if (json) return json;
  const text = JSON.stringify(getHanziIndex());
  return (json = { text, version: crypto.createHash("sha1").update(text).digest("hex").slice(0, 12) });
}
/** /hanzi-index.json, and its content hash (the page asks for ?v=<hash>). */
export const hanziIndexJson = () => load().text;
export const hanziIndexVersion = () => load().version;
