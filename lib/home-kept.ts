// What the phone home can say before React has hydrated: the greeting and the
// date, and, for a returning reader, everything they saw last time (the week,
// their paths under way, the paths to discover).
//
// The dashboard (components/home/HomeDashboard.tsx) has three slots: elements
// whose server HTML is a small inline <script> that fills the slot it is in,
// and which hydration adopts without looking inside (`dangerouslySetInnerHTML`
// + `suppressHydrationWarning`, as components/home/ByWidth.tsx does). So the
// browser paints them with the page, React's tree never mismatches, and
// React's own blocks take their place once the progress and the paths are read.
//
// The reader's blocks are kept as the HTML React drew (`HomeKept`,
// localStorage `gkHomeKept`): same markup, same height, nothing moves when the
// real ones arrive.
//
// `homeSlots` is inlined into the page from its source (`toString()`): it must
// stay self-contained, no import, no helper outside its body.

export const KEPT_KEY = "gkHomeKept";

export interface HomeKept {
  /** Bump when the markup or the classes of the kept blocks change. */
  v: 1;
  /** The UI language the blocks are in. */
  lang: string;
  /** Whether the home showed a path to resume, or the welcome card. */
  card: boolean;
  /** Days of activity, "YYYY-MM-DD", the last two weeks at most. */
  days: string[];
  /** The cards due ("7 cartes à revoir ›"), as HTML; "" when none. */
  due: string;
  /** The blocks between the top card and the word of the day, as HTML. */
  rest: string;
}

export interface HomeSlots {
  /** The date and the greeting, as HTML. */
  hello: string;
  /** The week in one line. */
  quiet: string;
  rest: string;
  /** What <html data-kept> says: "card", "welcome", or null (nothing kept). */
  kept: "card" | "welcome" | null;
}

/**
 * The three slots' HTML.
 * @param raw localStorage's gkReading, gkActivity and gkHomeKept.
 * @param msg the active locale's message bundle.
 */
export function homeSlots(
  raw: { reading: string | null; activity: string | null; kept: string | null },
  msg: Record<string, Record<string, string>> | null | undefined,
  lang: string,
  now: Date,
): HomeSlots {
  const out: HomeSlots = { hello: "", quiet: "", rest: "", kept: null };
  const esc = (x: unknown) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const empty = (x: string | null) => !x || /^\s*\{\s*\}\s*$/.test(x);
  const day = (d: Date) => d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  const m = msg && msg.dash;
  if (!m) return out;
  const h = now.getHours();
  const k = empty(raw.reading) && empty(raw.activity) ? "hiFirst" : h >= 18 || h < 5 ? "hiEvening" : "hiDay";
  const tags: Record<string, string> = { fr: "fr-FR", en: "en-GB", es: "es-ES", zh: "zh-CN", ar: "ar", id: "id-ID" };
  const date = new Intl.DateTimeFormat(tags[lang] || "fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(now);
  out.hello = '<p class="dash-date">' + esc(date) + '</p><p class="dash-hello">' + esc(m[k]) + " <em>" + esc(m[k + "Em"]) + "</em></p>";
  try {
    const s = JSON.parse(raw.kept || "null");
    if (!s || s.v !== 1 || s.lang !== lang || typeof s.rest !== "string") return out;
    // Only what the dashboard draws: no script, no handler, no foreign tag.
    const safe = (x: unknown) => {
      const t = String(x || "");
      return /<(?!\/?(?:div|section|h2|p|a|ul|li|span|b|small|em|i|svg|g|path|circle|rect|ellipse|line|polyline|polygon)[\s/>])|\son\w+\s*=|javascript:/i.test(t) ? "" : t;
    };
    const act = JSON.parse(raw.activity || "{}") || {};
    const on = (d: string) => (s.days || []).indexOf(d) >= 0 || !!(act[d] && (act[d].r > 0 || act[d].c > 0));
    const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7), 12);
    let dots = "";
    let n = 0;
    for (let i = 0; i < 7; i++) {
      const d = day(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i, 12));
      if (on(d)) n++;
      dots += "<i" + (on(d) ? ' class="is-on"' : d === day(now) ? ' class="is-now"' : "") + "></i>";
    }
    const text = (n === 0 ? m.weekNone : n === 1 ? m.weekOne : m.weekN) || "";
    out.quiet = '<a href="/defis/"><span class="dash-quiet-dots" aria-hidden="true">' + dots + "</span>" + esc(text.replace("{n}", String(n))) + "</a>" + safe(s.due);
    out.rest = safe(s.rest);
    out.kept = s.card ? "card" : "welcome";
  } catch {
    /* unreadable: the silhouettes */
  }
  return out;
}

/** The blocks worth keeping of what the dashboard drew: a long row of paths
 *  to discover is cut after the ones a phone shows before it is scrolled. */
export function keptRest(blocks: { outerHTML: string; items?: string[] }[], shown = 4): string {
  return blocks
    .map((b) => {
      const html = b.items && b.items.length > shown ? b.items.slice(shown).reduce((h, li) => h.replace(li, ""), b.outerHTML) : b.outerHTML;
      // Ids stay unique on the page while both are in it.
      return html.replace(/\s(?:id|aria-labelledby)="[^"]*"/g, "");
    })
    .join("");
}
