"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DictationVine } from "@/components/play/DictationVine";
import { SNAIL } from "@/lib/dictation-art";
import { LANG_INFO, check, checkPieces, joinPieces, piecesFor, type Checked, type DictationLang, type Sound } from "@/lib/dictation";
import { BARS, type useClip } from "@/lib/client/use-clip";
import { removeDictationCards, saveDictationCards } from "@/lib/client/dictation-cards";
import { recordActivity } from "@/lib/personal";
import type { Seg } from "@/lib/typed-answer";

// A dictation, full screen: each sound heard, written and corrected, then the
// end screen. Opened by components/play/Dictation.tsx, which draws the sounds
// and plays the first one (the tap on "Commencer" is what lets iOS play).

export interface Question {
  sound: Sound;
  /** Pieces to put in order, for a language in another alphabet. */
  bank: string[];
}
type Tr = (k: string, v?: Record<string, string | number>) => string;

export const questionsOf = (sounds: readonly Sound[], all: readonly Sound[], lang: DictationLang): Question[] =>
  sounds.map((sound) => ({
    sound,
    bank: LANG_INFO[lang].script
      ? piecesFor(
          sound.t,
          Array.from({ length: 6 }, () => all[Math.floor(Math.random() * all.length)].t),
          lang,
        )
      : [],
  }));

const icon = (d: React.ReactNode) => (
  <svg className="dc-ic" viewBox="0 0 24 24" aria-hidden="true">
    {d}
  </svg>
);
const SPEAKER = icon(
  <>
    <path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </>,
);

interface Result {
  sound: Sound;
  good: boolean;
  typed: string;
}

