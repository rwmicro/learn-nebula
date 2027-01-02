"use client";

import { Sprout } from "@/components/ui/GrowLoader";
import { REVIEW_DONE_KEY } from "@/lib/returning";
import { ART, levelArt, type ArtKey } from "@/lib/road-art";
import type { PathFamily } from "@/lib/path-family";
import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { dayKey, forecast, type CardState } from "@/lib/srs";
import { loadLog, successRate } from "@/lib/srs-log";
import { rhythm, todayShare } from "@/lib/review-rhythm";
import { RvRhythm } from "@/components/review/RvRhythm";
import { deckSettings, loadSettings } from "@/lib/client/srs-settings";
import { dueQuestions, loadAllNoteDecks } from "@/lib/note-quiz";
import { deckMastery, isStarted, loadDeckProgress, quickCounts, storageOk } from "@/lib/client/review-item";
import { calendarDays, currentRun, loadActivity } from "@/lib/personal";
import { loadStore } from "@/lib/reading-progress";
import { starterDecks } from "@/lib/deck-starters";
import { SCENES, plant } from "@/lib/deco-art";

// "Réviser" on a phone (app.css shows it below 640px and hides the desktop
// index it stands in for): today's load on one green card with "Tout
// réviser" (on a first visit, three short decks to start with), the decks
// under way, every deck grouped by subject (a language, a discipline) with
// how much of it is known, then the note questions and practice. Counts come
// from this browser's storage, after hydration.

export interface PhoneDeck {
  slug: string;
  /** "Arabe libanais · Arabic for LS". */
  label: string;
  /** The deck's own name, without the subject: "Arabic for LS". */
  name: string;
  /** The subject it is listed under: "Arabe libanais", "Geography". */
  group: string;
  /** The subject's `discipline.*` key when it has one ("Geography" →
   *  "discipline.geography"): shown in the reader's language. */
  groupKey: string | null;
  /** The vault's level-2 folder ("Geography", "Languages - Dialects"). */
  discipline: string;
  count: number;
  family: string | null;
}

type Tr = (k: string, v?: Record<string, string | number>) => string;

/** The subject as shown: "Géographie", not the folder's "Geography". */
export const subjectOf = (d: PhoneDeck, tr: Tr) => (d.groupKey ? tr(d.groupKey) : d.group);

/** "Géographie · Capitales du monde". */
export const labelOf = (d: PhoneDeck, tr: Tr) => (d.groupKey && d.label !== d.name ? `${tr(d.groupKey)} · ${d.name}` : d.label);

type Mastery = { known: number; learning: number; unseen: number };
type Count = { due: number; fresh: number; paused: boolean; started: boolean; m: Mastery };

/** Seconds a card takes on average, for the "environ N min" estimate. */
const SECONDS_PER_CARD = 10;

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const QUIZ = svg(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01" />
  </>,
);
const sum = (ms: (Mastery | undefined)[]): Mastery | null =>
  ms.some(Boolean)
    ? ms.reduce<Mastery>(
        (t, m) => (m ? { known: t.known + m.known, learning: t.learning + m.learning, unseen: t.unseen + m.unseen } : t),
        { known: 0, learning: 0, unseen: 0 },
      )
    : null;
/** A drawing per subject where the family's would mislead (Architecture,
 *  Arts and Littérature all share the painter's palette otherwise). */
