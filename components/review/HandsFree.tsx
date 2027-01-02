"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { createHandsFreeAudio, type HandsFreeAudio, type Upcoming } from "@/lib/client/hands-free-audio";
import { naturalVoiceOn, setNaturalVoice } from "@/lib/client/partner-voice";
import { piperSupported } from "@/lib/client/piper-voice";
import type { ReviewItem } from "@/lib/client/review-item";
import { systemSynth } from "@/lib/client/system-voice";
import { keepAwake } from "@/lib/client/wake-lock";
import { cardSpeech } from "@/lib/card-speech-dom";
import { htmlText } from "@/lib/deck-cards";
import {
  THINK_CHOICES,
  THINK_KEY,
  buildSteps,
  pickCards,
  readThink,
  sessionMinutes,
  stepOf,
  type Step,
} from "@/lib/hands-free";
import {
  VOICE_PREFS_KEY,
  chooseVoice,
  parseVoicePrefs,
  voiceOptions,
  type VoiceOption,
  type VoicePrefs,
} from "@/lib/read-aloud";
import { createPlayer, type Player, type PlayerSnapshot } from "@/lib/read-aloud-player";
import { DeckFace } from "@/components/review/DeckFace";

/**
 * The hands-free review (/cartes/entrainer/mains-libres/): each card's
 * question read aloud, a silence to answer in, its answer, the next card.
 * Nothing is graded, so no schedule moves. The voices are the reader's own
 * choices in "Écouter" (`gk-voices`, the natural voice's switch), the order
 * is lib/read-aloud-player.ts's, the sound lib/client/hands-free-audio.ts's.
 * Cards that can't be done by ear are left out (lib/hands-free.ts pickCards),
 * and the start screen says how many.
 */

/** Clips and silences: played, not spoken. */
const SOUND: VoiceOption = { id: "#sound", engine: "sound", name: "" };
/** How many passages ahead the natural voice works. */
const AHEAD = 8;

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const ICON = {
  repeat: svg(<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />),
  next: svg(<path d="m6 5 9 7-9 7V5ZM18.5 5v14" />),
  play: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  ),
  pause: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6.5" y="5" width="4" height="14" rx="1" />
      <rect x="13.5" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
};

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

interface Voices {
  system: SpeechSynthesisVoice[];
  prefs: VoicePrefs;
}

