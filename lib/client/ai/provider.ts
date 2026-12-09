// The reader's own provider (lib/ai-providers.ts) as an engine of
// lib/ai-engines.ts: their Ollama or LM Studio, or a cloud API with their key.
//
// The config lives in this browser only: localStorage, or sessionStorage when
// the reader unticks « Se souvenir de la clé » (gone with the tab). It is not
// a PROGRESS_KEYS entry, so the account sync never carries it, and nothing
// here ever sends it to the garden's server.

import type { Engine } from "../../ai-engines";
import {
  configReady,
  preset,
  streamText,
  type ProviderConfig,
} from "../../ai-providers";

const KEY = "gk-ai-provider";

let lastError = "";

function read(store: Storage | undefined): ProviderConfig | null {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<ProviderConfig>;
    if (typeof c.preset !== "string" || typeof c.baseUrl !== "string" || typeof c.model !== "string") return null;
    return { preset: c.preset, baseUrl: c.baseUrl, model: c.model, ...(typeof c.key === "string" ? { key: c.key } : {}) };
  } catch {
    return null;
  }
}

const local = () => (typeof localStorage !== "undefined" ? localStorage : undefined);
const session = () => (typeof sessionStorage !== "undefined" ? sessionStorage : undefined);

/** The saved provider, or null. */
export function providerConfig(): ProviderConfig | null {
  return read(session()) ?? read(local());
}

/** Whether the key is kept after the tab closes. */
export function providerRemembered(): boolean {
  return !read(session());
}

/** Save it (null forgets it). `remember: false` keeps it for this tab only. */
export function saveProvider(c: ProviderConfig | null, remember = true): void {
  lastError = "";
  try {
    local()?.removeItem(KEY);
    session()?.removeItem(KEY);
    if (c) (remember ? local() : session())?.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode: nothing kept */
  }
  try {
    window.dispatchEvent(new CustomEvent("gk:ai-engine"));
  } catch {
    /* not in a page */
  }
}

/** « Llama 3.2 · Ollama », what the answer's badge names. */
export function providerLabel(c: ProviderConfig | null = providerConfig()): { model: string; name: string; local: boolean } | null {
  if (!c) return null;
  const p = preset(c.preset);
  return { model: c.model, name: p?.name ?? c.preset, local: !!p?.local };
}

export const providerEngine: Engine<"provider"> = {
  id: "provider",
  // Where the text is written depends on the preset: providerLabel().local.
  kind: "cloud",
  // No request here: aiRoute() runs on every opening, and a server that is
  // off shows as a failed answer, which the next engine then takes over.
  async status() {
    return configReady(providerConfig()) ? "ready" : "unavailable";
  },
  async generate(opts) {
    const c = providerConfig();
    if (!configReady(c)) return null;
    const out = await streamText(c, {
      system: opts.system,
      prompt: opts.prompt,
      history: opts.history,
      maxTokens: opts.maxTokens,
      signal: opts.signal,
      onText: opts.onText,
    });
    lastError = out.error;
    return out.text;
  },
  async openSeries(opts) {
    const c = providerConfig();
    if (!configReady(c)) return null;
    return {
      run: async (prompt, o) => {
        const out = await streamText(c, { system: opts.system, prompt, maxTokens: o?.maxTokens, signal: o?.signal });
        lastError = out.error;
        return out.text;
      },
      close() {},
    };
  },
  lastError: () => lastError,
};

