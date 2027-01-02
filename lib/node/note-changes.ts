// Site side of "Modifiée depuis ta lecture": reads what
// scripts/build-note-changes.ts found in pensine's history and turns it into
// the line under a note's title and /note-changes.json, the index the lists
// read. See lib/note-changes.ts for the rules.

import fs from "node:fs";
import path from "node:path";
import { escapeHtml } from "../escape";
import { i18nAttrs, t } from "../i18n";
import { showNoteChanges, type ChangeIndex } from "../note-changes";
import { getAllPosts } from "./content";
import type { NoteChanges } from "./note-diff";

interface ChangesFile {
  head: number;
  notes: Record<string, NoteChanges>;
}

let cache: ChangesFile | null = null;
function load(): ChangesFile {
  if (cache) return cache;
  try {
    cache = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "content", "note-changes.json"), "utf8"),
    ) as ChangesFile;
  } catch {
    // No history was read (dev without a build): nothing to say.
    cache = { head: 0, notes: {} };
  }
  return cache;
}

/** Date of the vault in these pages (seconds), stored with each read; 0
 *  when unknown. */
export const vaultDate = (): number => load().head;

/** /note-changes.json */
export function noteChangesJson(): string {
  const out: ChangeIndex = {};
  const { notes } = load();
  for (const p of getAllPosts()) {
    const c = notes[p.rawPath];
    if (c) out[p.slug] = [c.from, c.steps.at(-1)!.until];
  }
  return JSON.stringify(out);
}

/** The text of the rendered `<h2>`s with their ids, in order. */
function headingIds(html: string): { id: string; text: string }[] {
  return [...html.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].map((m) => ({
    id: /\bid="([^"]+)"/.exec(m[1])?.[1] ?? "",
    text: m[2],
  }));
}

/**
 * "Modifiée depuis ta lecture", with the sections concerned: hidden in the
 * HTML, shown by the script inlined after it to who read an older version.
 * `html` is the rendered body, for the sections' anchors.
 */
export function noteChangedHtml(slug: string, rawPath: string, html: string): string {
  const c = load().notes[rawPath];
  if (!c) return "";
  const heads = headingIds(html);
  // Section n of the Markdown is the nth <h2>, unless the page has others
  // (raw HTML, a heading in a callout): no link then, only the names.
  const linked = heads.length === c.titles.length - 1;
  const items = c.titles
    .map((title, i) => {
      const where = c.steps
        .map((s, k) => (s.added.includes(i) ? `${k}n` : s.changed.includes(i) ? `${k}c` : ""))
        .filter(Boolean);
      if (!where.length) return "";
      const id = i > 0 && linked ? heads[i - 1].id : "";
      // A note without sections has only an introduction: the whole note.
      if (i === 0 && c.titles.length === 1) return "";
      const label =
        i === 0
          ? `<span${i18nAttrs("noteChanged.intro")}>${escapeHtml(t("noteChanged.intro"))}</span>`
          : id
            ? `<a href="#${id}">${escapeHtml(title)}</a>`
            : `<span>${escapeHtml(title)}</span>`;
      return (
        `<li data-in="${where.join(" ")}" hidden>${label}` +
        ` <small class="nc-new"${i18nAttrs("noteChanged.new")}>${escapeHtml(t("noteChanged.new"))}</small></li>`
      );
    })
    .join("");
  return (
    `<details class="note-changed" data-pagefind-ignore hidden data-slug="${escapeHtml(slug)}"` +
    ` data-from="${c.from}" data-steps="${c.steps.map((s) => s.until).join(" ")}">` +
    `<summary><span class="nc-pill"><span${i18nAttrs("noteChanged.title")}>${escapeHtml(t("noteChanged.title"))}</span><b class="nc-n"></b>` +
    `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span></summary>` +
    `<div class="nc-card">` +
    (items
      ? `<p class="nc-h"${i18nAttrs("noteChanged.sections")}>${escapeHtml(t("noteChanged.sections"))}</p><ul>${items}</ul>`
      : `<p class="nc-h"${i18nAttrs("noteChanged.whole")}>${escapeHtml(t("noteChanged.whole"))}</p>`) +
    `<button type="button" class="nc-seen"${i18nAttrs("noteChanged.seen")}>${escapeHtml(t("noteChanged.seen"))}</button>` +
    `</div></details>` +
    `<script>(${showNoteChanges.toString()})(document.currentScript.previousElementSibling)</script>`
  );
}
