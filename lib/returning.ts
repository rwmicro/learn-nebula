// Whether this browser has been on the site before, read before the first
// paint so the home doesn't show a returning reader the welcome card for the
// moment it takes to hydrate and read their progress. /parcours/ does the
// same with its shelf (ParcoursDeskHero, ParcoursBrowse).
//
// The <head> bootstrap (app/layout.tsx) inlines this function's source
// (`returningReader.toString()`) and puts the result on <html> as
// `data-returning`, so it must stay self-contained: no import, no helper
// outside its body. It reads the raw strings of localStorage "gkReading"
// (lib/reading-progress.ts) and "gkActivity" (lib/personal.ts) without
// parsing them: the reading store can be ~200 KB and this runs blocking.

/**
 * - "regular": a note finished or a card answered here, which is what the
 *   phone dashboard calls past a glance (`Personal.regular`): it will show
 *   the path in progress, not the welcome.
 * - "glance": notes opened, none finished: the desktop home may still find
 *   a path in progress among them.
 * - null: nothing stored, a first visit.
 */
export function returningReader(reading: string | null, activity: string | null): "regular" | "glance" | null {
  const r = reading || "";
  if (/"r":\s*\d/.test(r) || /"[rc]":\s*[1-9]/.test(activity || "")) return "regular";
  if (/"t":\s*\d/.test(r)) return "glance";
  return null;
}

/** localStorage: how many paths the list of /parcours/ last found under way,
 *  "0", "1" or "2" (two or more), so the block it holds the place of before
 *  hydration has the right height (assets/css/parcours.css). */
export const PATHS_GOING_KEY = "gkPathsGoing";
