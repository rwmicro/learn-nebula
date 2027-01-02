"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { t } from "@/lib/i18n";
import { MENU, MENU_MORE } from "@/lib/site";
import { useLocale } from "@/lib/client/use-locale";
import { useReviewDue } from "@/components/account/AccountChip";
import { FamilyIcon } from "@/components/ui/FamilyIcon";
import { liquidGlassLater as liquidGlass } from "@/lib/client/glass/load";
import {
  CHANGE_EVENT,
  NOW_KEY,
  STORAGE_KEY,
  loadNow,
  loadStore,
  nowPlaying,
} from "@/lib/reading-progress";
import type { PathFamily } from "@/lib/path-family";
import {
  LENS,
  atRest,
  jelly,
  releaseSlot,
  rubberBand,
  stepSpring,
  type Spring,
} from "@/lib/tab-lens";

// The phone tab bar: a floating "liquid glass" capsule with the three places
// a reader goes back to (Accueil, Parcours, Notes), "Plus", which opens the rest
// of the desktop menu above the bar (Réviser, Jouer… lib/site.ts), and a round
// glass button beside it that opens the command palette (wired by
// /js/palette.js through data-palette-open). Phones only (global.css
// `.tabbar`, under 640px); the site bar keeps the menu on wider screens.
//
// A note has its own bottom toolbar instead (lib/node/note-app.ts), at the same
// height, so the other floating buttons (assistant, "Remonter"…) keep their
// place above it (app.css, --gk-tabbar-h).
//
// As on iOS 26, the current tab sits under a glass pill. Pressing the bar
// lifts it into a larger clear lens over the pressed tab; holding on, the
// finger drags it from tab to tab, the tab under it lights up, and letting go
// opens that tab (a quick flick carries it one tab further). The lens moves
// on springs and is soft like gel: it stretches behind as it speeds up,
// squishes as it lands, and meets a rubber band past either end
// (lib/tab-lens.ts, after UIKit's own lens). A plain tap still just follows
// the link, the lens gliding to the tab meanwhile.
//
// Scrolling down, the bar shrinks to the current tab and a mini player takes
// the middle, as in Apple Music on iOS 26: the note being read (gkNow,
// written by public/js/reading-state.js), its progress ring and a play
// button that resumes it. Scrolling back up (or a tap on the shrunk tab)
// brings the whole bar back.
//
// The glass is drawn by lib/client/glass (the liquid-glass kit's WebGL2 shader,
// which bends the page passing under the rim, in every browser); until its
// first frame, or without WebGL2, it is app.css `.glass` with its drop
// shadows on their own elements here (.tabbar-shadow).

type Tab = {
  key: string;
  /** None: the tab opens the "Plus" panel instead of a page. */
  href?: string;
  icon: React.ReactNode;
  match: (p: string) => boolean;
};

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

// The Notes tab (app/notes/) also holds the views Explorer used to: graph,
// timeline, map, themes…, so it stays lit on their pages.
const NOTES = [
  "/notes/",
  "/explorer/",
  "/graph/",
  "/frise/",
  "/carte/",
  "/themes/",
  "/jardin/",
  "/disciplines/",
  "/donnees/",
  "/hasard/",
];

/** Where "Plus" is the current tab: its links, and what opens from them. */
const MORE = [
  "/cartes/",
  ...MENU_MORE.map((l) => l.href),
  "/duel/",
  "/terminal/",
  "/compte/",
];

