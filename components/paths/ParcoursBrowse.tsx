"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { t, pathName, type Locale } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { PATHS_GOING_KEY } from "@/lib/returning";
import { CHANGE_EVENT, loadStore } from "@/lib/reading-progress";
import { daysAgo } from "@/lib/note-quiz";
import {
  QUIZ_EVENT,
  STUDY_EVENT,
  isDone,
  isStudyKey,
  loadKnown,
  loadStudyStates,
} from "@/lib/client/path-study";
import { fold } from "@/lib/palette-match";
import type { PathFamily } from "@/lib/path-family";

/** One path as the /parcours/ index's browser needs it. */
export interface BrowsePath {
  slug: string;
  /** Short name ("Physique", the part before " : "). */
  name: string;
  family: PathFamily | null;
  /** [slug, title, minutes] in reading order. */
  notes: [string, string, number][];
  /** The path's first drawing (lib/road-art.ts), an SVG string. */
  art: string;
}

interface Started {
  path: BrowsePath;
  done: number;
  next: [string, string, number];
  /** Last time one of its notes was opened or marked, seconds since the epoch. */
  last: number;
}

/** Pastilles drawn beside "N autres en cours"; the sheet lists them all. */
const STACK_MAX = 4;

/**
 * Top of /parcours/: "Reprendre" (the path this browser opened last, as one
 * line with its next note, and "N autres en cours", which opens a sheet
 * listing every started path) and the filter bar (a chip per colour family and a
 * text field). The cards themselves are server-rendered by ParcoursIndex;
 * filtering only toggles `hidden` on `[data-path-card]` items (matched
 * against their `data-search`) and on the blocks and family sections left
 * empty, so the page stays complete without JavaScript.
 */
