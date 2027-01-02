"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { recordActivity } from "@/lib/personal";
import { recordReview } from "@/lib/srs-log";
import { dayKey } from "@/lib/srs";
import { loadSettings } from "@/lib/client/srs-settings";
import { QUIZ_EVENT, STUDY_EVENT } from "@/lib/client/path-study";
import { addQuestion, gradeQuestion, loadNoteDeck, recordCorrect, saveNoteDeck } from "@/lib/note-quiz";
import type { PathExamItem } from "@/lib/node/path-extras";
import {
  EXAM_ICON,
  EXAM_KEY,
  addExam,
  drawExam,
  examSize,
  isRight,
  itemKey,
  loadExams,
  notesToReread,
  parseRun,
  passMark,
  passed,
  type ExamAnswer,
  type ExamRecord,
  type ExamRun,
} from "@/lib/path-exam";

// The final test of a path, in three steps: the questions, one at a time,
// with no hint, no answer and no link to the notes; then the marking, where
// the multiple-choice ones mark themselves and the reader sets what they
// wrote beside the answer; then the score, the notes to read again and, from
// 80 %, the path's badge. A test under way lives in sessionStorage, its
// record in localStorage (lib/path-exam.ts).

interface Props {
  path: { slug: string; name: string; family: string | null };
  notes: { slug: string; title: string; href: string }[];
  items: PathExamItem[];
}

interface Result {
  asked: PathExamItem[];
  run: ExamRun;
  /** Earned with this very test. */
  newBadge: boolean;
}

const runKey = (slug: string) => `gkPathExamRun:${slug}`;

