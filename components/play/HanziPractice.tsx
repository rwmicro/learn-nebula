"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HanziPad, type PadHandle, type PadResult, type Strokes } from "@/components/play/HanziPad";
import { useLocale } from "@/lib/client/use-locale";
import {
  HANZI_KEY,
  HANZI_LANGS,
  HANZI_TAG,
  countSet,
  gradeOf,
  isHanziLang,
  recordHanzi,
  series,
  strokesFile,
  type HanziIndex,
  type HanziLang,
  type Mistake,
  type WordTuple,
} from "@/lib/hanzi";
import { t } from "@/lib/i18n";
import { recordActivity } from "@/lib/personal";
import { dayKey, emptyProgress, parseProgress, type Grade, type Progress } from "@/lib/srs";

// /ecrire/: the Chinese characters of the notes, written with a finger, a pen
// or the mouse. Three moments: the choice (a language, or one note of it), the
// series of ten, its summary. A character met for the first time is shown,
// traced over its model, then written from memory; one already met is written
// from memory straight away. What the series found feeds the same scheduler as
// the flashcards (lib/srs.ts), under its own key.

const LANG_KEY = "gk-hanzi-lang";
const GRID_SHORT = 60;

type Phase = "home" | "run" | "end";
type Step = "trace" | "recall";
interface Run {
  queue: string[];
  pos: number;
  step: Step;
  /** Restarts the pad ("Recommencer"). */
  round: number;
  results: Record<string, Grade>;
}

const strokesCache = new Map<string, Promise<Strokes>>();
function loadStrokes(c: string): Promise<Strokes> {
  let p = strokesCache.get(c);
  if (!p) {
    p = fetch(`/hanzi/${strokesFile(c)}`).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<Strokes>;
    });
    p.catch(() => strokesCache.delete(c));
    strokesCache.set(c, p);
  }
  return p;
}

function readProgress(): Progress {
  try {
    return parseProgress(localStorage.getItem(HANZI_KEY));
  } catch {
    return emptyProgress();
  }
}

/** #note=<slug>, #lang=<zh|tec|hak>: what a note's card links to. */
function readHash(): { lang?: HanziLang; note?: string } {
  const q = new URLSearchParams(location.hash.slice(1));
  const note = q.get("note") ?? undefined;
  const lang = q.get("lang");
  return { note, lang: isHanziLang(lang) ? lang : undefined };
}

