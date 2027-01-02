// The sound of the hands-free review (components/review/HandsFree.tsx): the
// engines of lib/read-aloud-player.ts for a session meant to go on in a
// pocket. Everything but the installed voices goes through one <audio>: the
// natural voice's speech (synthesized ahead, as WAV), the decks' clips and
// the silences. That is what gives a phone the best chance to carry on with
// its screen locked: the page keeps sounding, one element blessed by the
// first tap, and the lock screen and the headset get their buttons (Media
// Session). The installed voices (SpeechSynthesis) belong to the browser,
// which may stop them when the screen goes dark: the screen is kept on.
import { piperSupported, synthesizePiper } from "./piper-voice";
import { speakSystem, systemSynth } from "./system-voice";
import { speakTag, type VoiceEngine, type VoiceOption } from "../read-aloud";
import type { SpeakCallbacks, SpeakFn, SpeechHandle } from "../read-aloud-player";
import { speechChunks } from "../speech-text";
import { encodeWav, joinPcm, silentWav } from "../wav";
import { SILENCE } from "../hands-free";

/** A passage the natural voice will soon have to say. */
export interface Upcoming {
  lang: string;
  text: string;
  voice: VoiceOption;
}

export interface HandsFreeAudio {
  engines: Partial<Record<VoiceEngine, SpeakFn>>;
  /** Synthesize these now, in order, and forget the others: the passage
   *  being said has to be among them. */
  prepare(next: Upcoming[]): void;
  dispose(): void;
}

const blobUrl = (wav: Uint8Array<ArrayBuffer>) => URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));

/**
 * Call it inside the tap that starts the session: iOS lets a page sound
 * later only through what a tap started. `onInterrupted`: something else than
 * us paused the sound (a call, the headphones unplugged).
 */
export function createHandsFreeAudio(onInterrupted: () => void): HandsFreeAudio {
  const el = new Audio();
  el.preload = "auto";
  const urls = new Map<string, Promise<string | null>>();
  const silences = new Map<string, string>();
  let disposed = false;

  // Safari: this page plays, whatever the ring switch says.
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  try {
    if (session) session.type = "playback";
  } catch {
    /* read-only here */
  }

  const silence = (ms: string) => {
    let url = silences.get(ms);
    if (!url) silences.set(ms, (url = blobUrl(silentWav(Number(ms) || 0))));
    return url;
  };

  function play(url: string, cb: SpeakCallbacks): SpeechHandle {
    let over = false;
    let held = false;
    const settle = (f: () => void) => {
      if (over) return;
      over = true;
      f();
    };
    const go = () =>
      void el.play().catch((e: unknown) => {
        // Cut short by a pause or by the next sound: not a failure.
        if (over || held || (e as Error)?.name === "AbortError") return;
        settle(cb.onError);
      });
    el.onplaying = () => {
      if (!over) cb.onStart();
    };
    el.onended = () => settle(cb.onEnd);
    el.onerror = () => settle(cb.onError);
    el.onpause = () => {
      if (!over && !held && el.paused && !el.ended) onInterrupted();
    };
    el.src = url;
    go();
    return {
      pause() {
        held = true;
        el.pause();
      },
      resume() {
        held = false;
        go();
      },
      stop() {
        over = true;
        el.pause();
      },
    };
  }

  const keyOf = (u: Upcoming) => `${u.voice.id}\n${u.lang}\n${u.text}`;
  // A voice downloads for whichever passage asked first; the one waiting to
  // be heard shows it.
  let onDownload: ((pct: number) => void) | null = null;
  function natural(u: Upcoming): Promise<string | null> {
    const key = keyOf(u);
    let url = urls.get(key);
    if (!url) {
      url = synthesizePiper({
        lang: speakTag(u.lang) || u.lang,
        voice: u.voice.key,
        chunks: speechChunks(u.text, 320),
        onProgress: (pct) => onDownload?.(pct),
      }).then(
        (r) => (r && !disposed ? blobUrl(encodeWav(joinPcm(r.parts, r.rate), r.rate)) : null),
        () => null,
      );
      urls.set(key, url);
      // A failure is tried again the next time.
      void url.then((v) => v === null && urls.delete(key));
    }
    return url;
  }
  const forget = (key: string) => {
    const url = urls.get(key);
    urls.delete(key);
    void url?.then((v) => v && URL.revokeObjectURL(v));
  };

  // Bless the element in the tap.
  el.src = silence("50");
  void el.play().catch(() => {});

  const engines: HandsFreeAudio["engines"] = {
    sound: (text, lang, _voice, cb) => play(lang === SILENCE ? silence(text) : text, cb),
  };
  if (systemSynth()) engines.system = (text, lang, voice, cb) => speakSystem(text, lang, voice, cb);
  if (piperSupported())
    engines.piper = async (text, lang, voice, cb) => {
      onDownload = (pct) => cb.onProgress?.(pct);
      const url = await natural({ text, lang, voice });
      return url && !disposed ? play(url, cb) : null;
    };

  return {
    engines,
    prepare(next) {
      const keep = new Set(next.map(keyOf));
      for (const key of urls.keys()) if (!keep.has(key)) forget(key);
      for (const u of next) void natural(u);
    },
    dispose() {
      disposed = true;
      el.onplaying = el.onended = el.onerror = el.onpause = null;
      el.pause();
      el.removeAttribute("src");
      el.load();
      for (const key of [...urls.keys()]) forget(key);
      for (const url of silences.values()) URL.revokeObjectURL(url);
    },
  };
}
