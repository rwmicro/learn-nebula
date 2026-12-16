"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CARD_AUDIO_RATE_KEY, clipLabel, nextRate, readRate, uniqueClips } from "@/lib/card-audio";

/**
 * The audio of the Anki card on screen, for the player under it
 * (components/review/CardAudio.tsx). The clips are the `.pron-btn`s that
 * scripts/build-anki.mjs makes of `[sound:…]`, read from the face once it is
 * rendered; each is named by the short text the deck sets beside it ("♂ word")
 * or numbered. "Écouter" plays them all in order, a chip plays one, at the
 * reader's speed. The clip playing is marked on the card (`.pron.is-cued`).
 *
 * Its own <audio>, not the card's buttons (public/js/pronounce.js): those
 * play one clip and keep their speed to themselves. The two never overlap:
 * a reader's click on a card button stops this player, and this player
 * pauses a card button that is playing.
 */

export interface CardClip {
  src: string;
  label: string;
}

export interface CardAudio {
  clips: CardClip[];
  /** Index of the clip loaded (playing or paused), else -1. */
  current: number;
  playing: boolean;
  /** 0–1 through the current clip. */
  progress: number;
  rate: number;
  /** Play every clip from the first; pause / resume while one is loaded. */
  toggle: () => void;
  /** Play one clip (pause / resume when it is the current one). */
  playClip: (i: number) => void;
  cycleRate: () => void;
}

interface Found extends CardClip {
  pron: Element;
}

function scan(face: HTMLElement | null): Found[] {
  if (!face) return [];
  const found: Found[] = [];
  for (const btn of face.querySelectorAll<HTMLButtonElement>(".pron-btn[data-pron-src]")) {
    const pron = btn.closest(".pron") ?? btn;
    const { label, host } = labelOf(pron, face);
    // The clip and its name, which the chips stand for: a phone card hides
    // them (assets/css/phone/review.css).
    host?.classList.add("cau-src");
    found.push({ src: btn.dataset.pronSrc ?? "", label, pron });
  }
  return uniqueClips(found.filter((c) => c.src));
}

// The first text met going up from the clip, without any clip in it: the
// `<div class="audio-label">♂ word</div>` beside it (host: the element that
// holds both), else nothing (a long text is the card, not a name).
function labelOf(pron: Element, face: HTMLElement): { label: string; host: Element | null } {
  for (let p = pron.parentElement; p && p !== face && face.contains(p); p = p.parentElement) {
    const copy = p.cloneNode(true) as Element;
    copy.querySelectorAll(".pron").forEach((n) => n.remove());
    const text = copy.textContent ?? "";
    if (!text.trim()) continue;
    const label = clipLabel(text);
    return { label, host: label ? p : null };
  }
  return { label: "", host: null };
}

// Out of the hook: the React compiler won't have a ref's element written to.
function setSpeed(el: HTMLAudioElement, rate: number) {
  el.defaultPlaybackRate = rate;
  el.playbackRate = rate;
}
function cue(el: HTMLAudioElement, src: string, rate: number) {
  el.src = src; // resets the speed to defaultPlaybackRate…
  setSpeed(el, rate); // …so set both after it
}