const TABS: Tab[] = [
  {
    key: "tabbar.home",
    href: "/",
    match: (p) => p === "/",
    icon: (
      <svg viewBox="0 0 24 24" {...stroke}>
        <path d="M12 21v-7" />
        <path
          className="tabbar-fill"
          d="M12 14C7 14 4.5 11 4.5 6.5 9 6.5 12 9 12 14Z"
        />
        <path
          className="tabbar-fill"
          d="M12 12c0-4.5 3-7.5 7.5-7.5 0 4.5-3 7.5-7.5 7.5Z"
        />
      </svg>
    ),
  },
  {
    key: "tabbar.parcours",
    href: "/parcours/",
    match: (p) => p.startsWith("/parcours/"),
    icon: (
      <svg viewBox="0 0 24 24" {...stroke}>
        <circle cx="6" cy="19" r="2" />
        <circle cx="18" cy="5" r="2" />
        <path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16" />
      </svg>
    ),
  },
  {
    key: "tabbar.notes",
    href: "/notes/",
    match: (p) => NOTES.some((x) => p.startsWith(x)),
    icon: (
      <svg viewBox="0 0 24 24" {...stroke}>
        <path
          className="tabbar-fill"
          d="M4 19.5V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v14.5"
        />
        <path d="M9 19.5V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v12.5" />
        <path d="m14.6 7.4 2.8-.8a1 1 0 0 1 1.2.7l3 11.3" />
        <path d="M3 20h18" />
      </svg>
    ),
  },
  {
    key: "tabbar.more",
    match: (p) => MORE.some((x) => p.startsWith(x)),
    icon: (
      <svg viewBox="0 0 24 24" {...stroke}>
        {[4, 14].flatMap((x) =>
          [4, 14].map((y) => (
            <rect
              key={`${x}-${y}`}
              className="tabbar-fill"
              x={x}
              y={y}
              width="6"
              height="6"
              rx="1.8"
            />
          )),
        )}
      </svg>
    ),
  },
];
const MORE_TAB = TABS.findIndex((tab) => !tab.href);

/** The "Plus" panel: every link of the site menu without a tab of its own. */
const PANEL = [...MENU, ...MENU_MORE].filter(
  (l) => !TABS.some((tab) => tab.href === l.href),
);
const PANEL_ICONS: Record<string, React.ReactNode> = {
  "/cartes/": (
    <>
      <rect x="3" y="7" width="13" height="14" rx="2" />
      <path d="M8 3h11a2 2 0 0 1 2 2v12" />
    </>
  ),
  // A chess pawn.
  "/echecs/": (
    <>
      <circle cx="12" cy="6.5" r="3.2" />
      <path d="M9 10.5h6M10.4 10.5c0 3.4-.9 5.3-2.9 7h9c-2-1.7-2.9-3.6-2.9-7M6 20.5h12" />
    </>
  ),
  "/parler/": (
    <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  ),
  "/progression/": <path d="M4 20h16M7 16v-4M12 16V6M17 16V9" />,
  "/defis/": (
    <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8" />
  ),
};

/** .tabbar-bar's padding, in px. */
const PAD = 4;
/** Pixels a finger moves before a press becomes a slide. */
const SLOP = 8;
/** Scrolled past this, scrolling down shrinks the bar; above it, it is whole. */
const COMPACT_FROM = 160;

type Playing = ReturnType<typeof nowPlaying>;

/** The note being read, kept in step with this tab and the others. */
function useNowPlaying(): Playing {
  const [playing, setPlaying] = useState<Playing>(null);
  useEffect(() => {
    const load = () => setPlaying(nowPlaying(loadNow(), loadStore()));
    load();
    const onStorage = (e: StorageEvent) => {
      if (e.key === NOW_KEY || e.key === STORAGE_KEY || e.key === null) load();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", load);
    window.addEventListener(CHANGE_EVENT, load);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", load);
      window.removeEventListener(CHANGE_EVENT, load);
    };
  }, []);
  return playing;
}

/** Shrinks on the way down, comes back on the way up or near the top. */
function useCompact(path: string): [boolean, (v: boolean) => void] {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    setCompact(false);
    let last = window.scrollY;
    let queued = false;
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const y = window.scrollY;
        const dy = y - last;
        if (y < COMPACT_FROM) setCompact(false);
        else if (dy > 6) setCompact(true);
        else if (dy < -10) setCompact(false);
        if (Math.abs(dy) > 6 || y < COMPACT_FROM) last = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [path]);
  return [compact, setCompact];
}

