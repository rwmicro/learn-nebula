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

/** localStorage: the day Réviser last said "nothing left today", so its card
 *  has the right size before the decks are counted. */
export const REVIEW_DONE_KEY = "gkReviewDone";

/**
 * What Réviser's green card will say (components/review/CartesPhone.tsx),
 * told before the first paint from localStorage alone: "new" (no deck
 * started, no question saved), "done" (said so earlier today) or "counts",
 * and how many decks are under way. Inlined into the <head> bootstrap like
 * `returningReader`, so self-contained too: it looks for a first card in each
 * `srs:` entry without parsing it.
 */
export function reviewCard(
  store: { length: number; key(i: number): string | null; getItem(k: string): string | null },
  doneKey: string,
  now: Date,
): { card: "new" | "done" | "counts"; decks: number } {
  let decks = 0;
  let saved = 0;
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i) || "";
    if (k.slice(0, 4) !== "srs:") continue;
    const v = store.getItem(k) || "";
    if (k.slice(0, 9) === "srs:note:") {
      if (/"items":\s*\{\s*"/.test(v)) saved++;
    } else if (/"cards":\s*\{\s*"/.test(v)) decks++;
  }
  const day = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
  return { card: !decks && !saved ? "new" : store.getItem(doneKey) === day ? "done" : "counts", decks };
}

/** localStorage: what this browser remembers of the account
 *  (lib/client/account-client.ts), `in` being whether it is signed in. */
export const ACCOUNT_KEY = "gkAccount";
