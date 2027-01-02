// Hearing the reader on the device (TinyASR, lib/tiny-asr.ts), for /parler/:
// the microphone is recorded, then read by the worker
// public/js/device-ears-worker.js. Nothing leaves the browser, and it works
// where the browser has no recognition of its own (Firefox). Opt-in: about
// 35 MB per language, kept in Cache Storage. Feature-detects, never throws.

import { EARS_RATE, earsModel, padded } from "@/lib/tiny-asr";

const KEY = "gk-device-ears";
const CACHE_NAME = "device-ears";
/** A line longer than this is sent as it is (a tap that was forgotten). */
const MAX_MS = 30_000;

export function earsSupported(): boolean {
  return (
    typeof WebAssembly === "object" &&
    typeof Worker === "function" &&
    typeof DecompressionStream === "function" &&
    typeof MediaRecorder === "function" &&
    typeof OfflineAudioContext === "function" &&
    typeof caches === "object" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/** Whether the reader turned it on (in /parler/'s setup). */
export function earsOn(): boolean {
  try {
    return localStorage.getItem(KEY) === "1" && earsSupported();
  } catch {
    return false;
  }
}

/** Turn it on, or off: off also deletes the downloaded models. */
export function setEars(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* localStorage unavailable */
  }
  if (!on) {
    releaseEars();
    void globalThis.caches?.delete(CACHE_NAME).catch(() => false);
  }
}

type Out =
  | { type: "progress"; id: number; loaded: number; total: number }
  | { type: "ready"; id: number }
  | { type: "text"; id: number; text: string }
  | { type: "error"; id: number; message: string };

let worker: Worker | null = null;
let nextId = 1;
/** What to call for each message still unanswered, if the worker dies. */
const waiting = new Map<number, () => void>();

/** Stop the worker and give its memory back (the files stay). */
export function releaseEars(): void {
  worker?.terminate();
  worker = null;
  for (const fail of [...waiting.values()]) fail();
}

/** Ask the worker; null when it fails. */
function ask(
  msg: { type: "load" | "hear"; file: string; code?: string; pcm?: Float32Array<ArrayBuffer> },
  onProgress?: (pct: number) => void,
): Promise<string | null> {
  const id = nextId++;
  return new Promise((resolve) => {
    let w: Worker;
    try {
      if (!worker) {
        worker = new Worker("/js/device-ears.worker.js", { type: "module" });
        // A worker that crashed is useless from here on.
        worker.addEventListener("error", releaseEars);
      }
      w = worker;
    } catch {
      return resolve(null);
    }
    const done = (v: string | null) => {
      waiting.delete(id);
      w.removeEventListener("message", onMsg);
      resolve(v);
    };
    const onMsg = (e: MessageEvent<Out>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === "progress") {
        if (m.total > 0) onProgress?.(Math.floor((m.loaded / m.total) * 100));
      } else if (m.type === "text") done(m.text);
      else if (m.type === "ready") done("");
      else {
        console.warn("device-ears:", m.message);
        done(null);
      }
    };
    waiting.set(id, () => done(null));
    w.addEventListener("message", onMsg);
    w.postMessage({ ...msg, id }, msg.pcm ? [msg.pcm.buffer] : []);
  });
}

/** Download (the first time) and load the model of `tag`. */
export async function loadEars(tag: string, onProgress?: (pct: number) => void): Promise<boolean> {
  const model = earsModel(tag);
  if (!model) return false;
  // Ask to keep the site's storage, or Safari may evict the model.
  void navigator.storage?.persist?.().catch(() => false);
  return (await ask({ type: "load", file: model.file }, onProgress)) !== null;
}

/** The recording as 16 kHz mono samples. */
async function samples(blob: Blob): Promise<Float32Array<ArrayBuffer>> {
  // decodeAudioData resamples to its context's rate.
  const ctx = new OfflineAudioContext(1, 1, EARS_RATE);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return out;
}

/** Record until stop(), then read it. Same contract as `listen` in
 *  partner-voice.ts; `onEnd` also gets "model" when the line was recorded but
 *  couldn't be read. */
export function listenOnDevice(
  tag: string,
  onEnd?: (error: string | null) => void,
): { stop(): Promise<string[]>; cancel(): void; started: Promise<void> } | null {
  const model = earsModel(tag);
  if (!model || !earsSupported()) return null;
  let stream: MediaStream | null = null;
  let rec: MediaRecorder | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const parts: Blob[] = [];
  const close = () => {
    over = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
  };
  const started = (async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      stream = s;
      // Cancelled while the browser was asking for the microphone.
      if (over) return close();
      rec = new MediaRecorder(s);
      rec.ondataavailable = (e) => void parts.push(e.data);
      rec.start();
      timer = setTimeout(() => onEnd?.(null), MAX_MS);
    } catch (e) {
      if (over) return;
      close();
      // The names SpeechRecognition uses for the same refusals.
      const name = e instanceof DOMException ? e.name : "";
      onEnd?.(name === "NotAllowedError" ? "not-allowed" : "audio-capture");
    }
  })();
  return {
    started,
    async stop() {
      await started;
      const r = rec;
      if (!r || over) return [];
      if (r.state !== "inactive")
        await new Promise<void>((res) => {
          r.onstop = () => res();
          r.stop();
        });
      close();
      let pcm: Float32Array<ArrayBuffer>;
      try {
        pcm = padded(await samples(new Blob(parts, { type: r.mimeType })));
      } catch {
        return []; // released at once: nothing to decode
      }
      const text = await ask({ type: "hear", file: model.file, code: model.code, pcm });
      if (text === null) onEnd?.("model");
      return text ? [text] : [];
    },
    cancel() {
      close();
      try {
        rec?.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}