export function PathExam({ path, notes, items }: Props) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const byKey = useMemo(() => new Map(items.map((it) => [itemKey(it), it])), [items]);
  const titleOf = useMemo(() => new Map(notes.map((n) => [n.slug, n])), [notes]);
  const [run, setRun] = useState<ExamRun | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [record, setRecord] = useState<ExamRecord | null>(null);
  const [added, setAdded] = useState<"no" | "yes" | "failed">("no");
  const headRef = useRef<HTMLHeadingElement>(null);
  /** The step on screen, to move the focus only when it changes. */
  const shown = useRef("");

  useEffect(() => {
    loadSettings(); // the reader's target retention, for the grades below
    setRecord(loadExams()[path.slug] ?? null);
    try {
      const r = parseRun(sessionStorage.getItem(runKey(path.slug)), (k) => byKey.has(k));
      const toMark = r?.keys.filter((k) => !byKey.get(k)!.choices).length ?? 0;
      setRun(r?.phase === "mark" && r.at >= toMark ? null : r);
    } catch {
      /* no storage: the test simply doesn't outlive a reload */
    }
  }, [path.slug, byKey]);

  const step = result ? "done" : run ? `${run.phase}${run.at}` : "start";
  useEffect(() => {
    // Not on arrival, nor when a test is picked up again after a reload.
    if (shown.current && shown.current !== step) {
      headRef.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
    shown.current = step;
  }, [step]);

  const keep = (r: ExamRun | null) => {
    setRun(r);
    try {
      if (r) sessionStorage.setItem(runKey(path.slug), JSON.stringify(r));
      else sessionStorage.removeItem(runKey(path.slug));
    } catch {
      /* see above */
    }
  };

  const start = () => {
    setResult(null);
    setAdded("no");
    keep({ keys: drawExam(items).map(itemKey), phase: "ask", at: 0, answers: {}, marks: {} });
  };

  const finish = (r: ExamRun) => {
    const asked = r.keys.map((k) => byKey.get(k)!);
    const today = dayKey();
    const right = asked.filter((it) => isRight(it, r)).length;
    const before = loadExams();
    const after = addExam(before, path.slug, { right, total: asked.length, name: path.name, family: path.family }, today);
    try {
      localStorage.setItem(EXAM_KEY, JSON.stringify(after));
      for (const it of asked) {
        const ok = isRight(it, r);
        const deck = loadNoteDeck(localStorage, it.slug);
        // Like an answer on the note's own page: a question already in the
        // reviews is rescheduled, a right answer counts for "maîtrisée".
        if (deck.items[it.id]) saveNoteDeck(localStorage, it.slug, gradeQuestion(deck, it.id, ok ? "good" : "again", today));
        else if (ok) saveNoteDeck(localStorage, it.slug, recordCorrect(deck, it.id, today));
        recordReview(today, ok ? "good" : "again");
      }
      recordActivity("c", asked.length);
    } catch {
      /* storage blocked: the score still shows */
    }
    window.dispatchEvent(new CustomEvent(QUIZ_EVENT));
    window.dispatchEvent(new CustomEvent(STUDY_EVENT));
    setRecord(after[path.slug]);
    setResult({ asked, run: r, newBadge: !before[path.slug]?.pass && !!after[path.slug].pass });
    keep(null);
  };

  // --- the first screen ------------------------------------------------------
  if (!run && !result) {
    const size = examSize(items.length);
    const withQuiz = new Set(items.map((it) => it.slug)).size;
    return (
      <section className="pexam-card pexam-start">
        <h2 ref={headRef} tabIndex={-1}>
          {tr("pathExam.startTitle", { n: size })}
        </h2>
        <p>{tr("pathExam.startDraw", { n: withQuiz })}</p>
        <ul>
          <li>{tr("pathExam.ruleHelp")}</li>
          <li>{tr("pathExam.ruleMark")}</li>
          <li>{tr("pathExam.rulePass", { n: passMark(size), total: size })}</li>
        </ul>
        {record && (
          <p className="pexam-best">
            {record.pass && <Medal />}
            <span>{tr("pathExam.best", { n: record.best, total: record.of })}</span>
          </p>
        )}
        <button type="button" className="pexam-go" onClick={start}>
          {tr(record ? "pathExam.again" : "pathExam.start")}
        </button>
      </section>
    );
  }

  // --- the score ---------------------------------------------------------------
  if (result) {
    const total = result.asked.length;
    const missed = result.asked.filter((it) => !isRight(it, result.run));
    const right = total - missed.length;
    const ok = passed(right, total);
    const reread = notesToReread(missed);
    const addMissed = () => {
      try {
        const today = dayKey();
        for (const it of missed) {
          const deck = loadNoteDeck(localStorage, it.slug);
          if (deck.items[it.id]) continue; // graded when the test ended
          const title = titleOf.get(it.slug)?.title ?? it.slug;
          saveNoteDeck(localStorage, it.slug, addQuestion(deck, it.id, { q: it.q, a: it.a, url: it.url, title }, "again", today));
        }
        window.dispatchEvent(new CustomEvent(QUIZ_EVENT));
        setAdded("yes");
      } catch {
        setAdded("failed");
      }
    };
    return (
      <section className="pexam-result">
        <div className={`pexam-card pexam-score${ok ? " is-pass" : ""}`}>
          {ok && <Medal />}
          <h2 ref={headRef} tabIndex={-1}>
            <span className="pexam-score-n">{tr("pathExam.score", { n: right, total })}</span>
          </h2>
          <p>
            {ok
              ? tr(result.newBadge ? "pathExam.passNew" : "pathExam.passAgain")
              : tr("pathExam.fail", { n: passMark(total) - right })}
          </p>
        </div>

        {reread.length > 0 ? (
          <>
            <h2 className="pexam-h">{tr("pathExam.reread")}</h2>
            <ul className="pexam-notes">
              {reread.map(({ slug, n }) => (
                <li key={slug}>
                  <a href={titleOf.get(slug)?.href}>{titleOf.get(slug)?.title ?? slug}</a>
                  <small>{tr(n === 1 ? "pathExam.missed1" : "pathExam.missedN", { n })}</small>
                </li>
              ))}
            </ul>
            <details className="pexam-missed">
              <summary>{tr("pathExam.seeMissed")}</summary>
              <ol>
                {missed.map((it) => (
                  <li key={itemKey(it)}>
                    <div className="pexam-html" dangerouslySetInnerHTML={{ __html: it.q }} />
                    <Yours it={it} a={result.run.answers[itemKey(it)]} tr={tr} />
                    <Expected it={it} tr={tr} />
                  </li>
                ))}
              </ol>
            </details>
          </>
        ) : (
          <p className="pexam-perfect">{tr("pathExam.perfect")}</p>
        )}

        <div className="pexam-actions" aria-live="polite">
          {missed.length > 0 &&
            (added === "yes" ? (
              <p className="pexam-added">
                {tr("pathExam.added")} <a href="/cartes/revision/">{tr("quiz.reviewLink")}</a>
              </p>
            ) : (
              <button type="button" className="pexam-go" onClick={addMissed}>
                {tr("pathExam.addMissed")}
              </button>
            ))}
          {added === "failed" && <p className="pexam-added">{tr("quiz.noStorage")}</p>}
          <button type="button" className="pexam-btn" onClick={start}>
            {tr("pathExam.again")}
          </button>
          <a className="pexam-btn" href={`/parcours/${path.slug}/`}>
            {tr("pathExam.toPath")}
          </a>
        </div>
      </section>
    );
  }

  const r = run!;
  const asked = r.keys.map((k) => byKey.get(k)!);
  const open = asked.filter((it) => !it.choices);

  // --- the marking ---------------------------------------------------------------
  if (r.phase === "mark") {
    const it = open[r.at];
    const k = itemKey(it);
    const mark = (ok: boolean) => {
      const next = { ...r, marks: { ...r.marks, [k]: ok } };
      if (r.at + 1 < open.length) keep({ ...next, at: r.at + 1 });
      else finish(next);
    };
    return (
      <section className="pexam-card">
        <Bar at={r.at} total={open.length} label={tr("pathExam.markStep", { n: r.at + 1, total: open.length })} />
        <h2 className="pexam-q pexam-html" ref={headRef} tabIndex={-1} dangerouslySetInnerHTML={{ __html: it.q }} />
        <Yours it={it} a={r.answers[k]} tr={tr} />
        <Expected it={it} tr={tr} />
        <div className="pexam-nav">
          <button
            type="button"
            className="pexam-btn pexam-btn--quiet"
            disabled={r.at === 0}
            onClick={() => keep({ ...r, at: r.at - 1 })}
          >
            {tr("pathExam.prev")}
          </button>
          <div className="pexam-marks" role="group" aria-label={tr("pathExam.markAria")}>
            <button type="button" className="pexam-btn pexam-btn--no" onClick={() => mark(false)}>
              {tr("pathExam.wrong")}
            </button>
            <button type="button" className="pexam-btn pexam-btn--yes" onClick={() => mark(true)}>
              {tr("pathExam.right")}
            </button>
          </div>
        </div>
      </section>
    );
  }

  // --- the questions ---------------------------------------------------------------
  const it = asked[r.at];
  const k = itemKey(it);
  const a = r.answers[k];
  const last = r.at === asked.length - 1;
  const answer = (x: ExamAnswer) => keep({ ...r, answers: { ...r.answers, [k]: x } });
  const answered = a?.c !== undefined || !!a?.t?.trim();
  const forward = () => {
    if (!last) keep({ ...r, at: r.at + 1 });
    else if (open.length) keep({ ...r, phase: "mark", at: 0 });
    else finish(r);
  };
  return (
    <section className="pexam-card">
      <Bar at={r.at} total={asked.length} label={tr("pathExam.step", { n: r.at + 1, total: asked.length })} />
      <h2 className="pexam-q pexam-html" ref={headRef} tabIndex={-1} dangerouslySetInnerHTML={{ __html: it.q }} />
      {it.choices ? (
        <div className="pexam-choices" role="radiogroup" aria-label={tr("quiz.choicesAria")}>
          {it.choices.map((c, i) => (
            <label key={i} className="pexam-choice">
              <input type="radio" name={k} checked={a?.c === i} onChange={() => answer({ c: i })} />
              <span className="pexam-html" dangerouslySetInnerHTML={{ __html: c.t }} />
            </label>
          ))}
        </div>
      ) : (
        <label className="pexam-write">
          <span>{tr("pathExam.write")}</span>
          <textarea
            key={k}
            rows={4}
            maxLength={2000}
            autoComplete="off"
            value={a?.t ?? ""}
            onChange={(e) => answer({ t: e.target.value })}
          />
        </label>
      )}
      <div className="pexam-nav">
        <button
          type="button"
          className="pexam-btn pexam-btn--quiet"
          disabled={r.at === 0}
          onClick={() => keep({ ...r, at: r.at - 1 })}
        >
          {tr("pathExam.prev")}
        </button>
        <button type="button" className={answered || last ? "pexam-go" : "pexam-btn"} onClick={forward}>
          {tr(last ? (open.length ? "pathExam.toMark" : "pathExam.toScore") : answered ? "pathExam.next" : "pathExam.skip")}
        </button>
      </div>
    </section>
  );
}

