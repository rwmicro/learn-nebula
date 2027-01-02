import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DICTATION_LANGS,
  clipsOf,
  dictationLangOfPath,
  type DictationIndex,
  type DictationLang,
  type SoundTuple,
} from "../dictation";
import { getAllPosts } from "./content";
import { resolveVaultAsset } from "./vault-assets";

const POSTS = path.join(process.cwd(), "content", "posts");

/** A clip the voice left empty plays nothing. */
function hasSound(url: string): boolean {
  try {
    return fs.statSync(path.join(POSTS, decodeURIComponent(url.slice("/vault/".length)))).size > 0;
  } catch {
    return false;
  }
}

let index: Record<DictationLang, DictationIndex> | null = null;

/** The clips of the language notes, by language, each once. */
export function getDictationIndex(): Record<DictationLang, DictationIndex> {
  if (index) return index;
  const out = Object.fromEntries(
    DICTATION_LANGS.map((l) => [l, { dirs: [], notes: [], sounds: [] }]),
  ) as unknown as Record<DictationLang, DictationIndex>;
  const byText = new Map<string, SoundTuple>();
  const docs = getAllPosts()
    .map((d) => ({ d, lang: dictationLangOfPath(d.rawPath) }))
    .filter((x): x is { d: (typeof x)["d"]; lang: DictationLang } => x.lang !== null)
    .sort((a, b) => a.d.rawPath.localeCompare(b.d.rawPath));
  for (const { d, lang } of docs) {
    const o = out[lang];
    const dir = path.posix.dirname(d.rawPath);
    let note = -1;
    for (const c of clipsOf(d.body, lang)) {
      const url = resolveVaultAsset(c.a, dir);
      if (!url || !hasSound(url)) continue;
      if (note < 0) note = o.notes.push([d.slug, d.frontmatter.title]) - 1;
      const k = `${lang} ${c.t.toLowerCase().replace(/[\p{P}\s]+/gu, " ").trim()}`;
      const had = byText.get(k);
      if (had) {
        if (!had[5].includes(note)) had[5].push(note);
        if (!had[2] && c.r) had[2] = c.r;
        continue;
      }
      const cut = url.lastIndexOf("/");
      const folder = url.slice(0, cut);
      let at = o.dirs.indexOf(folder);
      if (at < 0) at = o.dirs.push(folder) - 1;
      const sound: SoundTuple = [c.t, c.s, c.r ?? "", at, url.slice(cut + 1), [note]];
      byText.set(k, sound);
      o.sounds.push(sound);
    }
  }
  return (index = out);
}

/** How many sounds of a note can be written on /dictee/. */
export function dictationCount(slug: string, lang: DictationLang): number {
  const { notes, sounds } = getDictationIndex()[lang];
  const at = notes.findIndex(([s]) => s === slug);
  return at < 0 ? 0 : sounds.filter((x) => x[5].includes(at)).length;
}

const texts = new Map<DictationLang, string>();
/** /dictee-sons/<lang>.json. */
export function dictationJson(lang: DictationLang): string {
  let text = texts.get(lang);
  if (!text) texts.set(lang, (text = JSON.stringify(getDictationIndex()[lang])));
  return text;
}
/** Its address, with a hash of what it holds. */
export const dictationSrc = (lang: DictationLang) =>
  `/dictee-sons/${lang}.json?v=${crypto.createHash("sha1").update(dictationJson(lang)).digest("hex").slice(0, 12)}`;
