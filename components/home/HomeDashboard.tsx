"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { t, disciplineKey, levelNameIn, pathName } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { useHomeDataState, useReadingStore } from "@/components/home/HomeContent";
import { useReviewDue } from "@/components/account/AccountChip";
import { FamilyIcon, glyphStroke as s } from "@/components/ui/FamilyIcon";
import { ACTIVITY_KEY, calendarDays, currentRun, loadActivity, localDay } from "@/lib/personal";
import { loadStore, type ReadingStore } from "@/lib/reading-progress";
import type { HomeData } from "@/lib/node/home-data";
import type { PathFamily } from "@/lib/path-family";
import { paintingFor, paintingText } from "@/lib/paintings";
import { daysAgo, loadAllNoteDecks, NOTE_PREFIX, retentionBySlug, type Retention } from "@/lib/note-quiz";
import { dayKey, daysBetween } from "@/lib/srs";
import { HomeChess, type HomeChessData } from "@/components/home/HomeChess";
import { HomeTalk, type HomeTalkLang } from "@/components/home/HomeTalk";
import { HomeWord, type HomeWordLang } from "@/components/home/HomeWord";
import { srcSet } from "@/lib/responsive-image";
import { RESUME_KEY, type ResumeSnap } from "@/lib/home-resume";
import { homeSlots, KEPT_KEY, keptRest, type HomeKept } from "@/lib/home-kept";
import { STORAGE_KEY as READING_KEY } from "@/lib/reading-progress";
import { HomePainting } from "@/components/home/HomePainting";

// The home as an app dashboard, on phones only (app.css hides it from 640px,
// and hides there the masthead it replaces). From the top: the date and a
// greeting; then, for a reader past a glance (a note read, a card
// answered), Pissarro's garden as a band, the next step of the reading path
// in progress in a plain card (its discipline's picture as the thumbnail)
// and the week in one line; for anyone else, the painting with the quote
// and three ways in (a second visit adds one line back to the note last
// opened). Then the other paths under way; paths to discover, mixing the
// disciplines; the word and the note of the day; chess and the spoken
// partner side by side; the latest notes. Everything personal is read from
// this browser after hydration, so the first paint is the welcome card,
// except for a reader the <head> bootstrap marked as returning
// (lib/returning.ts): they get the band and an empty card until it is known.

export interface DashRecent {
  title: string;
  href: string;
  discipline: string;
  family: PathFamily | null;
  minutes: number;
  /** Written or tended in the two weeks before the build. */
  fresh: boolean;
}

export interface DashPath {
  slug: string;
  name: string;
  family: PathFamily | null;
  /** Its notes' slugs, to count the ones read. */
  slugs: string[];
  /** What the path aims at (`cible:` of its `parcours:` block). */
  cible?: string;
  /** Its levels (lib/path-levels.ts), named as on its road: each covers
   *  `slugs.slice(from, to)`. Positions, not the slugs again, because this
   *  prop is serialised into the home page's HTML. */
  levels: { n: number; name: string; from: number; to: number }[];
}

/** Answered questions, and those due again, by note slug (this browser). */
export function useRetention(): Map<string, Retention> {
  const [m, setM] = useState<Map<string, Retention>>(new Map());
  useEffect(() => {
    const load = () => {
      try {
        setM(retentionBySlug(loadAllNoteDecks(localStorage), dayKey()));
      } catch {
        /* storage blocked: nothing to refresh */
      }
    };
    load();
    const onStorage = (e: StorageEvent) => e.key?.startsWith(NOTE_PREFIX) && load();
    window.addEventListener("storage", onStorage);
    window.addEventListener("gk:quiz-change", load);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("gk:quiz-change", load);
    };
  }, []);
  return m;
}

/** A note the "note du jour" can show: one a day, picked by the date. */
export interface DashDayNote {
  title: string;
  href: string;
  discipline: string;
  family: PathFamily | null;
  minutes: number;
  excerpt: string;
  /** A longer opening, for the desktop card. */
  lede?: string;
  /** Its first section titles (desktop "Dans cette note"). */
  toc?: string[];
  /** Its `[!quiz]` cards. */
  questions?: number;
  /** The reading path it belongs to. */
  path?: { slug: string; name: string };
}

/** Notes read a day that fill the "notes lues aujourd'hui" count. */
export const DAILY_GOAL = 3;

