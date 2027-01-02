// Sound as a file the page can hand to an <audio> element: what the natural
// voice synthesizes, and silences. The hands-free review
// (lib/client/hands-free-audio.ts) plays everything through one <audio>,
// silences included: with the screen locked a phone lets a page go on while
// its <audio> plays, where a timer or Web Audio is likely to be stopped.

/** 16-bit mono WAV of `pcm` (samples in [-1, 1]). */
export function encodeWav(pcm: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + pcm.length * 2);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i);
  };
  tag(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return out;
}

/** `ms` of silence. */
export function silentWav(ms: number): Uint8Array<ArrayBuffer> {
  const rate = 8000;
  return encodeWav(new Float32Array(Math.max(1, Math.round((ms / 1000) * rate))), rate);
}

/** The pieces one after the other, `gap` seconds apart. */
export function joinPcm(parts: Float32Array[], rate: number, gap = 0.15): Float32Array {
  const pad = Math.round(gap * rate);
  const length = parts.reduce((n, p) => n + p.length, 0) + pad * Math.max(0, parts.length - 1);
  const out = new Float32Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length + pad;
  }
  return out;
}