type Tr = (k: string, v?: Record<string, string | number>) => string;

function Bar({ at, total, label }: { at: number; total: number; label: string }) {
  return (
    <div className="pexam-bar">
      <p>{label}</p>
      <i aria-hidden="true">
        <i style={{ width: `${(100 * (at + 1)) / total}%` }} />
      </i>
    </div>
  );
}

/** What the reader answered. */
function Yours({ it, a, tr }: { it: PathExamItem; a: ExamAnswer | undefined; tr: Tr }) {
  const text = a?.t?.trim();
  return (
    <div className="pexam-yours">
      <b>{tr("pathExam.yours")}</b>
      {it.choices && a?.c !== undefined ? (
        <div className="pexam-html" dangerouslySetInnerHTML={{ __html: it.choices[a.c]?.t ?? "" }} />
      ) : (
        <p className={text ? undefined : "is-empty"}>{text || tr("pathExam.nothing")}</p>
      )}
    </div>
  );
}

function Expected({ it, tr }: { it: PathExamItem; tr: Tr }) {
  return (
    <div className="pexam-expected">
      <b>{tr("pathExam.expected")}</b>
      <div className="pexam-html" dangerouslySetInnerHTML={{ __html: it.a }} />
    </div>
  );
}

function Medal() {
  return (
    <span className="pexam-medal" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d={EXAM_ICON} />
      </svg>
    </span>
  );
}
