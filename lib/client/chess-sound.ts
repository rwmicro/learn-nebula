import { PREFS_KEY, parsePrefs, type ChessPrefs } from "../chess-play";

// The sounds of a game on /echecs/, made on the spot with Web Audio: wood on
// wood for a move, twice for a capture, two notes for a check, three for the
// end. Nothing to download, and nothing before the reader touched the page
// (the browser keeps the context asleep until then).

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

/** A piece put down: a short knock of filtered noise over a low note. */
function knock(c: AudioContext, at: number, pitch: number, level: number) {
  const len = Math.floor(c.sampleRate * 0.05);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 4;
  const noise = c.createBufferSource();
  noise.buffer = buf;
  const band = c.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = pitch * 6;
  band.Q.value = 1.2;
  const g = c.createGain();
  g.gain.value = level;
  noise.connect(band).connect(g).connect(c.destination);
  noise.start(at);
  note(c, at, pitch, level * 0.5, 0.07);
}
function note(c: AudioContext, at: number, freq: number, level: number, len: number) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "triangle";
  o.frequency.value = freq;
  g.gain.setValueAtTime(level, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + len);
}

export type ChessSound = "move" | "take" | "check" | "end";

/** What a move sounds like, from how it is written ("Nxe5+"). */
export const soundOf = (san: string): ChessSound =>
  /[#]$/.test(san) ? "end" : san.endsWith("+") ? "check" : san.includes("x") ? "take" : "move";

export function playChess(what: ChessSound): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + 0.01;
  knock(c, t, what === "take" ? 190 : 230, 0.5);
  if (what === "take") knock(c, t + 0.07, 260, 0.35);
  if (what === "check") {
    note(c, t + 0.05, 660, 0.12, 0.18);
    note(c, t + 0.15, 880, 0.12, 0.25);
  }
  if (what === "end") [392, 523, 659].forEach((f, i) => note(c, t + 0.08 + i * 0.13, f, 0.14, 0.5));
}

/** Android's short buzz; iPhones have no such thing in the browser. */
export const canVibrate = (): boolean =>
  typeof navigator !== "undefined" && typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;

/** A move that has just been played, as the reader wants to hear it. */
export function tellMove(san: string, mine: boolean, prefs: Pick<ChessPrefs, "sound" | "vibrate">): void {
  const s = soundOf(san);
  if (prefs.sound) playChess(s);
  if (prefs.vibrate && !mine && canVibrate()) navigator.vibrate(s === "move" ? 12 : [12, 60, 24]);
}

/** The reader's chess settings, as they are now. */
export function readPrefs(): ChessPrefs {
  try {
    return parsePrefs(localStorage.getItem(PREFS_KEY));
  } catch {
    return parsePrefs(null);
  }
}
