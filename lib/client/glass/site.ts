// The site's liquid glass: the kit of bilalgursen/liquid-glass (./layer.ts,
// ./engine.ts, ./dom-snapshot.ts, MIT) put on the floating chrome (phone tab
// bar, its search button and mini player, the title pill at the top
// of a phone screen, the note's reading bar and the phone
// note's top pill and buttons). One WebGL2 context draws every piece: it paints the page
// behind each one into a texture and bends it at the rim, in every browser
// with WebGL2 (Safari included, where the old SVG lens never drew).
//
// Every piece is the kit's clear glass (GlassLayer: the rim bending the page,
// colour split, light and shadow), smoked: a grey veil, `--glass-tint`
// (phone/base.css: a pale cool grey on a light page, near black on a dark
// one, so the labels keep their tone), covering 45% of it (62% for dark
// glass, or white labels wash out over a pale card), a 4 px softening and
// a slightly muted page behind (saturation 0.8). The page still shows
// through, colours included, but dimmed, as through smoked glass: at a 15%
// white tint and 1.5 px the glass read as too transparent. The frosted look
// (6 px, 40% white) read as grey plastic, and fully clear glass (no blur)
// let the text behind fight the labels. The
// rim mirrors half of what lies around it (`mirror: 0.5`): a hint of a card's
// colour, not a blob. A bar holds still under the finger (it holds controls
// of its own); a button swells when pressed. The kit's GlassCard (70% tint,
// 5 px frost, a radial bend) read as flat paper. Until the first frame, and
// for good without WebGL2, the element keeps the CSS glass of
// phone/base.css `.glass`.

import { attachGlass, type GlassOptions } from "./layer";

/** The smoked clear glass every bar and button shares: the grey veil
 *  (`--glass-tint`, by theme in phone/base.css), its cover, the softening
 *  and a slightly muted page behind. */
const SMOKE = {
  tint: 0.45,
  blur: 4,
  optics: { mirror: 0.5, saturation: 0.8, dark: { tint: 0.62 } },
} satisfies GlassOptions;

/** The looks, by what the glass is. */
export const GLASS_LOOKS = {
  /** A bar or a pill (tab bar, mini player, the note's reading bar, the
   *  phone note's section pill, the title pill at the top):
   *  clear glass that holds still. */
  bar: { ...SMOKE, swell: false, pull: false },
  /** A round button on its own (search, the phone note's buttons): the same
   *  glass; it swells when pressed. */
  button: { ...SMOKE, pull: false },
  /** The chat's composer pill on a phone: the bar's glass over the
   *  conversation, which is a fixed panel above the page: its backdrop is
   *  the panel (.gc), never the page beneath it. */
  chat: { ...SMOKE, swell: false, pull: false, backdrop: ".gc" },
  /** A button with a fill of its own (the green "next note"): GlassButton,
   *  tinted (the glass takes the host's background colour). */
  tinted: { material: "tinted", pull: false },
} satisfies Record<string, GlassOptions>;

export type GlassLook = keyof typeof GLASS_LOOKS;

/** Makes `el` liquid glass with one of the site's looks. Returns the cleanup. */
export function liquidGlass(el: HTMLElement | null | undefined, look: GlassLook): () => void {
  if (!el || typeof window === "undefined") return () => {};
  if (matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more)").matches) return () => {};
  return attachGlass(el, GLASS_LOOKS[look]);
}