export function HandsFree({ items }: { items: ReviewItem[] }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(`handsFree.${k}`, v, locale);
  const [think, setThink] = useState(() => readThink(stored(THINK_KEY)));
  const [natural, setNatural] = useState(() => piperSupported() && naturalVoiceOn());
  const [voices, setVoices] = useState<Voices>(() => ({
    system: systemSynth()?.getVoices() ?? [],
    prefs: parseVoicePrefs(stored(VOICE_PREFS_KEY)),
  }));
  // Where the session starts in the list, and the cards heard so far in it.
  const [from, setFrom] = useState(0);
  const [done, setDone] = useState(false);
  const [snap, setSnap] = useState<PlayerSnapshot | null>(null);
  const player = useRef<Player | null>(null);
  const audio = useRef<HandsFreeAudio | null>(null);
  const awake = useRef<(() => void) | null>(null);
  // Languages whose natural voice failed: the installed one from then on.
  const broken = useRef(new Set<string>());

  // The installed voices come late on some browsers.
  useEffect(() => {
    const synth = systemSynth();
    const read = () => setVoices((v) => ({ ...v, system: synth?.getVoices() ?? [] }));
    synth?.addEventListener?.("voiceschanged", read);
    return () => synth?.removeEventListener?.("voiceschanged", read);
  }, []);

  const voiceFor = useCallback(
    (lang: string): VoiceOption | null => {
      if (lang.startsWith("#")) return SOUND;
      const device = systemSynth() ? t("readAloud.device", undefined, locale) : undefined;
      return chooseVoice(lang, voiceOptions(lang, voices.system, piperSupported(), device), voices.prefs, natural);
    },
    [voices, natural, locale],
  );
  const picked = useMemo(
    () => pickCards(items, cardSpeech, (lang) => voiceFor(lang) !== null, from),
    [items, voiceFor, from],
  );
  const steps = useMemo(() => buildSteps(picked.cards.map((c) => c.say), think), [picked, think]);

  const release = useCallback(() => {
    player.current = null;
    audio.current?.dispose();
    audio.current = null;
    awake.current?.();
    awake.current = null;
    setMedia(null);
  }, []);
  const stop = useCallback(() => {
    const p = player.current;
    release();
    p?.stop();
    setSnap(null);
  }, [release]);
  // Leaving the page stops the sound (pagehide: kept in the bfcache).
  useEffect(() => {
    const leave = () => {
      if (player.current) stop();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      const p = player.current;
      release();
      p?.stop();
    };
  }, [stop, release]);

  const start = () => {
    // In the tap: iOS lets a page sound later only through what it started.
    const sound = createHandsFreeAudio(() => player.current?.pause());
    audio.current = sound;
    broken.current = new Set();
    const system = (lang: string) =>
      voiceOptions(lang, voices.system, false, systemSynth() ? t("readAloud.device", undefined, locale) : undefined)[0] ?? null;
    const now = (lang: string) => (broken.current.has(lang) ? system(lang) : voiceFor(lang));
    const p: Player = createPlayer({
      passages: steps,
      voiceFor: now,
      fallbackFor: (lang, failed) => {
        if (failed.engine !== "piper") return null;
        broken.current.add(lang);
        return system(lang);
      },
      engines: sound.engines,
      onChange: (s) => {
        // Stopped or left: this session is no longer the page's.
        if (audio.current !== sound) return;
        if (s.state === "idle") {
          release();
          setSnap(null);
          setDone(true);
          return;
        }
        // The screen stays on while it speaks, not through a long pause.
        if (s.state === "paused") {
          awake.current?.();
          awake.current = null;
        } else awake.current ??= keepAwake();
        const next: Upcoming[] = [];
        for (const step of steps.slice(s.index, s.index + AHEAD)) {
          const voice = now(step.lang);
          if (voice?.engine === "piper") next.push({ lang: step.lang, text: step.text, voice });
        }
        sound.prepare(next);
        setSnap(s);
      },
    });
    player.current = p;
    setDone(false);
    p.play();
  };

  const step: Step | null = snap ? (steps[snap.index] ?? null) : null;
  const card = step ? picked.cards[step.card] : null;
  const answering = step?.part === "a" || step?.part === "gap";
  const paused = snap?.state === "paused";

  const act = useMemo(() => {
    const cardNow = () => steps[player.current?.snapshot().index ?? -1]?.card ?? 0;
    return {
      toggle: () => player.current?.toggle(),
      pause: () => player.current?.pause(),
      resume: () => player.current?.resume(),
      repeat: () => player.current?.play(stepOf(steps, cardNow())),
      reveal: () => player.current?.play(stepOf(steps, cardNow(), "a")),
      next: () => {
        const at = stepOf(steps, cardNow() + 1);
        // Past the last card: the session is over.
        player.current?.play(at < 0 ? steps.length : at);
      },
    };
  }, [steps]);

  // The lock screen, the headset's buttons.
  const title = card ? spoken(card.item) : null;
  const source = card ? (card.item.kind === "deck" ? card.item.deckName : card.item.item.title) : "";
  useEffect(() => {
    if (title === null) return;
    setMedia({ title, artist: source, ...act });
  }, [title, source, act]);
  useEffect(() => {
    if ("mediaSession" in navigator && snap) navigator.mediaSession.playbackState = paused ? "paused" : "playing";
  }, [snap, paused]);

  const running = snap !== null;
  useEffect(() => {
    if (!running) return;
    const root = document.documentElement;
    root.classList.add("rsm-open");
    return () => root.classList.remove("rsm-open");
  }, [running]);
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === " " && !(e.target as Element | null)?.closest?.("button, a")) act.toggle();
      else if (e.key === "ArrowRight") act.next();
      else if (e.key === "ArrowLeft") act.repeat();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, act]);

  if (done)
    return (
      <section className="hf hf-done">
        <h2>{tr("done")}</h2>
        <p>{tr("doneSub", { n: picked.cards.length })}</p>
        <div className="hf-actions">
          <button
            type="button"
            className="hf-go"
            onClick={() => {
              // The list read to its end starts over.
              setFrom(picked.next < items.length ? picked.next : 0);
              setDone(false);
            }}
          >
            {tr("more")}
          </button>
          <a href="/cartes/aujourdhui/">{tr("review")}</a>
        </div>
      </section>
    );

  if (!snap || !step || !card)
    return (
      <section className="hf">
        {picked.cards.length > 0 ? (
          <>
            <p className="hf-size">
              <b>{tr("cards", { n: picked.cards.length })}</b> <span>{tr("length", { n: sessionMinutes(steps) })}</span>
            </p>
            <fieldset className="hf-think">
              <legend>{tr("think")}</legend>
              {THINK_CHOICES.map((n) => (
                <label key={n}>
                  <input
                    type="radio"
                    name="hf-think"
                    checked={think === n}
                    onChange={() => {
                      setThink(n);
                      try {
                        localStorage.setItem(THINK_KEY, String(n));
                      } catch {
                        /* not kept */
                      }
                    }}
                  />
                  <span>{tr("seconds", { n })}</span>
                </label>
              ))}
            </fieldset>
          </>
        ) : (
          <div className="hf-none">
            <p>{tr("none")}</p>
            <p>{tr("noneSub")}</p>
          </div>
        )}
        {piperSupported() && (
          <label className="hf-natural">
            <input
              type="checkbox"
              role="switch"
              checked={natural}
              onChange={(e) => {
                setNaturalVoice(e.target.checked);
                setNatural(e.target.checked);
              }}
            />
            <span>
              <b>{tr("natural")}</b>
              <small>{tr("naturalSub")}</small>
            </span>
          </label>
        )}
        {picked.cards.length > 0 && (
          <button type="button" className="hf-go" onClick={start}>
            {ICON.play}
            {tr("start")}
          </button>
        )}
        {picked.cards.length > 0 && <p className="hf-note">{tr("screen")}</p>}
        {picked.skipped > 0 && <p className="hf-note">{tr("skipped", { n: picked.skipped })}</p>}
      </section>
    );

  const status = paused
    ? tr("paused")
    : snap.state === "loading" && snap.voice?.engine === "piper"
      ? snap.loading !== null
        ? tr("download", { n: snap.loading })
        : tr("loading")
      : tr(step.part === "q" ? "question" : step.part === "think" ? "yours" : "answer");
  const total = picked.cards.length;
  return (
    <section className="hf hf-run" aria-label={t("practice.mains-libres", undefined, locale)}>
      <p className="hf-count">{tr("progress", { n: step.card + 1, total })}</p>
      <div className="hf-bar" aria-hidden="true">
        <i style={{ width: `${(100 * step.card) / total}%` }} />
      </div>
      <div className={`hf-card${answering ? " is-answer" : ""}`}>
        <p className="hf-from">{source}</p>
        {card.item.kind === "deck" ? (
          <DeckFace slug={card.item.slug} css={card.item.css} html={answering ? card.item.back : card.item.front} />
        ) : (
          <>
            <div className="note-review-q" dangerouslySetInnerHTML={{ __html: card.item.item.q }} />
            {answering && <div className="note-review-a" dangerouslySetInnerHTML={{ __html: card.item.item.a }} />}
          </>
        )}
      </div>
      <p className="hf-status" data-part={step.part}>
        {status}
      </p>
      {/* The silence, as a line that runs out. */}
      <div className="hf-time" aria-hidden="true">
        {step.part === "think" && (
          <i
            key={snap.index}
            style={{ animationDuration: `${step.text}ms`, animationPlayState: paused ? "paused" : "running" }}
          />
        )}
      </div>
      <div className="hf-ctl">
        <button type="button" onClick={act.repeat} aria-label={tr("repeat")} title={tr("repeat")}>
          {ICON.repeat}
        </button>
        <button type="button" className="hf-main" onClick={act.toggle} aria-label={tr(paused ? "resume" : "pause")}>
          {paused ? ICON.play : ICON.pause}
        </button>
        <button type="button" onClick={act.next} aria-label={tr("next")} title={tr("next")}>
          {ICON.next}
        </button>
      </div>
      <p className="hf-sub">
        <button type="button" onClick={act.reveal} disabled={answering}>
          {tr("reveal")}
        </button>
        <button type="button" onClick={stop}>
          {tr("stop")}
        </button>
      </p>
    </section>
  );
}

/** The question as one line of plain text. */
function spoken(item: ReviewItem): string {
  const html = item.kind === "deck" ? item.front : item.item.q;
  return htmlText(html).replace(/\s+/g, " ").trim().slice(0, 120);
}

interface Media {
  title: string;
  artist: string;
  pause: () => void;
  resume: () => void;
  repeat: () => void;
  next: () => void;
}

function setMedia(m: Media | null): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  const on = (action: MediaSessionAction, f: (() => void) | null) => {
    try {
      ms.setActionHandler(action, f);
    } catch {
      /* an action this browser doesn't know */
    }
  };
  if (m && typeof MediaMetadata === "function")
    ms.metadata = new MediaMetadata({ title: m.title, artist: m.artist, album: "Garden of Knowledge" });
  else {
    ms.metadata = null;
    ms.playbackState = "none";
  }
  on("play", m?.resume ?? null);
  on("pause", m?.pause ?? null);
  on("nexttrack", m?.next ?? null);
  on("previoustrack", m?.repeat ?? null);
}