const Chevron = () => (
  <svg className="dash-chev" viewBox="0 0 24 24" aria-hidden="true" {...s} strokeWidth={2.4}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);

const Play = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M8 5.5v13l10.5-6.5z" />
  </svg>
);

/** The path to pick up: among those started and not finished, the one whose
 *  notes were last visited; its next step is its first unread note, with how
 *  far into it the reader got and the minutes left. */
export function resumePath(data: HomeData | null, store: ReadingStore) {
  if (!data) return null;
  let best: { last: number; path: HomeData["paths"][number] } | null = null;
  for (const p of data.paths) {
    let read = 0;
    let last = 0;
    for (const [slug] of p.notes) {
      const e = store[slug];
      if (!e) continue;
      if (e.r != null) read++;
      last = Math.max(last, e.t ?? 0, e.r ?? 0);
    }
    if (last === 0 || read === p.notes.length) continue;
    if (!best || last > best.last) best = { last, path: p };
  }
  if (!best) return null;
  const { path } = best;
  const i = path.notes.findIndex(([slug]) => store[slug]?.r == null);
  const [slug, title, minutes] = path.notes[i];
  const read = path.notes.filter(([x]) => store[x]?.r != null).length;
  const pct = Math.min(99, Math.round((store[slug]?.p ?? 0) / 10));
  const left = Math.max(1, Math.round(minutes * (1 - pct / 100)));
  return { path, slug, title, pct, left, step: i + 1, total: path.notes.length, read };
}

/** "Arabe libanais : des premiers mots à la culture" → "Arabe libanais". */

/** The note last opened in this browser, with its title from the home's
 *  tree: what a second visit offers to go back to, as one line rather than
 *  a path to resume (a glance is not a commitment). */
export function lastOpened(data: HomeData | null, store: ReadingStore) {
  if (!data) return null;
  let best: [string, number] | null = null;
  for (const [slug, e] of Object.entries(store)) if (!best || (e.t ?? 0) > best[1]) best = [slug, e.t ?? 0];
  if (!best) return null;
  const href = `/posts/${best[0]}/`;
  const find = (nodes: HomeData["tree"]): string | null => {
    for (const n of nodes) {
      if (n.type === "note" && n.href === href) return n.title;
      if (n.type === "dir") {
        const t = find(n.children);
        if (t) return t;
      }
    }
    return null;
  };
  const title = find(data.tree);
  return title ? { href, title, t: best[1] } : null;
}

/** The share of a path read, the current note's progress counting as part
 *  of its step, 0–100. */
export function pathShare(read: number, total: number, pct: number) {
  return Math.min(100, (100 * (read + pct / 100)) / total);
}

/** Round robin over the colour families, so the row never shows the same
 *  family twice in a row while others remain. */
export function mixFamilies<T extends { family: PathFamily | null }>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const k = it.family ?? "";
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  const out: T[] = [];
  const queues = [...groups.values()];
  while (out.length < items.length) {
    for (const q of queues) {
      const x = q.shift();
      if (x) out.push(x);
    }
  }
  return out;
}

export const LOCALE_TAG: Record<string, string> = { fr: "fr-FR", en: "en-GB", es: "es-ES", zh: "zh-CN", ar: "ar", id: "id-ID" };

/** Monday-first days of this week, as local "YYYY-MM-DD". */
export function thisWeek(now: Date): string[] {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    return localDay(x);
  });
}

export interface Personal {
  now: Date;
  run: number;
  days: Record<string, { r: number; c: number }>;
  readToday: number;
  fresh: boolean;
  /** A note finished, or a card or question answered, here: past a glance. */
  regular: boolean;
}

export function usePersonal(store: ReadingStore): Personal | null {
  const [p, setP] = useState<Personal | null>(null);
  useEffect(() => {
    const load = () => {
      try {
        const st = loadStore();
        const reads = Object.values(st)
          .map((e) => e.r)
          .filter((r): r is number => typeof r === "number");
        const activity = loadActivity();
        const days = calendarDays(activity, reads);
        const today = localDay();
        setP({
          now: new Date(),
          run: currentRun(days),
          days,
          readToday: reads.filter((r) => localDay(new Date(r * 1000)) === today).length,
          fresh: Object.keys(st).length === 0 && Object.keys(activity).length === 0,
          regular: reads.length > 0 || Object.keys(activity).length > 0,
        });
      } catch {
        setP({ now: new Date(), run: 0, days: {}, readToday: 0, fresh: true, regular: false });
      }
    };
    load();
    window.addEventListener("gk:activity", load);
    window.addEventListener("gk:progress-synced", load);
    return () => {
      window.removeEventListener("gk:activity", load);
      window.removeEventListener("gk:progress-synced", load);
    };
  }, [store]);
  return p;
}

