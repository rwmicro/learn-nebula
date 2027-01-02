// One passage said by an installed voice (SpeechSynthesis), for "Écouter"
// (public/js/read-aloud.js) and the hands-free review
// (lib/client/hands-free-audio.ts): an engine of lib/read-aloud-player.ts.
import { speakTag } from "../read-aloud";
import type { SpeakCallbacks, SpeechHandle } from "../read-aloud-player";
import type { VoiceOption } from "../read-aloud";
import { speechChunks } from "../speech-text";

export function systemSynth(): SpeechSynthesis | null {
  return typeof window !== "undefined" &&
    window.speechSynthesis &&
    typeof window.SpeechSynthesisUtterance === "function"
    ? window.speechSynthesis
    : null;
}

// Chrome on a computer silently stops SpeechSynthesis after ~15 seconds; a
// periodic pause/resume keeps it alive there. Only there: Safari (iOS too)
// and Android Chrome can stall for good on that pause/resume.
function needsKeepAlive(): boolean {
  const ua = navigator.userAgent;
  return /Chrome\//.test(ua) && !/Android|Mobile|Edg\//.test(ua);
}

// Chrome silently truncates a single utterance past ~32k characters, and long
// ones fail silently on some engines (Android, iOS): the text goes in chunks,
// which SpeechSynthesis queues seamlessly.
//
// Why it could never start, handled here:
// - a cancel() just before speak() makes Safari drop the new utterance:
//   cancel only what is actually queued;
// - Chrome keeps speechSynthesis paused across pages (a reading paused,
//   then the note left) and queues every new utterance behind that pause:
//   resume() right after speak();
// - and if nothing has started after a moment, one retry, then an error:
//   the player tries another voice or moves on, instead of claiming to
//   read.
export function speakSystem(
  text: string,
  lang: string,
  voice: VoiceOption,
  cb: SpeakCallbacks,
  retried = false,
): SpeechHandle | null {
  const synth = systemSynth();
  if (!synth) return null;
  const name = voice.id.slice("system:".length);
  const tag = speakTag(lang) || lang;
  const v = synth.getVoices().find((x) => x.name === name) || null;
  const chunks = speechChunks(text, 900);
  if (synth.speaking || synth.pending) synth.cancel();
  let started = false;
  let over = false;
  let paused = false;
  let keepAliveId: ReturnType<typeof setInterval> | null = null;
  const stopKeepAlive = () => {
    if (keepAliveId) clearInterval(keepAliveId);
    keepAliveId = null;
  };
  const startKeepAlive = () => {
    stopKeepAlive();
    if (!needsKeepAlive()) return;
    keepAliveId = setInterval(() => {
      if (over || paused) return stopKeepAlive();
      synth.pause();
      synth.resume();
    }, 13000);
  };
  const handle: SpeechHandle = {
    pause() {
      paused = true;
      synth.pause();
      stopKeepAlive();
    },
    resume() {
      paused = false;
      synth.resume();
      startKeepAlive();
    },
    stop() {
      over = true;
      clearTimeout(watch);
      synth.cancel();
      // A paused engine stays paused after cancel() (Chrome): the next
      // reading would wait behind it.
      synth.resume();
      stopKeepAlive();
    },
  };
  const end = (ok: boolean) => {
    if (over) return;
    over = true;
    clearTimeout(watch);
    stopKeepAlive();
    if (ok) cb.onEnd();
    else cb.onError();
  };
  chunks.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    if (v) u.voice = v;
    u.lang = (v && v.lang) || tag;
    u.rate = 1;
    u.pitch = 1;
    u.onstart = () => {
      if (over || started) return;
      started = true;
      startKeepAlive();
      cb.onStart();
    };
    if (i === chunks.length - 1) u.onend = () => end(true);
    u.onerror = (e) => {
      // "interrupted"/"canceled": our own stop or a new reading.
      if (e && (e.error === "interrupted" || e.error === "canceled")) return;
      end(false);
    };
    synth.speak(u);
  });
  synth.resume();
  const watch = setTimeout(() => {
    if (over || started) return;
    if (synth.speaking && !synth.paused) {
      // Speaking without having said so (no start event on some engines).
      started = true;
      startKeepAlive();
      return cb.onStart();
    }
    if (synth.paused && paused) return;
    synth.cancel();
    synth.resume();
    if (retried) return end(false);
    over = true;
    const again = speakSystem(text, lang, voice, cb, true);
    if (again) Object.assign(handle, again);
    else cb.onError();
  }, 2500);
  return handle;
}
