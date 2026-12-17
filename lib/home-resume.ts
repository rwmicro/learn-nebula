// The phone home's "Reprendre" card, drawn at the first paint of the next
// launch instead of after hydration and /home-data.json.
//
// When the dashboard (components/home/HomeDashboard.tsx) has shown the card,
// it keeps what the card said in localStorage (`ResumeSnap`). On the next
// visit the <head> bootstrap (app/layout.tsx) runs `resumeVars` on it and on
// the reading store, and puts the result on <html> as CSS custom properties
// plus `data-resume`; phone/home.css then fills the placeholder card
// (`.dash-wait`) from them. Nothing in the React tree is touched before
// hydration, so nothing can mismatch. React's own card replaces it once the
// home has read the progress and the paths.
//
// `resumeVars` is inlined into that bootstrap from its source
// (`resumeVars.toString()`): it must stay self-contained, no import, no
// helper outside its body.

export const RESUME_KEY = "gkHomeResume";

export interface ResumeSnap {
  v: 1;
  /** The UI language the strings below are in. */
  lang: string;
  /** The note the card resumes (`/posts/<slug>/`). */
  slug: string;
  /** The newest time (s) in the reading store when it was kept: a note
   *  touched since, other than `slug`, may have moved the path in progress. */
  at: number;
  /** The kicker ("Espagnol · étape 2 sur 9"), the title, the time left with
   *  "{m}" for the minutes, the button. */
  k: string;
  t: string;
  lt: string;
  cta: string;
  /** The note's reading minutes, the path's notes read and its length. */
  m: number;
  read: number;
  total: number;
  /** The thumbnail (a .webp URL) and its object-position. */
  art: string;
  focus?: string;
  /** The path family's hue, saturation and text lightness (path-family.css). */
  h?: string;
  s?: string;
  tl?: string;
}

/**
 * The custom properties that draw the kept card, or null when there is none,
 * it is in another language, or the reading store says it is out of date
 * (its note finished, or another note opened since). The note's own progress
 * is taken from the store, so a reader back from it sees where they stopped.
 */
export function resumeVars(snapRaw: string | null, readingRaw: string | null, lang: string): Record<string, string> | null {
  try {
    const s = JSON.parse(snapRaw || "null");
    if (!s || s.v !== 1 || s.lang !== lang || typeof s.slug !== "string" || !(s.total > 0)) return null;
    const st = JSON.parse(readingRaw || "{}") || {};
    const e = st[s.slug];
    if (e && e.r != null) return null;
    for (const k in st) {
      const x = st[k];
      if (k !== s.slug && x && (Number(x.t) > s.at || Number(x.r || 0) > s.at)) return null;
    }
    const pct = Math.min(99, Math.max(0, Math.round(Number((e && e.p) || 0) / 10)));
    const left = Math.max(1, Math.round(Number(s.m) * (1 - pct / 100)));
    const str = (x: unknown) => '"' + String(x).replace(/[\\"]/g, "\\$&").replace(/[\n\r\f]/g, " ") + '"';
    const safe = (x: unknown) => (typeof x === "string" && /^[\w%. -]{1,40}$/.test(x) ? x : null);
    const out: Record<string, string> = {
      "--gk-r-k": str(s.k),
      "--gk-r-t": str(s.t),
      "--gk-r-left": str(String(s.lt).replace("{m}", String(left))),
      "--gk-r-cta": str(s.cta),
      "--gk-r-line": Math.min(100, (100 * (Number(s.read) + pct / 100)) / s.total).toFixed(1) + "%",
      "--gk-r-art": "url(" + str(s.art) + ")",
    };
    const more: [string, unknown][] = [["--gk-r-focus", s.focus], ["--gk-r-h", s.h], ["--gk-r-s", s.s], ["--gk-r-tl", s.tl]];
    for (const [k, v] of more) {
      const x = safe(v);
      if (x) out[k] = x;
    }
    return out;
  } catch {
    return null;
  }
}
