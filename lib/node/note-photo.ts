// The picture of a note about a person or a place, from its frontmatter:
//
//   image: "images/portrait-foucault.jpg"   # vault path, relative to the note
//   image_legende: "Foucault en 1968"
//   image_credit: "Diário de Lisboa, domaine public"
//   image_source: "https://commons.wikimedia.org/wiki/File:…"
//
// From 1100px it opens the right-hand column (noteSideHtml), with its caption
// and credit; narrower, it is a small picture beside the title (round on
// phones). Both open the same popover, which needs no script.
// CSS: assets/css/note/photo.css.

import { i18nAttr, i18nAttrs, t } from "../i18n";
import { escapeHtml } from "./html";
import { getVaultImage, resolveVaultAsset, type VaultImage } from "./vault-assets";

export interface NotePhoto {
  src: string;
  /** Size and lighter variants; null before the image build step has run. */
  meta: VaultImage | null;
  caption: string;
  credit: string;
  source: string | null;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The note's picture, or null: no `image`, a file that isn't in the vault,
 *  or no credit (a picture never shows without saying whose it is). */
export function notePhotoOf(fm: object, dir: string): NotePhoto | null {
  const f = fm as Record<string, unknown>;
  const file = text(f.image);
  const credit = text(f.image_credit);
  if (!file || !credit) return null;
  const src = resolveVaultAsset(file, dir);
  if (!src) return null;
  const source = text(f.image_source);
  return {
    src,
    meta: getVaultImage(src),
    caption: text(f.image_legende) || text(f.title),
    credit,
    source: /^https:\/\//i.test(source) ? source : null,
  };
}

function pictureHtml(p: NotePhoto, sizes: string, alt: string): string {
  const source = (type: string, list: [number, string][] = []) =>
    list.length
      ? `<source type="${type}" srcset="${escapeHtml(list.map(([w, url]) => `${url} ${w}w`).join(", "))}" sizes="${sizes}">`
      : "";
  const size = p.meta ? ` width="${p.meta.w}" height="${p.meta.h}"` : "";
  // Lazy: only the copy the layout shows is ever fetched.
  return (
    `<picture>${source("image/avif", p.meta?.avif)}${source("image/webp", p.meta?.webp)}` +
    `<img src="${escapeHtml(p.src)}" alt="${escapeHtml(alt)}"${size} loading="lazy" decoding="async" data-no-lightbox></picture>`
  );
}

/** A picture wider than tall (a place) keeps its shape. */
const wide = (p: NotePhoto) => (p.meta && p.meta.w > p.meta.h ? " is-wide" : "");

const openAttrs =
  `type="button" popovertarget="note-photo-full"` +
  ` aria-label="${escapeHtml(t("notePhoto.open"))}"${i18nAttr("aria-label", "notePhoto.open")}`;

/** The figure at the top of the right-hand column. */
export function notePhotoFigureHtml(p: NotePhoto): string {
  return (
    `<figure class="note-photo${wide(p)}"><button ${openAttrs}>${pictureHtml(p, "16rem", p.caption)}</button>` +
    `<figcaption>${escapeHtml(p.caption)}<small>${escapeHtml(p.credit)}</small></figcaption></figure>`
  );
}

/** The small picture beside the title, and the popover both copies open. */
export function notePhotoTitleHtml(p: NotePhoto): string {
  const link = p.source
    ? ` <a href="${escapeHtml(p.source)}" target="_blank" rel="noopener"${i18nAttrs("notePhoto.source")}>${escapeHtml(t("notePhoto.source"))}</a>`
    : "";
  return (
    `<button class="note-photo-mini${wide(p)}" data-pagefind-ignore ${openAttrs}>${pictureHtml(p, "12rem", "")}</button>` +
    `<div class="note-photo-full${wide(p)}" id="note-photo-full" popover role="dialog" aria-label="${escapeHtml(p.caption)}" data-pagefind-ignore>` +
    pictureHtml(p, "(min-width: 640px) 34rem, 92vw", p.caption) +
    `<div class="note-photo-text"><div><p>${escapeHtml(p.caption)}</p><p>${escapeHtml(p.credit)}.${link}</p></div>` +
    `<button type="button" popovertarget="note-photo-full" popovertargetaction="hide"${i18nAttrs("notePhoto.close")}>${escapeHtml(t("notePhoto.close"))}</button></div></div>`
  );
}
