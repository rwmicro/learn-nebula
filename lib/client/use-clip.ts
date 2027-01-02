"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Bars of the wave. */
export const BARS = 30;
const SLOW = 0.6;

/** The clip's own shape: the loudest sample of each of BARS slices, 0–1. */
async function peaksOf(src: string): Promise<number[] | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const ac = new OfflineAudioContext(1, 1, 22050);
    const data = (await ac.decodeAudioData(await res.arrayBuffer())).getChannelData(0);
    const size = Math.floor(data.length / BARS);
    const raw = Array.from({ length: BARS }, (_, k) => {
      let max = 0;
      for (let i = k * size; i < (k + 1) * size; i += 8) max = Math.max(max, Math.abs(data[i]));
      return max;
    });
    const top = Math.max(...raw) || 1;
    return raw.map((x) => x / top);
  } catch {
    return null;
  }
}

/**
 * The clips of /dictee/, one at a time through a single <audio> (iOS only
 * lets the element a tap has started play again on its own).
 */
export function useClip() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [duration, setDuration] = useState(1.6);
  const [wave, setWave] = useState<{ src: string; peaks: number[] } | null>(null);

  const stop = useCallback(() => {
    audio.current?.pause();
    setPlaying(false);
  }, []);

  const play = useCallback((src: string, slow = false) => {
    let a = audio.current;
    if (!a) {
      a = audio.current = new Audio();
      a.addEventListener("playing", () => {
        setFailed(false);
        setPlaying(true);
        if (Number.isFinite(a!.duration)) setDuration(a!.duration / a!.playbackRate);
      });
      for (const e of ["ended", "pause"]) a.addEventListener(e, () => setPlaying(false));
      a.addEventListener("error", () => {
        setPlaying(false);
        setFailed(true);
      });
    }
    if (a.getAttribute("src") !== src) {
      a.src = src;
      void peaksOf(src).then((peaks) => {
        if (peaks && audio.current?.getAttribute("src") === src) setWave({ src, peaks });
      });
    }
    a.currentTime = 0;
    a.defaultPlaybackRate = a.playbackRate = slow ? SLOW : 1;
    a.play().catch(() => setPlaying(false));
  }, []);

  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );

  return { play, stop, playing, failed, duration, wave };
}