/** Whether the home knows what to show: this browser's progress is read and,
 *  unless it is empty, /home-data.json has landed (or failed), since the path
 *  in progress is found in it. Given up waiting after `patience` ms. */
export function useHomeSettled(me: Pick<Personal, "fresh"> | null, dataDone: boolean, patience = 2000): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setLate(true), patience);
    return () => clearTimeout(id);
  }, [patience]);
  return late || (!!me && (me.fresh || dataDone));
}

// The slots filled before hydration (lib/home-kept.ts). The first script
// computes all three, in the reader's language (the message bundles load
// blocking in <head>), and fills its own; the others take theirs. In the
// browser React only needs to leave them as they are.
const SLOT = "document.currentScript.parentNode.innerHTML=";
const slotHtml = (js: string) => ({ __html: typeof window === "undefined" ? `<script>try{${js.replace(/<\/(?=script)/gi, "<\\/")}}catch(e){}</script>` : "" });
const HELLO_SLOT = slotHtml(
  `var L=localStorage,I=window.__i18n,l=L.getItem("locale");if(!l||!I.assets[l])l=I.detected||I.defaultLocale;` +
    `var S=window.__gkHome=(${homeSlots.toString()})({reading:L.getItem(${JSON.stringify(READING_KEY)}),activity:L.getItem(${JSON.stringify(ACTIVITY_KEY)}),kept:L.getItem(${JSON.stringify(KEPT_KEY)})},I.bundles[l],l,new Date()),H=document.documentElement;` +
    `if(S.kept)H.setAttribute("data-kept",S.kept);if(S.hello){H.setAttribute("data-hello","");${SLOT}S.hello}`,
);
const QUIET_SLOT = slotHtml(`${SLOT}window.__gkHome.quiet`);
const REST_SLOT = slotHtml(`var h=window.__gkHome.rest;if(h)${SLOT}h`);

/** The silhouettes of the first launch without anything kept: two paths under
 *  way, then the row of paths to discover. */
const RestSilhouette = () => (
  <div className="dash-sil" aria-hidden="true">
    <i className="sk sk-h" />
    <ul className="dash-mine">
      {[0, 1].map((i) => (
        <li key={i}>
          <span className="dash-sil-row">
            <i className="sk" />
            <span>
              <i className="sk" />
              <i className="sk" />
            </span>
          </span>
        </li>
      ))}
    </ul>
    <i className="sk sk-h" />
    <div className="dash-sil-disc">
      {[0, 1, 2].map((i) => (
        <i key={i} className="sk" />
      ))}
    </div>
  </div>
);