export function HanziPractice({ counts, src }: { counts: Record<HanziLang, number>; src: string }) {
  const locale = useLocale();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t(`ecrire.${k}`, v, locale), [locale]);

  const [index, setIndex] = useState<HanziIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [lang, setLang] = useState<HanziLang>("zh");
  const [note, setNote] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>(emptyProgress);
  const [phase, setPhase] = useState<Phase>("home");
  const [run, setRun] = useState<Run | null>(null);
  const [all, setAll] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch(src)
      .then((r) => (r.ok ? (r.json() as Promise<HanziIndex>) : Promise.reject(new Error(String(r.status)))))
      .then((ix) => {
        const h = readHash();
        const of = HANZI_LANGS.find((l) => ix[l].notes.some((n) => n.slug === h.note));
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(LANG_KEY);
        } catch {
          /* private mode */
        }
        const l = of ?? h.lang ?? (isHanziLang(saved) ? saved : "zh");
        setLang(ix[l].c ? l : (HANZI_LANGS.find((x) => ix[x].c) ?? "zh"));
        setNote(of ? h.note! : null);
        setIndex(ix);
      })
      .catch(() => setFailed(true));
  }, [src]);

  useEffect(() => {
    load();
    const read = () => setProgress(readProgress());
    read();
    const evs = ["gk:progress-imported", "gk:progress-synced", "pageshow"];
    evs.forEach((e) => window.addEventListener(e, read));
    return () => evs.forEach((e) => window.removeEventListener(e, read));
  }, [load]);

  const retry = () => {
    setFailed(false);
    load();
  };

  const data = index?.[lang];
  const today = dayKey();
  const picked = data?.notes.find((n) => n.slug === note) ?? null;
  const chars = useMemo(() => [...(picked ? picked.c : (data?.c ?? ""))], [picked, data]);
  const count = countSet(chars, progress, today);
  const next = series(chars, progress, today);

  const pickLang = (l: HanziLang) => {
    setLang(l);
    setNote(null);
    setAll(false);
    history.replaceState(null, "", `#lang=${l}`);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* private mode */
    }
  };
  const pickNote = (slug: string | null) => {
    setNote(slug);
    setAll(false);
    history.replaceState(null, "", slug ? `#note=${slug}` : `#lang=${lang}`);
    top.current?.scrollIntoView({ block: "nearest" });
  };

  const start = (queue: string[]) => {
    if (!queue.length) return;
    setRun({ queue, pos: 0, step: progress.cards[queue[0]] ? "recall" : "trace", round: 0, results: {} });
    setPhase("run");
    window.scrollTo({ top: 0 });
  };

  /** A character written from memory: keep its grade. */
  const keep = (c: string, g: Grade) => {
    // Read again: another tab may have written since.
    const p = recordHanzi(readProgress(), c, g, dayKey());
    setProgress(p);
    try {
      localStorage.setItem(HANZI_KEY, JSON.stringify(p));
    } catch {
      /* quota, private mode: the series goes on, unsaved */
    }
    recordActivity("c");
    setRun((r) => {
      if (!r) return r;
      // A forgotten one comes back once, at the end.
      const again = g === "again" && !(c in r.results);
      return { ...r, results: { ...r.results, [c]: r.results[c] ?? g }, queue: again ? [...r.queue, c] : r.queue };
    });
  };

  const forward = () => {
    if (!run) return;
    const pos = run.pos + 1;
    if (pos >= run.queue.length) {
      setPhase("end");
      window.scrollTo({ top: 0 });
      return;
    }
    setRun({ ...run, pos, step: progress.cards[run.queue[pos]] ? "recall" : "trace", round: 0 });
  };

  const words = data?.words ?? {};
  const lname = (l: HanziLang) => tr(`lang_${l}`);

  if (phase === "run" && run && data)
    return (
      <div className="ec" data-phase="run">
        <div className="ec-bar">
          <button type="button" className="ec-quit" onClick={() => setPhase(Object.keys(run.results).length ? "end" : "home")}>
            {tr("quit")}
          </button>
          <progress max={run.queue.length} value={run.pos} aria-label={tr("progress", { i: run.pos + 1, n: run.queue.length })} />
          <span aria-hidden="true">
            {run.pos + 1} / {run.queue.length}
          </span>
        </div>
        <WriteOne
          key={`${run.pos}:${run.step}:${run.round}`}
          tr={tr}
          lang={lang}
          char={run.queue[run.pos]}
          word={words[run.queue[run.pos]]}
          step={run.step}
          upcoming={run.queue[run.pos + 1]}
          last={run.pos + 1 >= run.queue.length}
          // Only the first go counts, not "Recommencer".
          onGrade={(g) => run.round === 0 && keep(run.queue[run.pos], g)}
          onRestart={() => setRun({ ...run, round: run.round + 1 })}
          onRecall={() => setRun({ ...run, step: "recall", round: 0 })}
          onNext={forward}
        />
      </div>
    );

  if (phase === "end" && run) {
    const done = Object.entries(run.results);
    const clean = done.filter(([, g]) => g === "good").length;
    const slips = done.filter(([, g]) => g !== "good").map(([c]) => c);
    return (
      <div className="ec" data-phase="end">
        <section className="ec-card ec-end" aria-live="polite">
          <h2>{tr("endTitle", { n: done.length })}</h2>
          <p>{clean === done.length ? tr("endClean") : tr("endMixed", { k: clean, n: done.length })}</p>
          <ul className="ec-chars">
            {done.map(([c, g]) => (
              <li key={c} className={`is-${g}`}>
                <b lang={HANZI_TAG[lang]}>{c}</b>
                <small>{words[c]?.[1]?.split(" / ")[0] || "\u00a0"}</small>
                <span>{tr(`grade_${g}`)}</span>
              </li>
            ))}
          </ul>
          <div className="ec-actions">
            {slips.length > 0 && (
              <button type="button" className="ec-ghost" onClick={() => start(slips)}>
                {tr("redo", { n: slips.length })}
              </button>
            )}
            {next.length > 0 && (
              <button type="button" className="ec-go" onClick={() => start(next)}>
                {tr("another")}
              </button>
            )}
          </div>
          <button type="button" className="ec-quit" onClick={() => setPhase("home")}>
            {tr("backHome")}
          </button>
        </section>
      </div>
    );
  }

  const shown = all ? chars : chars.slice(0, GRID_SHORT);
  const stateOf = (c: string) => {
    const s = progress.cards[c];
    return !s ? undefined : s.due <= today ? "due" : "known";
  };
  return (
    <div className="ec" data-phase="home" ref={top}>
      <div className="ec-langs" role="radiogroup" aria-label={tr("langs")}>
        {HANZI_LANGS.filter((l) => counts[l] > 0).map((l) => (
          <button key={l} type="button" role="radio" aria-checked={l === lang} onClick={() => pickLang(l)}>
            <b>{lname(l)}</b>
            <small>{tr("nChars", { n: counts[l] })}</small>
          </button>
        ))}
      </div>

      {failed ? (
        <div className="ec-card ec-hero" role="alert">
          <p>{tr("failed")}</p>
          <button type="button" className="ec-go" onClick={retry}>
            {tr("retry")}
          </button>
        </div>
      ) : !data ? (
        <div className="ec-card ec-hero" aria-busy="true">
          <span className="sk" style={{ width: "40%" }} />
          <span className="sk" style={{ width: "100%", height: "3.4rem" }} />
          <span className="sk" style={{ width: "60%", height: "3.25rem" }} />
        </div>
      ) : (
        <div className="ec-cols">
          <div>
            <section className="ec-card ec-hero">
              <h2>{picked ? picked.title : tr("setLang", { lang: lname(lang) })}</h2>
              {picked && (
                <button type="button" className="ec-link" onClick={() => pickNote(null)}>
                  {tr("allNotes", { lang: lname(lang) })}
                </button>
              )}
              <p className="ec-next" lang={HANZI_TAG[lang]} aria-hidden="true">
                {next.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </p>
              <p className="ec-sum">
                {count.due > 0
                  ? tr("sumDue", { n: count.due })
                  : count.fresh > 0
                    ? tr("sumNew", { n: Math.min(next.length, count.fresh) })
                    : next.length
                      ? tr("sumMore")
                      : tr("sumDone")}
              </p>
              <div className="ec-meter" role="img" aria-label={tr("known", { k: count.known + count.due, n: count.total })}>
                <i style={{ width: `${((count.known + count.due) / Math.max(1, count.total)) * 100}%` }} />
              </div>
              <p className="ec-known">{tr("known", { k: count.known + count.due, n: count.total })}</p>
              <button type="button" className="ec-go" disabled={!next.length} onClick={() => start(next)}>
                {tr("start")}
              </button>
            </section>

            <h2 className="ec-h">{tr("gridTitle")}</h2>
            <p className="ec-hint">{tr("gridHint")}</p>
            <ul className="ec-gridlist" lang={HANZI_TAG[lang]}>
              {shown.map((c) => (
                <li key={c}>
                  <button
                    type="button"
                    data-s={stateOf(c)}
                    title={[words[c]?.[1], words[c]?.[2]].filter(Boolean).join(" · ") || undefined}
                    onClick={() => start([c])}
                  >
                    {c}
                  </button>
                </li>
              ))}
            </ul>
            {chars.length > shown.length && (
              <button type="button" className="ec-ghost ec-more" onClick={() => setAll(true)}>
                {tr("showAll", { n: chars.length })}
              </button>
            )}
            {data.missing && (
              <p className="ec-hint">
                {tr("missing")} <span lang={HANZI_TAG[lang]}>{[...data.missing].join(" ")}</span>
              </p>
            )}
          </div>

          <section className="ec-notes">
            <h2 className="ec-h">{tr("byNote")}</h2>
            <ul>
              {data.notes.map((n) => {
                const k = countSet([...n.c], progress, today);
                return (
                  <li key={n.slug}>
                    <button type="button" aria-pressed={n.slug === note} onClick={() => pickNote(n.slug === note ? null : n.slug)}>
                      <span>{n.title}</span>
                      <small>
                        {k.known + k.due} / {k.total}
                      </small>
                      <i className="ec-meter" aria-hidden="true">
                        <i style={{ width: `${((k.known + k.due) / k.total) * 100}%` }} />
                      </i>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
      <p className="ec-credit">
        {tr("credit")}{" "}
        <a href="https://github.com/skishore/makemeahanzi" target="_blank" rel="noopener noreferrer">
          Make Me a Hanzi
        </a>{" "}
        (<a href="/hanzi/ARPHICPL.TXT">Arphic Public License</a>),{" "}
        <a href="https://hanziwriter.org/" target="_blank" rel="noopener noreferrer">
          Hanzi Writer
        </a>{" "}
        (MIT).
      </p>
    </div>
  );
}

/** One character, one pass: over its model, or from memory. */
function WriteOne({
  tr,
  lang,
  char,
  word,
  step,
  upcoming,
  last,
  onGrade,
  onRestart,
  onRecall,
  onNext,
}: {
  tr: (k: string, v?: Record<string, string | number>) => string;
  lang: HanziLang;
  char: string;
  word?: WordTuple;
  step: Step;
  upcoming?: string;
  last: boolean;
  onGrade: (g: Grade) => void;
  onRestart: () => void;
  onRecall: () => void;
  onNext: () => void;
}) {
  const [strokes, setStrokes] = useState<Strokes | null>(null);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  const [mistake, setMistake] = useState<Mistake | null>(null);
  const [model, setModel] = useState(step === "trace");
  const [helped, setHelped] = useState(false);
  const [done, setDone] = useState<Grade | null>(null);
  const [showing, setShowing] = useState(false);
  const pad = useRef<PadHandle>(null);
  const go = useRef<HTMLButtonElement>(null);

  const load = useCallback(() => {
    loadStrokes(char).then(setStrokes, () => setFailed(true));
  }, [char]);
  useEffect(load, [load]);
  const retry = () => {
    setFailed(false);
    load();
  };
  useEffect(() => {
    if (strokes && upcoming) loadStrokes(upcoming).catch(() => {});
  }, [strokes, upcoming]);
  // Enter goes on, without a trip to the button.
  useEffect(() => {
    if (done) go.current?.focus({ preventScroll: true });
  }, [done]);

  const [w, reading, sense, clip] = word ?? [char, "", "", ""];
  const recall = step === "recall";
  // Nothing to go by but the character itself: it is shown, to copy.
  const blind = !reading && !sense;
  const hide = recall && !done && !blind;

  const finish = (r: PadResult) => {
    const g = gradeOf(r.strokes, r.missed, helped);
    setMistake(null);
    setDone(g);
    if (recall) onGrade(g);
  };
  const play = () => {
    void new Audio(clip).play().catch(() => {});
  };

  const say = (m: Mistake) =>
    m.why === "later"
      ? tr("m_later", { n: m.n, k: n + 1 })
      : m.why === "done"
        ? tr("m_done", { n: m.n })
        : m.why === "backwards"
          ? tr(`m_back_${m.dir}`)
          : tr(`m_${m.why}`);

  const total = strokes?.strokes.length ?? 0;
  const line = done
    ? recall
      ? tr(`done_${done}`)
      : tr("doneTrace")
    : mistake
      ? say(mistake)
      : showing
        ? tr("watch")
        : recall
          ? tr(blind ? "copy" : "recall")
          : tr("trace");

  return (
    <div className="ec-write">
      <div className="ec-word">
        <p className="ec-step">{tr(recall ? "stepRecall" : "stepTrace")}</p>
        <p className="ec-w" lang={HANZI_TAG[lang]}>
          {[...w].map((c, i) =>
            c === char ? (
              <b key={i} className={hide ? "is-hidden" : undefined}>
                {hide ? <span className="sr-only">{tr("hidden")}</span> : c}
              </b>
            ) : (
              <span key={i}>{c}</span>
            ),
          )}
        </p>
        <div className="ec-about">
          {clip && (
            <button type="button" className="ec-listen" aria-label={tr("listen")} title={tr("listen")} onClick={play}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6" />
              </svg>
            </button>
          )}
          <p className="ec-read">
            {reading && <b>{reading}</b>}
            {reading && sense && <i aria-hidden="true"> · </i>}
            {sense && <span>{sense}</span>}
          </p>
        </div>
      </div>

      <div className="ec-board">
        {failed ? (
          <div className="ec-pad ec-pad-off" role="alert">
            <p>{tr("failed")}</p>
            <button type="button" className="ec-go" onClick={retry}>
              {tr("retry")}
            </button>
          </div>
        ) : strokes ? (
          <HanziPad
            ref={pad}
            char={char}
            data={strokes}
            outline={model || !!done}
            intro={step === "trace"}
            label={tr("padLabel", { n: total })}
            onStroke={(k) => {
              setN(k);
              setMistake(null);
            }}
            onMistake={setMistake}
            onDone={finish}
          />
        ) : (
          <div className="ec-pad" aria-busy="true" />
        )}
        <p className={`ec-say${mistake ? " is-bad" : done ? ` is-${recall ? done : "good"}` : ""}`} role="status">
          <span>{line}</span>
          {total > 0 && (
            <small>
              {Math.min(n, total)} / {total}
            </small>
          )}
        </p>
      </div>

      <div className="ec-tools">
        {done ? (
          <>
            <button type="button" className="ec-ghost" onClick={onRestart}>
              {tr("restart")}
            </button>
            <button type="button" className="ec-go" ref={go} onClick={recall ? onNext : onRecall}>
              {recall ? tr(last ? "finish" : "next") : tr("toRecall")}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="ec-ghost"
              disabled={!strokes || showing}
              onClick={async () => {
                setHelped(true);
                setShowing(true);
                setMistake(null);
                await pad.current?.show();
                setShowing(false);
              }}
            >
              {tr("show")}
            </button>
            <button
              type="button"
              className="ec-ghost"
              disabled={!strokes || showing}
              onClick={() => {
                setHelped(true);
                pad.current?.hint();
              }}
            >
              {tr("hint")}
            </button>
            <button
              type="button"
              className="ec-ghost"
              aria-pressed={model}
              disabled={!strokes}
              onClick={() => {
                if (!model) setHelped(true);
                setModel(!model);
              }}
            >
              {tr("model")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