export function MobileTabBar() {
  const locale = useLocale();
  const raw = usePathname() ?? "/";
  const path = raw.endsWith("/") ? raw : `${raw}/`;
  const due = useReviewDue();
  const current = TABS.findIndex((tab) => tab.match(path));

  const barRef = useRef<HTMLUListElement>(null);
  // The slide: where the finger is (x in the bar), and whether it moved far
  // enough to be one. `picked` holds the tab chosen on release while its
  // page loads, so the pill is already there.
  const press = useRef<{
    id: number;
    x0: number;
    moved: boolean;
    x: number;
    t: number;
    v: number;
  } | null>(null);
  // When the last slide ended: the browser's own click after it is dropped.
  const slidEnd = useRef(-Infinity);
  // The lens is drawn by a frame loop (below), not by React: its springs,
  // what it heads for, and whether a finger holds or drags it.
  const pillRef = useRef<HTMLLIElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  const lens = useRef({
    lead: { x: 0, v: 0 } as Spring,
    trail: { x: 0, v: 0 } as Spring,
    lift: { x: 0, v: 0 } as Spring,
    dir: 1,
    ready: false,
    // On its way to a tab a finger picked (a tap, a slide let go): it stays
    // lifted until it lands. Any other move (a resize, a new page) glides flat.
    travel: false,
    down: false,
    dragging: false,
    finger: 0,
    raf: 0,
    last: 0,
  });
  // Lifted (the clear lens, its magnified row) and the tab under it: React
  // state, changed only when they flip.
  const [lifted, setLifted] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  // Remembered with the page it was picked on: once the new page is here,
  // the pill follows the real current tab again.
  const [picked, setPicked] = useState<{ i: number; from: string } | null>(
    null,
  );
  const [width, setWidth] = useState(0);
  const [scrolledDown, setCompact] = useCompact(path);
  // The "Plus" panel.
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  // Only a page under one of the tabs shrinks the bar to it.
  const compact = scrolledDown && current >= 0 && !moreOpen;
  const playing = useNowPlaying();
  const searchRef = useRef<HTMLButtonElement>(null);
  const miniRef = useRef<HTMLAnchorElement>(null);

  // The liquid glass (lib/client/glass; the CSS glass until it draws).
  useEffect(() => {
    const off = [
      liquidGlass(barRef.current, "bar"),
      liquidGlass(searchRef.current, "button"),
    ];
    return () => off.forEach((f) => f());
  }, []);
  // Escape closes "Plus" (focus back on its tab); so do scrolling the page and
  // leaving it, or Back would bring it back open (bfcache). A tap anywhere
  // else is caught by .tabbar-scrim, so it closes the panel and nothing more.
  useEffect(() => {
    if (!moreOpen) return;
    const close = () => setMoreOpen(false);
    const from = window.scrollY;
    const onScroll = () => {
      if (Math.abs(window.scrollY - from) > 24) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      moreBtnRef.current?.focus();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("keydown", onKey);
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("pagehide", close);
    };
  }, [moreOpen]);
  const hasMini = !!playing;
  useEffect(() => {
    if (!hasMini || !miniRef.current) return;
    return liquidGlass(miniRef.current, "bar");
  }, [hasMini]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => setWidth(bar.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  const cell = width ? (width - 2 * PAD) / TABS.length : 0;
  // In Arabic the grid runs right to left: tab i sits in the mirrored slot,
  // while the pill is still placed from the bar's left edge.
  const rtl = locale === "ar";
  const slot = (i: number) => (rtl ? TABS.length - 1 - i : i);
  const tabAt = (x: number) =>
    slot(
      Math.max(
        0,
        Math.min(TABS.length - 1, Math.floor((x - PAD) / (cell || 1))),
      ),
    );
  const localX = (e: React.PointerEvent) =>
    e.clientX - (barRef.current?.getBoundingClientRect().left ?? 0);
  const shown =
    hover ??
    (moreOpen ? MORE_TAB : picked?.from === path ? picked.i : current);
  // Where the lens rests when no finger drags it: on its tab's slot.
  const slotX = (i: number) => PAD + slot(i) * cell;
  const restAt = shown >= 0 ? slotX(shown) : PAD;
  // What the frame loop reads of the layout, kept current by an effect.
  const geom = useRef({ cell: 0, width: 0, restAt: PAD, rtl: false });
  const kickRef = useRef<() => void>(() => {});
  const kick = () => kickRef.current();

  useEffect(() => {
    const slotOf = (i: number, rtl: boolean) => (rtl ? TABS.length - 1 - i : i);
    // One frame of the lens: step its springs, draw it, and go on until it rests.
    const frame = (now: number) => {
      const L = lens.current;
      const { cell, width, restAt, rtl } = geom.current;
      const slot = (i: number) => slotOf(i, rtl);
      const pill = pillRef.current;
      L.raf = 0;
      if (!pill || !cell) return;
      const dt = L.last ? Math.min(0.05, (now - L.last) / 1000) : 1 / 60;
      L.last = now;
      const lo = PAD;
      const hi = width - PAD - cell;
      const target = L.dragging
        ? rubberBand(L.finger - cell / 2, lo, hi, cell * LENS.overdrag)
        : restAt;
      const liftTo =
        L.down ||
        L.dragging ||
        (L.travel && Math.abs(L.lead.x - restAt) > cell * 0.05)
          ? 1
          : 0;
      if (!L.ready || matchMedia("(prefers-reduced-motion: reduce)").matches) {
        L.lead = { x: target, v: 0 };
        L.trail = { x: target, v: 0 };
        L.lift = { x: L.ready ? liftTo : 0, v: 0 };
        L.ready = true;
      } else {
        stepSpring(L.lead, target, L.dragging ? LENS.track : LENS.land, dt);
        stepSpring(
          L.trail,
          target,
          L.dragging ? LENS.trailDrag : LENS.trailLand,
          dt,
        );
        stepSpring(L.lift, liftTo, LENS.lift, dt);
      }
      if (Math.abs(L.lead.v) > 30) L.dir = Math.sign(L.lead.v);
      const j = jelly(L.lead.x, L.trail.x, L.dir, cell, L.dragging);
      const th = Math.max(0, L.lift.x);
      const sx = 1 + LENS.liftX * th;
      const sy = (1 + LENS.liftY * th) * j.scaleY;
      pill.style.width = `${j.width}px`;
      pill.style.transform = `translateX(${j.left}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
      if (lensRef.current)
        lensRef.current.style.transform = `translateX(${PAD - j.left}px)`;
      const up = th > 0.04;
      setLifted(up);
      // The tab under the lens's middle lights up while a finger drags it.
      if (L.dragging) {
        const i = slot(
          Math.max(
            0,
            Math.min(
              TABS.length - 1,
              Math.floor((L.lead.x + cell / 2 - PAD) / cell),
            ),
          ),
        );
        setHover((h) => {
          if (h != null && h !== i && L.dragging) navigator.vibrate?.(6);
          return i;
        });
      }
      const resting =
        atRest(L.lead, target) &&
        atRest(L.trail, target) &&
        atRest(L.lift, liftTo, 0.01);
      if (resting && !L.down && !L.dragging) {
        L.last = 0;
        L.travel = false;
        return;
      }
      L.raf = requestAnimationFrame(frame);
    };
    const L = lens.current;
    kickRef.current = () => {
      if (!L.raf) L.raf = requestAnimationFrame(frame);
    };
    return () => {
      cancelAnimationFrame(L.raf);
      L.raf = 0;
      kickRef.current = () => {};
    };
  }, []);
  // A new resting place (a new page, a picked tab, a resize) moves the lens there.
  useEffect(() => {
    // A new size (fonts, rotation): the lens is put in place, not moved.
    if (cell !== geom.current.cell) lens.current.ready = false;
    geom.current = { cell, width, restAt, rtl };
    if (width > 0) kickRef.current();
  }, [cell, width, restAt, rtl]);

  const onDown = (e: React.PointerEvent<HTMLUListElement>) => {
    if (compact) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const x = localX(e);
    press.current = {
      id: e.pointerId,
      x0: x,
      moved: false,
      x,
      t: e.timeStamp,
      v: 0,
    };
    // Pressed: the lens lifts and glides over the pressed tab.
    const L = lens.current;
    L.down = true;
    L.finger = x;
    setHover(tabAt(x));
    kick();
  };
  const onMove = (e: React.PointerEvent<HTMLUListElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const x = localX(e);
    if (!p.moved && Math.abs(x - p.x0) < SLOP) return;
    if (!p.moved) {
      p.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    // The finger's speed, smoothed, for a flick on release.
    const dt = Math.max(1, e.timeStamp - p.t) / 1000;
    p.v = 0.7 * ((x - p.x) / dt) + 0.3 * p.v;
    p.x = x;
    p.t = e.timeStamp;
    const L = lens.current;
    L.dragging = true;
    L.finger = x;
    kick();
  };
  const onUp = (e: React.PointerEvent<HTMLUListElement>) => {
    const p = press.current;
    press.current = null;
    const L = lens.current;
    L.down = false;
    L.travel = true;
    L.dragging = false;
    if (!p) return;
    if (!p.moved) {
      // A tap: its link opens the tab (the click), the lens rests on it meanwhile.
      const i = tabAt(localX(e));
      setHover(null);
      if (i !== current && i !== MORE_TAB) setPicked({ i, from: path });
      kick();
      return;
    }
    // A slide: the lens lands where it was let go, a flick carrying it one tab on.
    const still = e.timeStamp - p.t > 80;
    const i = slot(
      releaseSlot(L.lead.x, still ? 0 : p.v, cell, PAD, TABS.length),
    );
    setHover(null);
    slidEnd.current = e.timeStamp;
    kick();
    if (i === MORE_TAB) {
      setMoreOpen(true);
      return;
    }
    if (i === current) {
      setPicked(null);
      return;
    }
    setPicked({ i, from: path });
    // Follow the tab's own link, so it opens like a tap would.
    barRef.current
      ?.querySelectorAll<HTMLElement>("li > .tabbar-tab")
      [i]?.click();
  };
  const onCancel = () => {
    press.current = null;
    lens.current.down = false;
    lens.current.travel = true;
    lens.current.dragging = false;
    setHover(null);
    kick();
  };

  // The cards due: on "Plus", then on its "Réviser" once open.
  const badge = due && due.n > 0 && (
    <span className="tabbar-badge">
      {due.n > 99 ? "99+" : due.n}
      <span className="sr-only"> {t("tabbar.due", undefined, locale)}</span>
    </span>
  );

  if (path.startsWith("/admin/") || path.startsWith("/posts/")) return null;

  return (
    <nav
      className={`tabbar${compact ? " is-compact" : ""}${playing ? " has-mini" : ""}`}
      aria-label={t("tabbar.aria", undefined, locale)}
      data-pagefind-ignore
    >
      <span className="tabbar-shadow tabbar-shadow-bar" aria-hidden="true" />
      <span className="tabbar-shadow tabbar-shadow-search" aria-hidden="true" />
      {playing && (
        <span className="tabbar-shadow tabbar-shadow-mini" aria-hidden="true" />
      )}
      <ul
        ref={barRef}
        className={`tabbar-bar glass${lifted ? " is-sliding" : ""}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onClickCapture={(e) => {
          // The click that ends a slide is not a tap on the tab it started
          // on (the tab's link is followed in onUp instead).
          if (e.isTrusted && e.timeStamp - slidEnd.current < 500)
            e.preventDefault();
          // Shrunk: a tap on the one tab left brings the whole bar back.
          if (compact) {
            e.preventDefault();
            setCompact(false);
          }
        }}
      >
        {shown >= 0 && (
          <li
            ref={pillRef}
            className="tabbar-pill"
            aria-hidden="true"
            style={
              width > 0
                ? // Measured: the frame loop draws it (left, width, gel, lift).
                  undefined
                : // Before the bar is measured (the exported HTML, the first
                  // frame of a page): the same place in CSS, so the pill is
                  // there when a view transition captures the new page and
                  // can glide to it from the old one (palette.css).
                  {
                    width: `calc((100% - ${2 * PAD}px) / ${TABS.length})`,
                    transform: `translateX(calc(${PAD}px + ${slot(shown) * 100}%))`,
                  }
            }
          >
            {/* The lens magnifies the tabs under it: a copy of the row, lined
                up with the real one, scaled with the pill (every browser). */}
            {lifted && (
              <span
                ref={lensRef}
                className="tabbar-lens"
                style={{ width: width - 2 * PAD }}
              >
                {TABS.map((tab, i) => (
                  <span
                    key={tab.key}
                    className={`tabbar-tab${i === shown ? " is-lit" : ""}`}
                  >
                    <span className="tabbar-icon">{tab.icon}</span>
                    <span className="tabbar-label">
                      {t(tab.key, undefined, locale)}
                    </span>
                  </span>
                ))}
              </span>
            )}
          </li>
        )}
        {TABS.map((tab, i) => {
          const on = tab.match(path);
          if (!tab.href)
            return (
              <li key={tab.key}>
                <button
                  ref={moreBtnRef}
                  type="button"
                  className={`tabbar-tab${i === shown ? " is-lit" : ""}${i === current ? " is-current" : ""}`}
                  aria-expanded={moreOpen}
                  aria-controls="tabbar-more"
                  onClick={(e) => {
                    // The end of a slide, or a tap on the shrunk bar (above).
                    if (!e.defaultPrevented) setMoreOpen((v) => !v);
                  }}
                >
                  <span className="tabbar-icon" aria-hidden="true">
                    {tab.icon}
                  </span>
                  <span className="tabbar-label">
                    {t(tab.key, undefined, locale)}
                  </span>
                  {!moreOpen && badge}
                </button>
              </li>
            );
          return (
            <li key={tab.key}>
              <a
                href={tab.href}
                className={`tabbar-tab${i === shown ? " is-lit" : ""}${i === current ? " is-current" : ""}`}
                draggable={false}
                aria-current={on ? "page" : undefined}
              >
                <span className="tabbar-icon" aria-hidden="true">
                  {tab.icon}
                </span>
                <span className="tabbar-label">
                  {t(tab.key, undefined, locale)}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {/* On click, not on press: a scrim gone by then would let the click
          through to the link under it. */}
      {moreOpen && (
        <div
          className="tabbar-scrim"
          aria-hidden="true"
          onClick={() => setMoreOpen(false)}
        />
      )}
      <div
        id="tabbar-more"
        className="tabbar-more"
        hidden={!moreOpen}
      >
        <ul>
          {PANEL.map((l) => (
            <li key={l.href}>
              <a
                href={l.href === "/cartes/" && due ? due.href : l.href}
                aria-current={path.startsWith(l.href) ? "page" : undefined}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke}>
                  {PANEL_ICONS[l.href]}
                </svg>
                {t(l.name, undefined, locale)}
                {l.href === "/cartes/" && badge}
              </a>
            </li>
          ))}
        </ul>
      </div>
      {playing && (
        <a
          ref={miniRef}
          className="tabbar-mini glass"
          href={`/posts/${playing.note.s}/#reprendre`}
          data-family={playing.note.f}
          aria-label={t(
            "tabbar.resumeAria",
            { title: playing.note.title },
            locale,
          )}
          tabIndex={compact ? 0 : -1}
          aria-hidden={compact ? undefined : true}
        >
          <span
            className="tabbar-mini-ring"
            style={{ "--p": playing.progress } as React.CSSProperties}
            aria-hidden="true"
          >
            <FamilyIcon
              family={(playing.note.f as PathFamily | undefined) ?? null}
            />
          </span>
          <span className="tabbar-mini-text">
            <b>{playing.note.title}</b>
            <small>{t("tabbar.left", { m: playing.left }, locale)}</small>
          </span>
          <span className="tabbar-mini-play" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5.5v13l10.5-6.5z" />
            </svg>
          </span>
        </a>
      )}
      <button
        ref={searchRef}
        type="button"
        className="tabbar-search glass"
        data-palette-open
        aria-haspopup="dialog"
        aria-label={t("palette.openAria", undefined, locale)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" {...stroke} strokeWidth={2}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
    </nav>
  );
}