export function HomeDashboard({
  dataVersion,
  recent,
  paths,
  dayNotes,
  noteCount,
  chess,
  talk,
  words,
}: {
  dataVersion: string;
  recent: DashRecent[];
  /** The reading paths, in the site's order. */
  paths: DashPath[];
  dayNotes: DashDayNote[];
  noteCount: number;
  chess: HomeChessData;
  talk: HomeTalkLang[];
  words: HomeWordLang[];
}) {
  const locale = useLocale();
  const shortName = (p: { slug: string; name: string }) => pathName(p, "title", locale);
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [data, dataDone] = useHomeDataState(dataVersion);
  const store = useReadingStore();
  const due = useReviewDue();
  const me = usePersonal(store);
  // A regular already has last time's home on screen (lib/home-kept.ts):
  // better that than the welcome card for the moment the data takes.
  const settled = useHomeSettled(me, dataDone, me?.regular ? 8000 : 2000);
  const ret = useRetention();

  const resume = useMemo(() => resumePath(data, store), [data, store]);
  const rows = useMemo(
    () =>
      paths.map((p, i) => {
        const read = p.slugs.filter((slug) => store[slug]?.r != null).length;
        return { ...p, read, total: p.slugs.length, i };
      }),
    [paths, store],
  );
  // Under way, furthest along first.
  // Not the one the top card already resumes.
  const mine = rows
    .filter((p) => p.read > 0 && p.read < p.total && p.slug !== resume?.path.slug)
    .sort((a, b) => b.read / b.total - a.read / a.total)
    .slice(0, 3);
  // "À rafraîchir": the levels whose answered questions are due again, the
  // longest unreviewed first; each opens its path, where the chest sheet
  // starts the level review.
  const fading = rows
    .flatMap((p) =>
      p.levels.map((lv) => {
        let due = 0;
        let last: string | null = null;
        for (const s of p.slugs.slice(lv.from, lv.to)) {
          const r = ret.get(s);
          if (!r) continue;
          due += r.due;
          if (r.last && (!last || r.last > last)) last = r.last;
        }
        return { path: p, lv, due, last };
      }),
    )
    .filter((x) => x.due > 0)
    .sort((a, b) => (a.last ?? "").localeCompare(b.last ?? ""));
  const refresh = fading.slice(0, 4);
  const fadingDue = fading.reduce((n, x) => n + x.due, 0);
  const fadingPaths = new Set(fading.map((x) => x.path.slug)).size;
  const todayKey = dayKey();
  // Not started, largest first, then one family after another.
  const discover = mixFamilies(rows.filter((p) => p.read === 0).sort((a, b) => b.total - a.total || a.i - b.i));
  const nextTitle = (slug: string) => {
    const p = data?.paths.find((x) => x.slug === slug);
    return p?.notes.find(([x]) => store[x]?.r == null)?.[1];
  };
  const discName = (name: string) => {
    const k = disciplineKey(name);
    return k ? tr(k) : name;
  };
  const nf = new Intl.NumberFormat(LOCALE_TAG[locale] ?? "fr-FR");

  const hour = me?.now.getHours() ?? 12;
  const greeting = me?.fresh ? "dash.hiFirst" : hour >= 18 || hour < 5 ? "dash.hiEvening" : "dash.hiDay";
  const date = me ? new Intl.DateTimeFormat(LOCALE_TAG[locale] ?? "fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(me.now) : "";
  const dayNote = me && dayNotes.length ? dayNotes[Math.floor(me.now.getTime() / 86_400_000 - me.now.getTimezoneOffset() / 1440) % dayNotes.length] : null;
  const week = me ? thisWeek(me.now) : [];
  const today = me ? localDay(me.now) : "";
  const activeToday = !!me?.days[today] && (me.days[today].r > 0 || me.days[today].c > 0);
  const weekLetters = tr("dash.weekLetters").split("|");
  const art = paintingFor(resume?.path.family, resume?.slug);
  // A path is resumed only once the reader is past a glance (a note read, a
  // card answered); before that, the welcome stays, with one line back to
  // the note last opened.
  const resumeCard = me?.regular ? resume : null;
  const glance = me && !me.fresh && !me.regular ? lastOpened(data, store) : null;

  // Keep what the card says, for the next launch's first paint
  // (lib/home-resume.ts); forget it once the home knows there is none.
  const cardRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const keep = resumeCard
    ? {
        slug: resumeCard.slug,
        k: tr("dash.stepOf", { path: shortName(resumeCard.path), n: resumeCard.step, total: resumeCard.total }),
        t: resumeCard.title,
        lt: tr("dash.minLeft", { m: "{m}" }),
        cta: tr("dash.resumeCta"),
        m: resumeCard.path.notes[resumeCard.step - 1]?.[2] ?? resumeCard.left,
        read: resumeCard.read,
        total: resumeCard.total,
        art: `${art.src}.webp`,
        focus: art.focus,
      }
    : null;
  const keepKey = keep && JSON.stringify(keep);
  useEffect(() => {
    if (!dataDone || !me) return;
    try {
      if (!keepKey) {
        localStorage.removeItem(RESUME_KEY);
        return;
      }
      let at = 0;
      for (const e of Object.values(store)) at = Math.max(at, e.t ?? 0, e.r ?? 0);
      const cs = cardRef.current && getComputedStyle(cardRef.current);
      const fam = (p: string) => cs?.getPropertyValue(p).trim() || undefined;
      const snap: ResumeSnap = { v: 1, lang: locale, at, ...JSON.parse(keepKey), h: fam("--fam-h"), s: fam("--fam-s"), tl: fam("--fam-text-l") };
      localStorage.setItem(RESUME_KEY, JSON.stringify(snap));
    } catch {
      /* storage blocked or full: the next launch shows the grey card */
    }
  }, [dataDone, me, keepKey, store, locale]);
  // And keep the blocks under it, as drawn, for the same first paint
  // (lib/home-kept.ts). After a pause: the cards due and the levels to
  // refresh are read a moment after the rest.
  const hasCard = !!resumeCard;
  useEffect(() => {
    if (!settled || !dataDone || !me) return;
    const id = setTimeout(() => {
      try {
        const root = rootRef.current;
        if (!root || !me.regular) return;
        const since = localDay(new Date(me.now.getTime() - 14 * 86_400_000));
        const blocks = [...root.children].filter((el) => el.classList.contains("dash-held"));
        const kept: HomeKept = {
          v: 1,
          lang: locale,
          card: hasCard,
          days: Object.keys(me.days).filter((d) => d >= since && (me.days[d].r > 0 || me.days[d].c > 0)),
          due: root.querySelector(".dash-quiet-due")?.outerHTML ?? "",
          rest: keptRest(
            blocks.map((el) => ({
              outerHTML: el.outerHTML,
              items: el.classList.contains("dash-disc") ? [...el.children].map((li) => li.outerHTML) : undefined,
            })),
          ),
        };
        localStorage.setItem(KEPT_KEY, JSON.stringify(kept));
      } catch {
        /* storage blocked or full: the next launch shows the silhouettes */
      }
    }, 600);
    return () => clearTimeout(id);
  }, [settled, dataDone, me, hasCard, data, store, ret, due, locale]);
  const dayOn = (d: string) => !!me?.days[d] && (me.days[d].r > 0 || me.days[d].c > 0);
  const weekCount = week.filter(dayOn).length;
  const cap = (x: string) => x.charAt(0).toLocaleUpperCase(LOCALE_TAG[locale] ?? "fr-FR") + x.slice(1);
  const weekDays = (
    <span className="dash-week-days" aria-hidden="true">
      {week.map((d, i) => {
        const on = !!me?.days[d] && (me.days[d].r > 0 || me.days[d].c > 0);
        return (
          <span key={d}>
            <i className={on ? "is-on" : d === today ? "is-now" : undefined}>
              {on && (
                <svg viewBox="0 0 24 24" {...s} strokeWidth={3}>
                  <path d="m5 12.5 4.5 4.5L19 7.5" />
                </svg>
              )}
            </i>
            {weekLetters[i]}
          </span>
        );
      })}
    </span>
  );

  return (
    <section ref={rootRef} className="dash" data-pagefind-ignore data-settled={settled ? "" : undefined}>
      <header className="dash-top">
        {!me && <div className="dash-hello-slot" aria-hidden="true" suppressHydrationWarning dangerouslySetInnerHTML={HELLO_SLOT} />}
        <p className="dash-date">{date || " "}</p>
        <h1 className="dash-hello" data-ready={me ? "" : undefined}>
          {tr(greeting)} <em>{tr(`${greeting}Em`)}</em>
        </h1>
      </header>

      {/* Until then, for a reader the bootstrap marked as regular, the
          band and an empty card where the next step will be (phone/home.css
          shows it only for them, and hides the welcome meanwhile, and the
          .dash-held blocks that change once the path in progress is known). */}
      {(!settled || resumeCard) && (
        <div className={resumeCard ? "dash-band" : "dash-band dash-band--wait"}>
          <HomePainting />
          <small>{tr("dash.credit")}</small>
        </div>
      )}
      {!settled && (
        <div className="dash-wait" aria-hidden="true">
          {/* Filled from the card kept last time when <html> has
              data-resume (lib/home-resume.ts, phone/home.css), else grey. */}
          <div className="dash-next" data-family="">
            <div className="dash-next-top">
              <span className="dash-next-art" />
              <span className="dash-next-tx">
                <small />
                <b />
                <i />
                <i />
              </span>
            </div>
            <div className="dash-progress">
              <span className="dash-line">
                <i />
              </span>
              <span className="dash-wait-left" />
            </div>
            <span className="dash-go">
              <Play />
              <span className="dash-wait-cta" />
            </span>
          </div>
          <div className="dash-quiet" suppressHydrationWarning dangerouslySetInnerHTML={QUIET_SLOT} />
        </div>
      )}

      {/* A regular: the garden's painting stays on top whatever the path
          (its discipline's picture is the card's thumbnail), then the next
          step in a plain card, and the week in one quiet line. */}
      {settled && resumeCard ? (
        <>
          <section ref={cardRef} className="dash-next" data-family={resumeCard.path.family ?? undefined} aria-label={tr("dash.today")}>
            <a className="dash-next-top" href={`/posts/${resumeCard.slug}/#reprendre`} tabIndex={-1}>
              <picture className="dash-next-art">
                <source type="image/avif" srcSet={srcSet(art.src, "avif")} sizes="64px" />
                <img src={`${art.src}.webp`} srcSet={srcSet(art.src, "webp")} sizes="64px" alt="" title={paintingText(art, "credit", locale)} decoding="async" style={{ objectPosition: art.focus }} />
              </picture>
              <span className="dash-next-tx">
                <small>{tr("dash.stepOf", { path: shortName(resumeCard.path), n: resumeCard.step, total: resumeCard.total })}</small>
                <b>{resumeCard.title}</b>
              </span>
            </a>
            <div className="dash-progress" aria-hidden="true">
              <span className="dash-line">
                <i style={{ width: `${pathShare(resumeCard.read, resumeCard.total, resumeCard.pct)}%` }} />
              </span>
              <span>{tr("dash.minLeft", { m: resumeCard.left })}</span>
            </div>
            <a className="dash-go" href={`/posts/${resumeCard.slug}/#reprendre`} aria-label={tr("dash.continueAria", { title: resumeCard.title })}>
              <Play />
              {tr("dash.resumeCta")}
            </a>
          </section>
          <div className="dash-quiet">
            <a href="/defis/">
              <span className="dash-quiet-dots" aria-hidden="true">
                {week.map((d) => (
                  <i key={d} className={dayOn(d) ? "is-on" : d === today ? "is-now" : undefined} />
                ))}
              </span>
              {weekCount === 0 ? tr("dash.weekNone") : tr(weekCount === 1 ? "dash.weekOne" : "dash.weekN", { n: weekCount })}
            </a>
            {due && (
              <a className="dash-quiet-due" href={due.href}>
                {due.n} {tr(due.n === 1 ? "dash.cardsDueOne" : "dash.cardsDue")} ›
              </a>
            )}
          </div>
        </>
      ) : null}

      {!resumeCard && (
        <section className="dash-today dash-welcome" aria-label={tr("dash.today")}>
          <div className="dash-art">
            <HomePainting />
            <span className="dash-cap">
              <b>{tr("dash.quote")}</b>
              <small>{tr("dash.credit")}</small>
            </span>
          </div>
          {glance ? (
            <>
              <a className="dash-back" href={glance.href}>
                <span>
                  <small>{cap(tr("dash.backOpened", { when: daysAgo(Math.max(0, daysBetween(localDay(new Date(glance.t * 1000)), today)), locale) }))}</small>
                  <b>{glance.title}</b>
                </span>
                <em>{tr("dash.backGo")}</em>
              </a>
              <p className="dash-welcome-text">{tr("dash.backOr")}</p>
            </>
          ) : (
            <p className="dash-welcome-text">{tr("dash.welcomeText", { n: nf.format(noteCount) })}</p>
          )}
          <ul className="dash-ways">
            <li>
              <a className="is-main" href="/parcours/">
                <span className="dash-way-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" {...s}>
                    <circle cx="6" cy="19" r="2" />
                    <circle cx="18" cy="5" r="2" />
                    <path d="M8 19h8.5a3.5 3.5 0 0 0 0-7h-9a3.5 3.5 0 0 1 0-7H16" />
                  </svg>
                </span>
                <span>
                  <b>{tr("dash.wayPath")}</b>
                  <small>{tr("dash.wayPathText", { n: paths.length })}</small>
                </span>
                <Chevron />
              </a>
            </li>
            <li className="gk-wide-only">
              <a href="/graph/">
                <span className="dash-way-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" {...s}>
                    <circle cx="5" cy="6" r="2" />
                    <circle cx="19" cy="7" r="2" />
                    <circle cx="12" cy="18" r="2" />
                    <circle cx="12" cy="10" r="1.6" />
                    <path d="M6.8 6.8 10.6 9.3M17.2 7.6l-3.7 1.9M12 11.6V16" />
                  </svg>
                </span>
                <span>
                  <b>{tr("dash.wayGraph")}</b>
                  <small>{tr("dash.wayGraphText")}</small>
                </span>
                <Chevron />
              </a>
            </li>
            <li>
              <a href="/hasard/">
                <span className="dash-way-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" {...s}>
                    <rect x="4" y="4" width="16" height="16" rx="4" />
                    <circle cx="9" cy="9" r=".9" fill="currentColor" />
                    <circle cx="15" cy="15" r=".9" fill="currentColor" />
                    <circle cx="15" cy="9" r=".9" fill="currentColor" />
                    <circle cx="9" cy="15" r=".9" fill="currentColor" />
                  </svg>
                </span>
                <span>
                  <b>{tr("dash.wayRandom")}</b>
                  <small>{tr("dash.wayRandomText")}</small>
                </span>
                <Chevron />
              </a>
            </li>
            <li>
              <a
                href="#demander"
                onClick={(e) => {
                  e.preventDefault();
                  window.dispatchEvent(new CustomEvent("gk:chat-ask", { detail: {} }));
                }}
              >
                <span className="dash-way-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" {...s}>
                    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
                    <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.6-2.4 2-2.4 3.4" />
                    <circle cx="12" cy="16.6" r=".4" fill="currentColor" />
                  </svg>
                </span>
                <span>
                  <b>{tr("dash.wayAsk")}</b>
                  <small>{tr("dash.wayAskText")}</small>
                </span>
                <Chevron />
              </a>
            </li>
          </ul>
        </section>
      )}

      {!resumeCard && me && Object.keys(me.days).length > 0 && (
        <a className="dash-week dash-held" href="/defis/">
          {weekDays}
          <span className="dash-week-text">
            <b>
              <svg className="dash-flame" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2.2 1.2-3.7 2-4.5 0 2 1 3 2 3 0-4 1-6.5 1-8.5z" />
              </svg>
              {me.run === 0 ? tr("defis.noRun") : tr(me.run === 1 ? "dash.run1" : "dash.run", { n: me.run })}
            </b>
            <small>{tr(activeToday ? "dash.runKept" : me.run > 0 ? "dash.runKeep" : "dash.runStart")}</small>
          </span>
        </a>
      )}

      {/* Until then, for a returning reader, the blocks below as they were
          last time (lib/home-kept.ts), or their silhouettes. */}
      {!settled && (
        <div className="dash-kept">
          <div className="dash-kept-in" suppressHydrationWarning dangerouslySetInnerHTML={REST_SLOT} />
          <RestSilhouette />
        </div>
      )}

      {refresh.length > 0 && (
        <section className="dash-fade dash-held" aria-labelledby="dash-fade-h">
          <p className="dash-fade-k">
            <svg viewBox="0 0 24 24" aria-hidden="true" {...s}>
              <path d="M20 12a8 8 0 1 1-2.3-5.6" />
              <path d="M20 4v5h-5" />
            </svg>
            {tr("dash.refresh")}
          </p>
          <h2 id="dash-fade-h">{tr(fading.length === 1 ? "dash.fadeOne" : "dash.fadeN", { n: fading.length })}</h2>
          <p className="dash-fade-sub">
            {tr(fadingPaths === 1 ? "dash.fadeSubOne" : "dash.fadeSub", { n: fadingDue, p: fadingPaths })}
            {fading.length > 1 && ` ${tr("dash.fadeOldest")}`}
          </p>
          <ul>
            {refresh.map(({ path: p, lv, due: n, last }) => (
              <li key={`${p.slug}:${lv.n}`} data-family={p.family ?? undefined}>
                <a href={`/parcours/${encodeURIComponent(p.slug)}/`}>
                  <span className="dash-fade-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" {...s}>
                      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
                      <path d="M20 4v5h-5" />
                    </svg>
                  </span>
                  <span className="dash-fade-text">
                    <b>{levelNameIn(lv.name, locale)}</b>
                    <small>
                      {shortName(p)} · {tr("parcours.level", { n: lv.n }).toLowerCase()}
                      {last ? ` · ${daysAgo(daysBetween(last, todayKey), locale)}` : ""}
                    </small>
                  </span>
                  <em>{tr("dash.refreshN", { n })}</em>
                </a>
              </li>
            ))}
          </ul>
          <a className="dash-fade-go" href="/cartes/revision/">
            {tr("dash.fadeGo", { n: Math.max(1, Math.round((fadingDue * 25) / 60)) })}
          </a>
        </section>
      )}

      {mine.length > 0 && (
        <>
          <div className="dash-row-h dash-held">
            <h2 className="dash-h">{tr("dash.mine")}</h2>
            <a href="/parcours/">{tr("dash.seeAll")}</a>
          </div>
          <ul className="dash-mine dash-held">
            {mine.map((p) => {
              const next = nextTitle(p.slug);
              const pct = Math.round((100 * p.read) / p.total);
              return (
                <li key={p.slug} data-family={p.family ?? undefined}>
                  <a href={`/parcours/${encodeURIComponent(p.slug)}/`}>
                    <span className="dash-mine-icon" aria-hidden="true">
                      <FamilyIcon family={p.family} />
                    </span>
                    <span className="dash-mine-text">
                      <b>{shortName(p)}</b>
                      <small>
                        {tr("dash.pathRead", { read: p.read, total: p.total })}
                        {next ? ` · ${tr("dash.next", { title: next })}` : p.cible ? ` · ${tr("parcours.cible", { c: p.cible })}` : ""}
                      </small>
                      <i className="dash-bar" aria-hidden="true">
                        <i style={{ width: `${pct}%` }} />
                      </i>
                    </span>
                    <span className="dash-mine-pct">{pct} %</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {discover.length > 0 && (
        <>
          <div className="dash-row-h dash-held">
            <h2 className="dash-h">{tr(mine.length > 0 ? "dash.discover" : "dash.startWith")}</h2>
            <a href="/parcours/">{tr("dash.seeAll")}</a>
          </div>
          <ul className="dash-disc dash-held">
            {discover.map((p) => (
              <li key={p.slug} data-family={p.family ?? undefined}>
                <a href={`/parcours/${encodeURIComponent(p.slug)}/`}>
                  <span className="dash-disc-icon" aria-hidden="true">
                    <FamilyIcon family={p.family} />
                  </span>
                  <span>
                    <b>{shortName(p)}</b>
                    <small>{tr("dash.notes", { n: p.total })}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}

      <HomeWord langs={words} />

      {!me && dayNotes.length > 0 && (
        <div className="dash-sil-day" aria-hidden="true">
          <div className="dash-row-h">
            <h2 className="dash-h">{tr("dash.dayNote")}</h2>
          </div>
          <div className="dash-day">
            <span className="dash-sil-note">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <i key={i} className="sk" />
              ))}
            </span>
          </div>
        </div>
      )}
      {dayNote && (
        <>
          <div className="dash-row-h">
            <h2 className="dash-h">{tr("dash.dayNote")}</h2>
            <a href="/hasard/">{tr("dash.random")}</a>
          </div>
          <article className="dash-day" data-family={dayNote.family ?? undefined}>
            <a href={dayNote.href}>
              <small className="dash-day-kicker">
                <FamilyIcon family={dayNote.family} />
                {discName(dayNote.discipline)} · {tr("dash.min", { m: dayNote.minutes })}
              </small>
              <b>{dayNote.title}</b>
              <p>{dayNote.excerpt}</p>
              <span className="dash-day-read">{tr("dash.read")}</span>
            </a>
          </article>
        </>
      )}

      {/* Chess and the spoken partner, side by side. */}
      <section className="dash-play-sec" aria-labelledby="dash-play-h">
        <div className="dash-row-h">
          <h2 className="dash-h" id="dash-play-h">
            {tr("dash.play")}
          </h2>
          <a href="/duel/">{tr("dash.chessDuel")}</a>
        </div>
        <div className="dash-play">
          <HomeChess data={chess} />
          <HomeTalk langs={talk} />
        </div>
      </section>

      <div className="dash-row-h">
        <h2 className="dash-h">{tr("dash.recent")}</h2>
        <a href="/jardin/">{tr("dash.seeAll")}</a>
      </div>
      <ul className="dash-list">
        {recent.slice(0, 3).map((n) => (
          <li key={n.href} data-family={n.family ?? undefined}>
            <a href={n.href}>
              <span className="dash-list-icon" aria-hidden="true">
                <FamilyIcon family={n.family} />
              </span>
              <span className="dash-list-text">
                <b>{n.title}</b>
                <small>
                  {discName(n.discipline)} · {tr("dash.min", { m: n.minutes })}
                  {n.fresh && <span className="dash-new">{tr("dash.new")}</span>}
                </small>
              </span>
              <Chevron />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