export function ParcoursBrowse({
  paths,
  families,
}: {
  paths: BrowsePath[];
  families: { id: PathFamily | null; count: number }[];
}) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [family, setFamily] = useState<PathFamily | null | "">("");
  const [query, setQuery] = useState("");
  // null until this browser's progress has been read.
  const [started, setStarted] = useState<Started[] | null>(null);

  // Started paths, from the same stores as the progress bars.
  useEffect(() => {
    const apply = () => {
      const now = startedPaths(paths);
      setStarted(now);
      try {
        localStorage.setItem(PATHS_GOING_KEY, String(Math.min(2, now.length)));
      } catch {
        /* storage blocked */
      }
    };
    apply();
    const onStorage = (e: StorageEvent) => {
      if (isStudyKey(e.key)) apply();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(CHANGE_EVENT, apply);
    window.addEventListener(STUDY_EVENT, apply);
    window.addEventListener(QUIZ_EVENT, apply);
    window.addEventListener("pageshow", apply);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CHANGE_EVENT, apply);
      window.removeEventListener(STUDY_EVENT, apply);
      window.removeEventListener(QUIZ_EVENT, apply);
      window.removeEventListener("pageshow", apply);
    };
  }, [paths]);

  const tokens = useMemo(() => fold(query).split(/\s+/).filter(Boolean), [query]);
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    let count = 0;
    main.querySelectorAll<HTMLElement>("[data-path-family]").forEach((sec) => {
      const inFamily = family === "" || (sec.dataset.family ?? null) === family;
      let any = false;
      sec.querySelectorAll<HTMLElement>("[data-path-block]").forEach((block) => {
        let blockAny = false;
        block.querySelectorAll<HTMLElement>("[data-path-card]").forEach((card) => {
          const text = card.dataset.search ?? "";
          const ok = inFamily && tokens.every((tok) => text.includes(tok));
          card.hidden = !ok;
          if (ok) {
            blockAny = true;
            count++;
          }
        });
        block.hidden = !blockAny;
        any ||= blockAny;
      });
      sec.hidden = !any;
    });
    // Written here rather than kept in state: the count comes from the DOM.
    if (status.current)
      status.current.textContent =
        family === "" && !tokens.length
          ? ""
          : count === 0
            ? t("parcours.filterNone", undefined, locale)
            : t(count === 1 ? "parcours.familyCountOne" : "parcours.familyCount", { n: count }, locale);
  }, [family, tokens, locale]);

  return (
    <div className="parcours-browse">
      {/* Shown to a returning reader only (parcours.css), so the list below
          doesn't jump down when "Reprendre" comes in. */}
      {!started && (
        <div className="parcours-resume parcours-resume-wait" aria-hidden="true">
          <p className="themes-h2">{tr("parcours.resume")}</p>
          <span className="parcours-resume-strip">
            <span className="parcours-resume-ic" />
            <span className="parcours-resume-tx">
              <span className="parcours-resume-k">
                <i />
              </span>
              <b className="parcours-resume-next">
                <i />
              </b>
              <span className="parcours-resume-when">
                <i />
              </span>
            </span>
          </span>
          <span className="parcours-resume-others">
            <span className="parcours-resume-stack">
              <span />
            </span>
          </span>
        </div>
      )}
      {started && started.length > 0 && (
        <ResumeBlock started={started} tr={tr} locale={locale} />
      )}
      <div className="parcours-filter" role="search">
        <input
          type="search"
          className="parcours-filter-q"
          id="parcours-filter-q"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr("parcours.filterPlaceholder")}
          aria-label={tr("parcours.filterAria")}
          autoComplete="off"
        />
        {families.length > 1 && (
          <div className="parcours-chips" role="group" aria-label={tr("parcours.filterFamilies")}>
            <button
              type="button"
              className="parcours-chip"
              aria-pressed={family === ""}
              onClick={() => setFamily("")}
            >
              {tr("parcours.filterAll")} <span>{paths.length}</span>
            </button>
            {families.map((f) => (
              <button
                key={f.id ?? "_"}
                type="button"
                className="parcours-chip"
                data-family={f.id ?? undefined}
                aria-pressed={family === f.id}
                onClick={() => setFamily(family === f.id ? "" : f.id)}
              >
                {tr(f.id ? `parcours.family.${f.id}` : "parcours.other")} <span>{f.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="parcours-filter-status" aria-live="polite" ref={status} />
    </div>
  );
}

/** Paths begun but not finished, the one opened last first, with their
 *  next note: the first one not done in reading order (a topological order,
 *  so its prerequisites all come before it and are done). */
function startedPaths(paths: BrowsePath[]): Started[] {
  const reading = loadStore();
  const known = loadKnown();
  const out: Started[] = [];
  for (const path of paths) {
    const { states } = loadStudyStates(
      path.notes.map(([slug]) => ({ slug, prereqs: [], quiz: [] })),
    );
    const done = path.notes.filter(([s]) => isDone(states.get(s))).length;
    if (done === 0 || done === path.notes.length) continue;
    const next = path.notes.find(([s]) => !isDone(states.get(s)))!;
    const last = Math.max(
      0,
      ...path.notes.map(([s]) => Math.max(reading[s]?.t ?? 0, reading[s]?.r ?? 0, known[s]?.t ?? 0)),
    );
    out.push({ path, done, next, last });
  }
  return out.sort(
    (a, b) => b.last - a.last || b.done / b.path.notes.length - a.done / a.path.notes.length,
  );
}

type Tr = (k: string, v?: Record<string, string | number>) => string;

/** "hier", "il y a 3 jours"… from a time in seconds; "" when unknown. */
function ago(last: number, locale: string): string {
  if (!last) return "";
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(new Date()) - day(new Date(last * 1000))) / 86_400_000);
  return daysAgo(Math.max(0, days), locale);
}

/** The path's drawing on its family's tint, ringed by how far along it is. */
function ResumeIcon({ s }: { s: Started }) {
  const share = s.done / s.path.notes.length;
  const c = 2 * Math.PI * 25;
  return (
    <span className="parcours-resume-ic" aria-hidden="true">
      <svg className="parcours-resume-ring" viewBox="0 0 54 54">
        <circle cx="27" cy="27" r="25" />
        <circle cx="27" cy="27" r="25" strokeDasharray={`${Math.max(2, share * c)} ${c}`} />
      </svg>
      <span className="deco" dangerouslySetInnerHTML={{ __html: s.path.art }} />
    </span>
  );
}

function ResumeBlock({ started, tr, locale }: { started: Started[]; tr: Tr; locale: Locale }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const [first, ...others] = started;
  const title = pathName(first.path, "title", locale);
  const when = ago(first.last, locale);
  const close = () => sheet.current?.close();
  return (
    <section className="parcours-resume" aria-labelledby="parcours-resume-h">
      <h2 className="themes-h2" id="parcours-resume-h">
        {tr("parcours.resume")}
      </h2>
      <a
        href={`/posts/${first.next[0]}/`}
        className="parcours-resume-strip"
        data-family={first.path.family ?? undefined}
        aria-label={tr("parcours.resumeGo", { title: first.next[1] })}
      >
        <ResumeIcon s={first} />
        <span className="parcours-resume-tx">
          <span className="parcours-resume-k">
            {tr("parcours.resumeStep", { path: title, n: first.done + 1, total: first.path.notes.length })}
          </span>
          <b className="parcours-resume-next">{first.next[1]}</b>
          <span className="parcours-resume-when">
            {[`≈ ${tr("parcours.min", { m: first.next[2] })}`, when].filter(Boolean).join(", ")}
          </span>
        </span>
        <span className="parcours-resume-play" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M7 4l13 8-13 8z" />
          </svg>
        </span>
      </a>
      {others.length > 0 && (
        <button
          type="button"
          className="parcours-resume-others"
          aria-haspopup="dialog"
          onClick={() => sheet.current?.showModal()}
        >
          <span className="parcours-resume-stack" aria-hidden="true">
            {others.slice(0, STACK_MAX).map((s) => (
              <span
                key={s.path.slug}
                className="deco"
                data-family={s.path.family ?? undefined}
                dangerouslySetInnerHTML={{ __html: s.path.art }}
              />
            ))}
          </span>
          <span className="parcours-resume-count">
            {others.length === 1
              ? tr("parcours.resumeOtherOne")
              : tr("parcours.resumeOthers", { n: others.length })}
          </span>
          <span className="parcours-resume-open">{tr("parcours.resumeOpen")}</span>
        </button>
      )}
      {others.length > 0 && (
        <dialog
          ref={sheet}
          className="parcours-resume-sheet"
          aria-labelledby="parcours-resume-sheet-h"
          onClick={(e) => e.target === e.currentTarget && close()}
        >
          <div className="parcours-resume-sheet-in">
            <i className="parcours-resume-grip" aria-hidden="true" />
            <div className="parcours-resume-sheet-head">
              <h2 id="parcours-resume-sheet-h">{tr("parcours.resumeSheet")}</h2>
              <span>{tr("parcours.familyCount", { n: started.length })}</span>
              <button type="button" className="parcours-resume-close" onClick={close} aria-label={tr("parcours.close")}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <ul>
              {started.map((s) => (
                <li key={s.path.slug} data-family={s.path.family ?? undefined}>
                  <a href={`/posts/${s.next[0]}/`}>
                    <ResumeIcon s={s} />
                    <span className="parcours-resume-tx">
                      <b>{pathName(s.path, "title", locale)}</b>
                      <small>
                        {[
                          tr("reading.count", { read: s.done, total: s.path.notes.length }),
                          s.next[1],
                          ago(s.last, locale),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </dialog>
      )}
    </section>
  );
}
