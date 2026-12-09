// Which model writes the garden's AI answers, and one call to run it. Shared
// by the chat (components/chat/GardenChat.tsx) and the vanilla note bundle
// (public/js/translate.js).
//
// The writing is done by engines (lib/ai-engines.ts: the contract, the pick
// and the fallback chain; lib/client/ai/: the engines), tried in the
// reader's order. Today both run on the reader's device: Chrome's Gemini
// Nano when it covers the language (lib/client/ai/nano.ts), else the
// downloadable Qwen3.5-2B (lib/client/ai/local.ts). The server only
// retrieves passages (/api/ask/context).
// Its own generation (/api/ask, /api/ask/explain, /api/translate through
// Claude or an OpenAI-compatible backend) is still there but not offered:
// SERVER_LLM_OFFERED turns it back on as the last fallback.

import { echoesPrompt } from "./browser-ai";
import {
  generateWith,
  openSeriesWith,
  orderEngines,
  pickEngine,
  type ChatTurn,
  type Engine,
  type EngineSeries,
} from "../ai-engines";
import { nanoEngine } from "./ai/nano";
import { localEngine } from "./ai/local";
import { providerEngine } from "./ai/provider";

import { SERVER_LLM_OFFERED } from "./garden-ai-flags";

export { SERVER_LLM_OFFERED, deviceWord } from "./garden-ai-flags";

/** Every engine this build knows, in the default order: the reader's own
 *  provider when they set one (they chose it), then Chrome's model (nothing
 *  to download), then the downloaded one. */
const ENGINES = { provider: providerEngine, nano: nanoEngine, local: localEngine } as const;
export type EngineId = keyof typeof ENGINES;
const DEFAULT_ORDER: readonly EngineId[] = ["provider", "nano", "local"];

/** Whether a route names an engine that can answer now. */
export function isEngine(r: AiRoute | null | undefined): r is EngineId {
  return r === "provider" || r === "nano" || r === "local";
}

/** The reader's order of engines, saved as a JSON array of ids. */
const ORDER_KEY = "gk-ai-order";

/** The engines in the reader's order (lib/ai-engines.ts). */
export function engines(): Engine<EngineId>[] {
  let saved: string[] | null = null;
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) || "null");
    if (Array.isArray(raw)) saved = raw.map(String);
  } catch {
    /* no storage, or not JSON: the default order */
  }
  return orderEngines(DEFAULT_ORDER, saved).map((id) => ENGINES[id] as Engine<EngineId>);
}

/** Save the reader's order (unknown ids are dropped when read). */
export function setEngineOrder(order: readonly EngineId[]): void {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    /* private mode: the default order */
  }
}

/** - "provider": the reader's own provider (lib/client/ai/provider.ts);
 *  - "nano": Chrome's built-in model covers the language;
 *  - "local": the downloaded model is agreed to (it may still be loading);
 *  - "download": the device could run it once downloaded;
 *  - "server": nothing on the device, the server's LLM is offered;
 *  - "none": nothing can answer here. */
export type AiRoute = "provider" | "nano" | "local" | "download" | "server" | "none";

export async function aiRoute(lang: string, alsoLang = ""): Promise<AiRoute> {
  // `alsoLang`: the question's own language, which an engine may write
  // instead of `lang` (fallbackLang = `lang`, the reader's locale).
  const pick = await pickEngine(engines(), lang, alsoLang);
  if (pick.kind === "ready") return pick.id;
  // Only the downloaded model asks for a setup today (its download).
  if (pick.kind === "setup") return "download";
  return SERVER_LLM_OFFERED ? "server" : "none";
}

/** Run one prompt on the engine `route` names, streaming the text so far;
 *  when it gives nothing, the next engine of the reader's order that can
 *  take over without asking (Nano failed or echoed its prompt: the
 *  downloaded model, when agreed to). Null when none answered; an abort
 *  rejects. */
export async function generateOnDevice(opts: {
  route: EngineId;
  system: string;
  prompt: string;
  history?: ChatTurn[];
  lang: string;
  /** For Nano, when it can't write `lang`: the reader's locale. */
  fallbackLang?: string;
  maxTokens?: number;
  signal?: AbortSignal;
  onText?: (text: string) => void;
  /** Chrome downloading Gemini Nano on its first use (0…1). */
  onDownload?: (fraction: number) => void;
  /** Which engine answered (the one asked for, or a fallback). */
  onEngine?: (id: EngineId) => void;
}): Promise<string | null> {
  const { route, onEngine, ...rest } = opts;
  // An answer saved before echoes were caught is the old prompt, not a turn.
  const history = (opts.history ?? []).filter(
    (t) => t.role === "user" || !echoesPrompt(t.content),
  );
  return generateWith(engines(), route, {
    ...rest,
    history,
    onEngine: onEngine && ((id) => onEngine(id as EngineId)),
  });
}

/** The engine held ready for a series of unrelated prompts under one system
 *  prompt: a note translated block by block. */
export type DeviceSeries = EngineSeries;

/**
 * Open it on the engine `route` names (Nano's session is created once, the
 * downloaded model is loaded first, with `onLoad` following its download or
 * its loading, 0…1). What it can't do (a block too long for Nano's
 * session), the next engine that can take over does. Null when no engine
 * can start; deviceError() then says why when the device told.
 */
export async function openDeviceSeries(opts: {
  route: EngineId;
  system: string;
  lang: string;
  fallbackLang?: string;
  signal?: AbortSignal;
  onLoad?: (fraction: number) => void;
}): Promise<DeviceSeries | null> {
  const { route, ...rest } = opts;
  return openSeriesWith(engines(), route, rest);
}

/** Why the downloaded model last failed, in the device's words ("" if it
 *  didn't say). */
export function deviceError(): string {
  return localEngine.lastError?.() ?? "";
}

/** Why the reader's provider last failed: "unreachable", "empty", or
 *  « HTTP 401 · … » in the provider's words ("" if it didn't). */
export function providerError(): string {
  return providerEngine.lastError?.() ?? "";
}
