// TinyASR (Telegram, Apache 2.0): the speech recognition /parler/ can run on
// the device, whatever the browser. What both sides share, the page
// (lib/client/device-ears.ts) and the worker (public/js/device-ears-worker.js):
// which model hears which language, and where the files are. Pure, tested.

import type { PartnerLang } from "./partner-scenes";

/** One file serves several languages; `code` is the one to recognise in. */
export interface EarsModel {
  file: string;
  code: string;
}

export const EARS_MODELS: Record<PartnerLang, EarsModel> = {
  es: { file: "en-es-it-pt", code: "es" },
  en: { file: "en-ru-uk", code: "en" },
  de: { file: "fr-de", code: "de" },
  fr: { file: "fr-de", code: "fr" },
  zh: { file: "zh", code: "zh-Hans" },
  // The partner speaks Lebanese.
  ar: { file: "ar", code: "ar-Levantine" },
  hi: { file: "hi-mr-ur", code: "hi" },
  id: { file: "id-ms", code: "id" },
  tr: { file: "tr-az", code: "tr" },
};

/** What a language costs to download the first time, about (29 to 38 MB with
 *  the 2 MB voice detector). */
export const EARS_MB = 35;

export function earsModel(tag: string): EarsModel | null {
  const base = tag.toLowerCase().split("-")[0];
  return Object.hasOwn(EARS_MODELS, base) ? EARS_MODELS[base as PartnerLang] : null;
}

// Pinned: a model only loads in a library at least as recent as itself, so
// the two move together (public/ears/, built from the same repository).
const REVISION = "688bb321efd4609a4ff1378647faba0a6ce4e48e";
const BASE = `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${REVISION}/models/`;
export const earsModelUrl = (file: string) => `${BASE}${file}.tzf.gz`;
export const EARS_VAD_URL = `${BASE}silero_vad.onnx.gz`;

/** The library's own WebAssembly builds (one thread: more need a
 *  cross-origin-isolated page). "relaxed" is faster, where it validates. */
export const EARS_WASM = {
  relaxed: "/ears/tinyasr-relaxed-82df8aa.wasm",
  plain: "/ears/tinyasr-82df8aa.wasm",
};

export const EARS_RATE = 16_000;

export interface EarsWord {
  text: string;
  /** No space before it (Chinese characters). */
  join?: boolean;
}

export function joinWords(words: readonly EarsWord[]): string {
  return words
    .map((w, i) => (i > 0 && !w.join ? " " : "") + w.text)
    .join("")
    .trim();
}

/** The recording with half a second of near silence on both sides. A short
 *  line cut right at the press or the release loses words, or gains one that
 *  was never said: on 80 Hindi phrases, 15% of the words were wrong without
 *  it, 7% with. */
export function padded(pcm: Float32Array, rate = EARS_RATE): Float32Array<ArrayBuffer> {
  const pad = Math.round(rate / 2);
  const out = new Float32Array(pcm.length + 2 * pad);
  for (let i = 0; i < out.length; i++) out[i] = (Math.random() - 0.5) * 2e-4;
  out.set(pcm, pad);
  return out;
}

/** How loud a slice of sound is, 0 (a quiet room) to 1 (a voice close to the
 *  microphone), on the ear's scale: -50 to -15 dB. */
export function loudness(pcm: Float32Array): number {
  let sum = 0;
  for (const v of pcm) sum += v * v;
  const db = 10 * Math.log10(sum / Math.max(1, pcm.length) + 1e-10);
  return Math.min(1, Math.max(0, (db + 50) / 35));
}
