// "Modifiée depuis ta lecture": which notes changed after this reader read
// them, and where. Pure and shared: the build writes the data
// (scripts/build-note-changes.ts, lib/node/note-diff.ts), the lists read the
// index (lib/client/note-changes.ts), the note page carries its own steps
// (noteChangedHtml, lib/node/note-changes.ts). Nothing leaves the browser.
//
// Times are seconds since the epoch, those of pensine's main. A read entry
// says which state of the vault was read: `v`, the vault's date in the page
// that was open, or, for reads older than this feature, `r`, the day it was
// read.

import type { ReadingEntry, ReadingStore } from "./reading-progress";

/** What changed for a reader who read the note before `until` (and after the
 *  previous step's): section numbers, 0 being what precedes the first one. */
export interface ChangeStep {
  until: number;
  changed: number[];
  added: number[];
}

/** /note-changes.json: slug → [from, until[: read in there, it has changed. */
export type ChangeIndex = Record<string, [number, number]>;

/** The state of the vault this reader read, or null when the note is unread. */
export function versionRead(e: ReadingEntry | undefined): number | null {
  return e?.r == null ? null : (e.v ?? e.r);
}

export function isChanged(
  store: ReadingStore,
  slug: string | null | undefined,
  index: ChangeIndex | null,
): boolean {
  if (!slug || !index || !Object.hasOwn(index, slug)) return false;
  const v = versionRead(store[slug]);
  const [from, until] = index[slug];
  return v != null && v >= from && v < until;
}

/**
 * Inlined in the page right after its `<details class="note-changed">`
 * (toString, so no import and no helper outside this body): shown before the
 * first paint, the line never pushes a text already on screen.
 * `data-steps` holds the steps' `until`, oldest first; each `<li data-in>`
 * lists the steps it belongs to, "0n 1c" (n: new section, c: changed one).
 */
export function showNoteChanges(box: HTMLElement | null): void {
  try {
    if (!box) return;
    const e = JSON.parse(localStorage.getItem("gkReading") || "{}")[box.dataset.slug || ""];
    if (!e || e.r == null) return;
    const v = e.v == null ? e.r : e.v;
    const steps = (box.dataset.steps || "").split(" ").map(Number);
    const at = steps.findIndex((until) => v < until);
    if (at < 0 || v < Number(box.dataset.from)) return;
    let n = 0;
    box.querySelectorAll<HTMLElement>("li[data-in]").forEach((li) => {
      const kind = (li.dataset.in || "").split(" ").find((k) => parseInt(k, 10) === at);
      li.hidden = !kind;
      if (!kind) return;
      n++;
      li.dataset.kind = kind.slice(-1);
    });
    const count = box.querySelector(".nc-n");
    if (count) count.textContent = n ? String(n) : "";
    box.hidden = false;
  } catch {
    /* storage blocked or unreadable: nothing to say */
  }
}