const SUBJECT_ART: Record<string, ArtKey> = {
  Architecture: "temple",
  Arts: "palette",
  Geography: "globe",
  History: "scroll",
  Litterature: "quill",
  Littérature: "quill",
};
/** The plant in today's ring: seed, sprout, stem, tree, tree in bloom. */
const stageOf = (share: number) => (share >= 100 ? 4 : share >= 67 ? 3 : share >= 34 ? 2 : share > 0 ? 1 : 0) as 0 | 1 | 2 | 3 | 4;
/** A sprig before each section's heading, in the garden's green. */
const SPRIG = (
  <svg className="rv-sprig" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 21V10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
    <path d="M12 14c-5-.4-7.5-3.4-7.5-6.6 3.6 0 6.8 2.2 7.5 6.6Z" fill="currentColor" opacity=".55" />
    <path d="M12 11c5-.4 7.5-3.4 7.5-6.6-3.6 0-6.8 2.2-7.5 6.6Z" fill="currentColor" />
  </svg>
);
const CHEV = (
  <svg className="rv-chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 5 7 7-7 7" />
  </svg>
);

export function CartesPhone({ decks }: { decks: PhoneDeck[] }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [counts, setCounts] = useState<Record<string, Count> | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [notes, setNotes] = useState(0);
  const [saved, setSaved] = useState(0);
  const [run, setRun] = useState(0);
  // Rhythm card: reviews logged per day, success over 30 days, and the
  // reviews planned for the week (every seen card, decks and note questions).
  const [hist, setHist] = useState<{ log: ReturnType<typeof loadLog>; next: number[]; rate: number | null } | null>(null);

  useEffect(() => {
    if (!storageOk()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only check
      setBlocked(true);
      return;
    }
    const today = dayKey();
    const s = loadSettings();
    const out: Record<string, Count> = {};
    const states: CardState[] = [];
    for (const d of decks) {
      const cfg = deckSettings(s, d.slug);
      const p = loadDeckProgress(d.slug);
      states.push(...Object.values(p.cards));
      out[d.slug] = { ...quickCounts(p, d.count, cfg, today), paused: cfg.paused, started: isStarted(p), m: deckMastery(p, d.count, cfg) };
    }
    setCounts(out);
    const noteDecks = loadAllNoteDecks(localStorage);
    setNotes(dueQuestions(noteDecks, today).length);
    setSaved(Object.values(noteDecks).reduce((n, d) => n + Object.keys(d.items).length, 0));
    for (const nd of Object.values(noteDecks))
      for (const id of Object.keys(nd.items)) if (nd.cards[id]) states.push(nd.cards[id]);
    const log = loadLog();
    const r = successRate(log, today);
    setHist({ log, next: forecast(states, today, 7), rate: r.reviews ? Math.round((100 * r.ok) / r.reviews) : null });
    const reads = Object.values(loadStore())
      .map((e) => e.r)
      .filter((r): r is number => typeof r === "number");
    setRun(currentRun(calendarDays(loadActivity(), reads)));
  }, [decks]);

  let due = notes;
  let fresh = 0;
  for (const c of Object.values(counts ?? {}))
    if (c.started && !c.paused) {
      due += c.due;
      fresh += c.fresh;
    }
  const total = due + fresh;
  const load = (d: PhoneDeck) => {
    const c = counts?.[d.slug];
    return !c?.started ? -2 : c.paused ? -1 : c.due + c.fresh;
  };
  const started = Object.values(counts ?? {}).some((c) => c.started);
  const doneToday = hist?.log[dayKey()]?.[0] ?? 0;
  const share = todayShare(doneToday, total);
  const known = Object.values(counts ?? {}).reduce((n, c) => n + c.m.known, 0);
  // null until the counts load; without storage there is none to wait for.
  const state = blocked ? "new" : counts === null ? null : !started && saved === 0 ? "new" : total === 0 ? "done" : "counts";
  // For the next visit's first paint (lib/returning.ts reviewCard).
  useEffect(() => {
    if (state === null) return;
    try {
      if (state === "done") localStorage.setItem(REVIEW_DONE_KEY, dayKey());
      else localStorage.removeItem(REVIEW_DONE_KEY);
    } catch {
      /* storage blocked */
    }
  }, [state]);
  const starters = state === "new" || state === null ? starterDecks(decks) : [];
  const sorted = [...decks].sort((a, b) => load(b) - load(a) || a.label.localeCompare(b.label));

  // Subjects with something due first, then by name; decks likewise inside.
  const bySubject = new Map<string, PhoneDeck[]>();
  for (const d of sorted) bySubject.set(d.group, [...(bySubject.get(d.group) ?? []), d]);
  const groups = [...bySubject].sort(
    ([a, x], [b, y]) => Math.max(...y.map(load)) - Math.max(...x.map(load)) || a.localeCompare(b),
  );
  // Consecutive lone decks run together into one card.
  const blocks: PhoneDeck[][][] = [];
  for (const [, list] of groups) {
    const last = blocks[blocks.length - 1];
    if (list.length === 1 && last && last[0].length === 1) last.push(list);
    else blocks.push([list]);
  }
  const dueOf = (d: PhoneDeck) => {
    const c = counts?.[d.slug];
    return c && c.started && !c.paused ? c.due + c.fresh : 0;
  };
  // "5 à revoir · 20 nouvelles", the same split as today's card above (not
  // "25 à revoir", which counted the new cards as reviews).
  const split = (d: PhoneDeck[]) => {
    let r = 0;
    let f = 0;
    for (const x of d) {
      const c = counts?.[x.slug];
      if (c?.started && !c.paused) {
        r += c.due;
        f += c.fresh;
      }
    }
    return [r && tr("rv.due", { n: r }), f && tr("rv.fresh", { n: f })].filter(Boolean).join(" · ");
  };
  // Known · being learned · never seen, as one bar; hidden until the first
  // card of the deck (or the subject) is graded.
  const bar = (m: Mastery) =>
    m.known + m.learning > 0 && (
      <span
        className="rv-bar"
        role="img"
        aria-label={tr("rv.masteryAria", { known: m.known, learning: m.learning, unseen: m.unseen })}
      >
        {/* A first graded card out of thousands still shows as a notch. */}
        {m.known > 0 && <i style={{ flexGrow: m.known }} />}
        {m.learning > 0 && <i className="is-learning" style={{ flexGrow: m.learning }} />}
        <i className="is-unseen" style={{ flexGrow: m.unseen }} />
      </span>
    );
  const icon = (d: PhoneDeck) => {
    const art = SUBJECT_ART[d.discipline] ?? levelArt(d.label, "", (d.family as PathFamily | null) ?? null)[0];
    return <span className="rv-ico rv-art deco" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ART[art] }} />;
  };
  // `subject`: the line above the title, for a deck shown away from its
  // subject's card ("En cours"), so the title is the deck's own name.
  const deckRow = (d: PhoneDeck, title: string, inGroup = false, subject?: string) => {
    const c = counts?.[d.slug];
    const n = dueOf(d);
    return (
      <a href={`/cartes/${d.slug}/`}>
        {!inGroup && icon(d)}
        <span className="rv-tx">
          {subject && <span className="rv-of">{subject}</span>}
          <b>{title}</b>
          <small>
            {c?.paused
              ? tr("cartesIndex.paused")
              : c?.started
                ? n
                  ? split([d])
                  : tr("rv.nothingToday")
                : tr("cartesIndex.count", { count: d.count.toLocaleString(locale) })}
          </small>
          {c && bar(c.m)}
        </span>
        {n > 0 && <span className="rv-pill">{n}</span>}
        {CHEV}
      </a>
    );
  };

  // A fresh browser has nothing to count: one invitation instead of a row of
  // zeros and a "Tout réviser" with nothing behind it.
  const newCard = (
    <section className="rv-today rv-start">
      {/* A seed packet to open (lib/deco-art.ts). */}
      <span className="rv-scene deco" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SCENES.packet }} />
      <p className="rv-kicker">{tr("rv.startKicker")}</p>
      <p className="rv-start-h">{tr("rv.startTitle")}</p>
      <p className="rv-start-p">{tr("rv.startPick")}</p>
      {starters.length > 0 && (
        <ul className="rv-starters">
          {starters.map((d) => (
            <li key={d.slug}>
              <a href={`/cartes/${d.slug}/`}>
                <b>{labelOf(d, tr)}</b>
                <span>{tr("cartesIndex.count", { count: d.count.toLocaleString(locale) })}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <a className="rv-go" href="#rv-decks">
        {tr("rv.startGo")}
      </a>
    </section>
  );
  const doneCard = (
    <section className="rv-today rv-start">
      {/* Everything watered, the can at rest (lib/deco-art.ts). */}
      <span className="rv-scene deco" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SCENES.rest }} />
      <p className="rv-kicker">{tr("rv.today")}</p>
      <p className="rv-start-h">{tr("rv.doneTitle")}</p>
      <p className="rv-start-p">{tr("rv.doneText")}</p>
      <a className="rv-go" href="/cartes/entrainer/">
        {tr("rv.doneGo")}
      </a>
    </section>
  );

  return (
    <div className="rv" data-pagefind-ignore>
      <h1 className="rv-title">{tr("tabbar.review")}</h1>

      {/* Before the decks are counted, the three cards are there and CSS shows
          the one the <head> bootstrap announces (lib/returning.ts reviewCard,
          phone/cartes.css), so the card has its final size from the start. */}
      {state === null ? (
        <div className="rv-wait">
          <div className="rv-wait-new">{newCard}</div>
          <div className="rv-wait-done">{doneCard}</div>
          <div className="rv-wait-counts">
            <section className="rv-today" aria-busy="true">
              <span className="rv-wait-sprout">
                <Sprout />
              </span>
              <p className="rv-kicker">{tr("rv.today")}</p>
              <p className="rv-big">
                <b className="sk" />
                <i className="sk" />
              </p>
              <p className="rv-sub">
                <i className="sk" />
                <i className="sk" />
                <i className="sk" />
              </p>
              <a className="rv-go" href="/cartes/aujourdhui/">
                {tr("cartesIndex.today")}
              </a>
            </section>
            <div className="rv-wait-decks" aria-hidden="true">
              <i className="sk" />
              <h2 className="rv-h">
                {SPRIG}
                {tr("rv.inProgress")}
              </h2>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <i key={i} className="sk" />
              ))}
            </div>
          </div>
        </div>
      ) : state === "new" ? (
        newCard
      ) : state === "done" ? (
        doneCard
      ) : (
        <section className="rv-today">
          {/* Today's session as a ring: what is done out of done + left. */}
          <span
            className={`rv-ring${share === 0 ? " is-empty" : ""}`}
            role="img"
            aria-label={tr("rv.todayRing", { n: share })}
            style={{ "--rv-share": share } as React.CSSProperties}
          >
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="15.5" pathLength="100" />
              <circle cx="18" cy="18" r="15.5" pathLength="100" />
            </svg>
            {/* The day's plant grows with the session: a seed, then up to a
                tree in bloom when everything is done (lib/deco-art.ts). */}
            <span className="rv-ring-plant deco" aria-hidden="true" dangerouslySetInnerHTML={{ __html: plant(stageOf(share)) }} />
          </span>
          <p className="rv-kicker">{tr("rv.today")}</p>
          <p className="rv-big">
            <b>{total}</b>
            <span>
              {tr("rv.cards", { count: total })}
              {total > 0 && ` · ${tr("rv.about", { n: Math.max(1, Math.round((total * SECONDS_PER_CARD) / 60)) })}`}
            </span>
          </p>
          <p className="rv-sub">
            <span>{tr("rv.due", { n: due })}</span>
            <span>{tr("rv.fresh", { n: fresh })}</span>
            <span className="rv-run">
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
                <path d="M12 2s5 4.5 5 10a5 5 0 0 1-10 0c0-2.2 1.2-3.7 2-4.5 0 2 1 3 2 3 0-4 1-6.5 1-8.5z" />
              </svg>
              {tr("rv.days", { n: run })}
            </span>
          </p>
          <a className="rv-go" href="/cartes/aujourdhui/">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.8l-10-6.5A1 1 0 0 0 8 5.5Z" />
            </svg>
            {tr("cartesIndex.today")}
          </a>
        </section>
      )}

      {started && hist && (
        <RvRhythm
          days={rhythm(hist.log, hist.next, dayKey(), total)}
          rate={hist.rate}
          known={known}
          locale={locale}
          tr={tr}
        />
      )}

      {started && (
        <>
          <h2 className="rv-h">
            {SPRIG}
            {tr("rv.inProgress")}
          </h2>
          <ul className="rv-list rv-rows">
            {sorted
              .filter((d) => counts?.[d.slug]?.started)
              .map((d) => (
                <li key={d.slug} data-family={d.family ?? undefined}>
                  {deckRow(d, d.name, false, subjectOf(d, tr) !== d.name ? subjectOf(d, tr) : undefined)}
                </li>
              ))}
          </ul>
        </>
      )}

      <h2 className="rv-h" id="rv-decks">
        {SPRIG}
        {tr("rv.decks")}
      </h2>
      {decks.length === 0 ? (
        <p className="rv-empty">{tr("cartesIndex.empty")}</p>
      ) : (
        // A subject of several decks is one card that folds them under the
        // subject's line, with the subject's bar; lone decks share a card,
        // one row each, so a vault of one-deck subjects stays short.
        <div className="rv-groups">
          {blocks.map((b) => {
            if (b.length > 1 || b[0].length === 1)
              return (
                <ul key={b[0][0].slug} className="rv-list rv-rows">
                  {b.map(([d]) => (
                    <li key={d.slug} data-family={d.family ?? undefined}>
                      {deckRow(d, labelOf(d, tr))}
                    </li>
                  ))}
                </ul>
              );
            const list = b[0];
            const group = subjectOf(list[0], tr);
            const due = list.reduce((n, d) => n + dueOf(d), 0);
            const cards = list.reduce((n, d) => n + d.count, 0);
            const m = sum(list.map((d) => counts?.[d.slug]?.m));
            return (
              <details key={group} className="rv-list rv-grp" data-family={list[0].family ?? undefined}>
                <summary>
                  {icon(list[0])}
                  <span className="rv-tx">
                    <b>{group}</b>
                    <small>
                      {tr("rv.deckCount", { n: list.length })} ·{" "}
                      {due ? split(list) : tr("cartesIndex.count", { count: cards.toLocaleString(locale) })}
                    </small>
                    {m && bar(m)}
                  </span>
                  {CHEV}
                </summary>
                <ul className="rv-rows">
                  {list.map((d) => (
                    <li key={d.slug}>{deckRow(d, d.name, true)}</li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      )}

      <h2 className="rv-h">
        {SPRIG}
        {tr("rv.myQuestions")}
      </h2>
      <ul className="rv-list">
        <li>
          <a href="/cartes/revision/">
            <span className="rv-ico">{QUIZ}</span>
            <span className="rv-tx">
              <b>{tr("rv.noteQuestions")}</b>
              <small>{saved ? tr("rv.noteQuestionsText") : tr("rv.noteQuestionsEmpty")}</small>
            </span>
            {saved > 0 && <span className={`rv-pill${notes ? "" : " soft"}`}>{notes}</span>}
            {CHEV}
          </a>
        </li>
        <li>
          <a href="/cartes/entrainer/">
            <span className="rv-ico">{svg(<path d="m13 2-9 12h7l-1 8 9-12h-7l1-8Z" />)}</span>
            <span className="rv-tx">
              <b>{tr("rv.practice")}</b>
              <small>{tr("rv.practiceText")}</small>
            </span>
            {CHEV}
          </a>
        </li>
      </ul>
    </div>
  );
}