export function DictationRun({
  first,
  lang,
  langName,
  notes,
  clip,
  tr,
  onHeard,
  onClose,
}: {
  first: Question[];
  lang: DictationLang;
  langName: string;
  notes: [string, string][];
  clip: ReturnType<typeof useClip>;
  tr: Tr;
  /** A sound has been answered: it won't come back soon. */
  onHeard: (s: Sound) => void;
  onClose: () => void;
}) {
  const [queue, setQueue] = useState(first);
  const [i, setI] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [answer, setAnswer] = useState<Checked | null>(null);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [typing, setTyping] = useState(!LANG_INFO[lang].script);
  const [end, setEnd] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const go = useRef<HTMLButtonElement>(null);

  const total = queue.length;
  const { sound, bank } = queue[Math.min(i, total - 1)];
  const info = LANG_INFO[lang];
  const good = answer ? answer.verdict !== "ko" : false;
  const { play, stop, playing, wave, duration } = clip;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!d.open) d.showModal();
    input.current?.focus({ preventScroll: true });
    // The phone's keyboard covers a fixed box without shrinking it: follow
    // what is left of the screen, so "Vérifier" stays above the keys.
    const vv = window.visualViewport;
    const fit = () => {
      if (!vv) return;
      d.style.height = `${vv.height}px`;
      d.style.top = `${vv.offsetTop}px`;
      setKeyboard(window.innerWidth < 768 && vv.height < 560);
    };
    fit();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    document.documentElement.classList.add("dc-open");
    return () => {
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
      document.documentElement.classList.remove("dc-open");
    };
  }, []);

  // The next clip is in the browser's cache by the time it's asked.
  const nextSrc = queue[i + 1]?.sound.src;
  useEffect(() => {
    if (nextSrc) void fetch(nextSrc).catch(() => {});
  }, [nextSrc]);

  const close = () => {
    stop();
    onClose();
  };

  const submit = (skip: boolean) => {
    if (answer) return;
    const text = skip ? "" : typing ? typed : joinPieces(picked.map((k) => bank[k]), sound.t, lang);
    if (!skip && !text.trim()) {
      play(sound.src);
      return;
    }
    const c = skip || typing ? check(text, sound, lang) : checkPieces(picked.map((k) => bank[k]), sound, lang);
    const ok = c.verdict !== "ko";
    flushSync(() => {
      setAnswer(c);
      setTyped(text);
      setResults((r) => [...r, { sound, good: ok, typed: text }]);
    });
    go.current?.focus({ preventScroll: true });
    onHeard(sound);
    recordActivity("c");
    if (!ok) play(sound.src);
  };

  const ask = (q: Question[], at: number) => {
    // Synchronous, so that the focus is still the tap's: iOS opens the
    // keyboard for nothing else.
    flushSync(() => {
      setQueue(q);
      setI(at);
      setAnswer(null);
      setTyped("");
      setPicked([]);
      setEnd(false);
      if (!at) setResults([]);
    });
    input.current?.focus({ preventScroll: true });
    play(q[at].sound.src);
  };
  const next = () => {
    if (i + 1 < total) ask(queue, i + 1);
    else {
      stop();
      setEnd(true);
    }
  };

  const right = results.filter((r) => r.good).length;
  const missed = results.filter((r) => !r.good);
  const peaks = wave?.src === sound.src ? wave.peaks : null;
  const mood = end || (answer && good) ? " dc-hop" : answer ? " dc-sad" : "";

  return (
    <dialog
      ref={dialog}
      className={`dc dc-run${playing ? " dc-sing dc-goes" : ""}${answer ? " dc-done" : ""}${end ? " dc-isend" : ""}${keyboard && !end ? " dc-haskb" : ""}${mood}`}
      aria-label={tr("dictee.title")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClose={close}
    >
      <div className="dc-top">
        <button type="button" className="dc-x" aria-label={tr("dictee.quit")} onClick={close}>
          {icon(<path d="M6 6l12 12M18 6 6 18" />)}
        </button>
        <div className="dc-segs" aria-hidden="true">
          {queue.map((_, k) => (
            <i key={k} className={results[k] ? (results[k].good ? "dc-ok" : "dc-ko") : k === i ? "dc-now" : undefined} />
          ))}
        </div>
        <span className="dc-ct">{end ? tr("dictee.over") : tr("dictee.count", { n: i + 1, total })}</span>
      </div>
      <div className="dc-stage">
        <DictationVine
          total={total}
          done={results.map((r) => r.good)}
          at={i}
          end={end}
          caption={tr(end ? "dictee.capEnd" : !answer ? "dictee.capAsk" : good ? "dictee.capOk" : "dictee.capKo")}
          sub={
            end
              ? missed.length
                ? tr("dictee.subEnd", { n: right, m: missed.length })
                : tr("dictee.subAll")
              : results.length
                ? tr("dictee.sub", { n: right, total: results.length })
                : tr("dictee.subStart", { n: total })
          }
        />
        {end ? (
          <End
            right={right}
            total={results.length}
            missed={missed}
            lang={lang}
            notes={notes}
            tr={tr}
            play={play}
            onRedo={() => ask(queue.filter((q) => missed.some((m) => m.sound === q.sound)), 0)}
            onClose={close}
          />
        ) : (
          <div className="dc-work">
            <div className="dc-body">
              <p className="dc-k dc-dot">{langName}</p>
              <h1>{tr(typing ? "dictee.write" : "dictee.order")}</h1>
              <div className="dc-play">
                <button type="button" className="dc-say" aria-label={tr("dictee.again")} onClick={() => play(sound.src)}>
                  {SPEAKER}
                </button>
                <div className="dc-wave" aria-hidden="true" style={{ "--dur": `${duration}s` } as React.CSSProperties}>
                  {Array.from({ length: BARS }, (_, k) => (
                    <i
                      key={k}
                      style={{
                        height: `${Math.round(12 + 88 * (peaks ? peaks[k] : 0.06))}%`,
                        animationDelay: `${((k / BARS) * duration).toFixed(2)}s`,
                      }}
                    />
                  ))}
                </div>
                <button type="button" className="dc-slow" onClick={() => play(sound.src, true)}>
                  <span dangerouslySetInnerHTML={{ __html: SNAIL }} />
                  {tr("dictee.slow")}
                </button>
              </div>
              {clip.failed && (
                <p className="dc-tip" role="alert">
                  {tr("dictee.failed")}
                </p>
              )}
              {answer ? (
                <p className={`dc-inp ${good ? "dc-ok" : "dc-ko"}`} lang={answer.reading ? undefined : info.tag} dir="auto">
                  <span>{typed ? <Segs of={answer.mine} as="s" /> : "…"}</span>
                </p>
              ) : typing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit(false);
                  }}
                >
                  <input
                    ref={input}
                    className="dc-inp"
                    type="text"
                    aria-label={tr("dictee.yours")}
                    placeholder={tr("dictee.placeholder")}
                    lang={info.script ? undefined : info.tag}
                    dir="auto"
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="done"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                </form>
              ) : (
                <div lang={info.tag} dir={info.script === "arabic" ? "rtl" : undefined}>
                  <div className="dc-line" role="group" aria-label={tr("dictee.yours")}>
                    {picked.map((k, j) => (
                      <button type="button" key={k} className="dc-chip" onClick={() => setPicked(picked.filter((_, x) => x !== j))}>
                        {bank[k]}
                      </button>
                    ))}
                  </div>
                  <div className="dc-bank">
                    {bank.map((c, k) => {
                      const used = picked.includes(k);
                      return (
                        <button
                          type="button"
                          key={k}
                          className={`dc-chip${used ? " dc-used" : ""}`}
                          disabled={used}
                          onClick={() => setPicked([...picked, k])}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {!answer && info.script && (
                <button
                  type="button"
                  className="dc-quiet"
                  onClick={() => {
                    flushSync(() => setTyping(!typing));
                    input.current?.focus({ preventScroll: true });
                  }}
                >
                  {tr(typing ? "dictee.toPieces" : sound.r ? "dictee.toReading" : "dictee.toKeyboard")}
                </button>
              )}
            </div>
            <div className="dc-foot">
              {!answer ? (
                <>
                  <div className="dc-acts">
                    <button type="button" className="dc-quiet" onClick={() => submit(true)}>
                      {tr("dictee.skip")}
                    </button>
                    <button type="button" className="dc-btn" onClick={() => submit(false)}>
                      {tr("dictee.check")}
                    </button>
                  </div>
                  <p className="dc-keys">
                    {typing && (
                      <span>
                        <kbd>{tr("dictee.enter")}</kbd> {tr("dictee.check").toLowerCase()}
                      </span>
                    )}
                    <span>{tr(typing ? "dictee.hint" : "dictee.hintPieces")}</span>
                  </p>
                </>
              ) : (
                <div className={`dc-fb${good ? "" : " dc-ko"}`}>
                  <div role="status">
                    <p className="dc-h">
                      {good ? OK : KO}
                      {tr(good ? "dictee.ok" : answer.close ? "dictee.almost" : "dictee.was")}
                    </p>
                    <p className="dc-ans">
                      <span lang={info.tag} dir="auto">
                        {answer.reading ? sound.t : <Segs of={answer.right} as="mark" />}
                      </span>
                      <button type="button" className="dc-hear" aria-label={tr("dictee.again")} onClick={() => play(sound.src)}>
                        {SPEAKER}
                      </button>
                    </p>
                    <p className="dc-fr">
                      {sound.r && (
                        <>
                          {answer.reading ? <Segs of={answer.right} as="mark" /> : sound.r}
                          {" · "}
                        </>
                      )}
                      <span lang="fr">{sound.s}</span>
                    </p>
                    {answer.letter && <p className="dc-tip">{tr("dictee.accent", { good: answer.letter[0], bad: answer.letter[1] })}</p>}
                    {answer.verdict === "space" && <p className="dc-tip">{tr("dictee.space")}</p>}
                  </div>
                  <div className="dc-acts">
                    <button ref={go} type="button" className="dc-btn" onClick={next}>
                      {tr(i + 1 < total ? "dictee.next" : "dictee.finish")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Segs({ of, as: Tag }: { of: Seg[]; as: "s" | "mark" }) {
  return of.map((s, k) => (s.ok ? <span key={k}>{s.text}</span> : <Tag key={k}>{s.text}</Tag>));
}

function End({
  right,
  total,
  missed,
  lang,
  notes,
  tr,
  play,
  onRedo,
  onClose,
}: {
  right: number;
  total: number;
  missed: Result[];
  lang: DictationLang;
  notes: [string, string][];
  tr: Tr;
  play: (src: string) => void;
  onRedo: () => void;
  onClose: () => void;
}) {
  const [kept, setKept] = useState(true);
  const fresh = useRef<Sound[] | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const save = () =>
    saveDictationCards(missed.map((m) => m.sound), notes, lang, { question: tr("dictee.write"), play: tr("dictee.again") });
  // Ticked from the start: the cards are there when the screen is, and only
  // the ones this dictation added go when it is unticked.
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    fresh.current ??= save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const c = 2 * Math.PI * 48;
  return (
    <div className="dc-work dc-end">
      <div className="dc-body">
        <div className="dc-score">
          <svg className="dc-ring" viewBox="0 0 124 124" aria-hidden="true">
            <circle cx="62" cy="62" r="48" />
            {right > 0 && (
              <circle className="dc-a" cx="62" cy="62" r="48" strokeDasharray={c} strokeDashoffset={c * (1 - right / total)} />
            )}
            <text x="62" y="74">
              {right}/{total}
            </text>
          </svg>
          <div>
            <h1 ref={title} tabIndex={-1}>
              {tr("dictee.endTitle")}
            </h1>
            <p className="dc-fr">{tr("dictee.endScore", { n: right, total })}</p>
          </div>
        </div>
        {missed.length > 0 && (
          <>
            <p className="dc-k">{tr("dictee.missed")}</p>
            <ul className="dc-miss">
              {missed.map((m, k) => (
                <li key={k}>
                  <div>
                    <b lang={LANG_INFO[lang].tag} dir="auto">
                      {m.sound.t}
                      {m.typed && <s>{m.typed}</s>}
                    </b>
                    <small>
                      {m.sound.r && `${m.sound.r} · `}
                      <span lang="fr">{m.sound.s}</span>
                    </small>
                  </div>
                  <button type="button" className="dc-hear" aria-label={tr("dictee.againOf", { word: m.sound.t })} onClick={() => play(m.sound.src)}>
                    {SPEAKER}
                  </button>
                </li>
              ))}
            </ul>
            <label className="dc-add">
              <input
                type="checkbox"
                checked={kept}
                onChange={(e) => {
                  setKept(e.target.checked);
                  if (e.target.checked) save();
                  else removeDictationCards(fresh.current ?? [], notes);
                }}
              />
              {tr("dictee.keep")}
            </label>
          </>
        )}
      </div>
      <div className="dc-foot">
        <div className="dc-acts">
          {missed.length > 0 && (
            <button type="button" className="dc-quiet" onClick={onRedo}>
              {tr("dictee.redo")}
            </button>
          )}
          <button type="button" className="dc-btn" onClick={onClose}>
            {tr("dictee.new")}
          </button>
        </div>
      </div>
    </div>
  );
}

const OK = (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <circle cx="14" cy="14" r="13" fill="var(--garden-fill)" />
    <path d="m8 14.5 4 4 8-9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const KO = (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <circle cx="14" cy="14" r="12" fill="none" stroke="var(--dc-warn)" strokeWidth="2.6" />
    <path d="M14 8v7M14 19.5h.01" stroke="var(--dc-warn)" strokeWidth="3.2" strokeLinecap="round" />
  </svg>
);