export function useCardAudio(
  faceRef: React.RefObject<HTMLElement | null>,
  /** Changes with the face shown (card and side): the clips are read again. */
  faceKey: string,
  opts: { autoplay?: boolean; keys?: boolean } = {},
): CardAudio {
  const [clips, setClips] = useState<CardClip[]>([]);
  const [current, setCurrent] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [rate, setRate] = useState(1);
  const found = useRef<Found[]>([]);
  const audio = useRef<HTMLAudioElement | null>(null);
  const queue = useRef<number[]>([]);
  const rateRef = useRef(1);
  const currentRef = useRef(-1);
  // `load` for the audio's own listeners, set once it exists (below).
  const loadRef = useRef<(i: number) => void>(() => {});

  useEffect(() => {
    try {
      const r = readRate(localStorage.getItem(CARD_AUDIO_RATE_KEY));
      rateRef.current = r;
      setRate(r);
    } catch {
      /* localStorage unavailable: 1× */
    }
  }, []);

  const mark = useCallback((i: number) => {
    currentRef.current = i;
    setCurrent(i);
    found.current.forEach((c, j) => c.pron.classList.toggle("is-cued", j === i));
  }, []);

  const stop = useCallback(() => {
    queue.current = [];
    const a = audio.current;
    if (a) {
      a.pause();
      a.removeAttribute("src");
      a.load();
    }
    mark(-1);
    setPlaying(false);
    setProgress(0);
  }, [mark]);

  const load = useCallback(
    (i: number) => {
      const clip = found.current[i];
      if (!clip) return stop();
      // A card button playing (pronounce.js) is paused, not talked over.
      document
        .querySelectorAll<HTMLButtonElement>('.pron-btn[data-state="playing"], .pron-btn[data-state="loading"]')
        .forEach((b) => b.click());
      let a = audio.current;
      if (!a) {
        a = new Audio();
        a.preload = "auto";
        const el = a;
        el.addEventListener("timeupdate", () => setProgress(el.duration ? el.currentTime / el.duration : 0));
        el.addEventListener("play", () => setPlaying(true));
        el.addEventListener("pause", () => setPlaying(false));
        const next = () => {
          if (currentRef.current < 0) return; // stopped, not finished
          const n = queue.current.shift();
          if (n == null) {
            mark(-1);
            setPlaying(false);
            setProgress(0);
          } else loadRef.current(n);
        };
        el.addEventListener("ended", next);
        el.addEventListener("error", next);
        audio.current = el;
      }
      cue(a, clip.src, rateRef.current);
      mark(i);
      setProgress(0);
      a.play().catch(() => {
        // Refused (autoplay without a gesture) or failed: back to idle.
        queue.current = [];
        mark(-1);
        setPlaying(false);
      });
    },
    [mark, stop],
  );
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const toggle = useCallback(() => {
    const a = audio.current;
    if (a && currentRef.current >= 0) {
      if (a.paused) void a.play().catch(() => setPlaying(false));
      else a.pause();
      return;
    }
    if (!found.current.length) return;
    queue.current = found.current.map((_, i) => i).slice(1);
    load(0);
  }, [load]);

  const playClip = useCallback(
    (i: number) => {
      if (i === currentRef.current) return toggle();
      queue.current = [];
      load(i);
    },
    [load, toggle],
  );

  const cycleRate = useCallback(() => {
    const r = nextRate(rateRef.current);
    rateRef.current = r;
    setRate(r);
    if (audio.current) setSpeed(audio.current, r);
    try {
      if (r === 1) localStorage.removeItem(CARD_AUDIO_RATE_KEY);
      else localStorage.setItem(CARD_AUDIO_RATE_KEY, String(r));
    } catch {
      /* not kept */
    }
  }, []);

  // A new face: whatever played stops, its clips are read, the first one
  // plays when the deck asks for it (srs-settings: autoplay).
  const autoplay = !!opts.autoplay;
  useEffect(() => {
    stop();
    found.current = scan(faceRef.current);
    setClips(found.current.map(({ src, label }) => ({ src, label })));
    if (autoplay && found.current.length) {
      const id = requestAnimationFrame(() => {
        queue.current = [];
        loadRef.current(0);
      });
      return () => cancelAnimationFrame(id);
    }
  }, [faceKey, faceRef, autoplay, stop]);

  // The reader's own click on a card button takes over; leaving stops.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!e.isTrusted || currentRef.current < 0) return;
      if ((e.target as Element | null)?.closest?.(".pron-btn")) stop();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [stop]);

  // R: listen (again), or pause.
  const keys = !!opts.keys;
  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== "r" && e.key !== "R")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (!found.current.length) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, toggle]);

  return { clips, current, playing, progress, rate, toggle, playClip, cycleRate };
}
