// The reader's own AI provider: a model server on their computer (Ollama,
// LM Studio, llama.cpp…) or a cloud API with their own key (OpenAI, Claude,
// Gemini, OpenRouter, Mistral). The browser calls it directly: the key never
// reaches the garden's server, which only retrieves passages.
//
// Three protocols cover them all: OpenAI's /chat/completions (every local
// server speaks it), Anthropic's Messages API and Gemini's own API (Google's
// OpenAI-compatible endpoint sends no CORS headers). Shared and pure apart
// from `fetch`, which callers may pass in (tests: lib/ai-providers.test.ts).
// The engine around it is lib/client/ai/provider.ts.

import type { ChatTurn } from "./ai-engines";

export type Protocol = "openai" | "anthropic" | "gemini";

export interface Preset {
  id: string;
  /** Its own name, the same in every language. */
  name: string;
  protocol: Protocol;
  /** Pre-filled, editable only for "custom". */
  baseUrl: string;
  needsKey: boolean;
  /** A server on the reader's computer (not on a phone, a CORS setting). */
  local: boolean;
  /** Where the reader gets a key, or the server's download page. */
  help: string;
  /** OpenAI's newer models take max_completion_tokens, not max_tokens. */
  maxTokensField?: "max_tokens" | "max_completion_tokens";
}

export const PRESETS: readonly Preset[] = [
  { id: "ollama", name: "Ollama", protocol: "openai", baseUrl: "http://localhost:11434/v1", needsKey: false, local: true, help: "https://ollama.com/download" },
  { id: "lmstudio", name: "LM Studio", protocol: "openai", baseUrl: "http://localhost:1234/v1", needsKey: false, local: true, help: "https://lmstudio.ai" },
  { id: "openai", name: "OpenAI", protocol: "openai", baseUrl: "https://api.openai.com/v1", needsKey: true, local: false, help: "https://platform.openai.com/api-keys", maxTokensField: "max_completion_tokens" },
  { id: "anthropic", name: "Claude (Anthropic)", protocol: "anthropic", baseUrl: "https://api.anthropic.com/v1", needsKey: true, local: false, help: "https://console.anthropic.com/settings/keys" },
  { id: "gemini", name: "Gemini (Google)", protocol: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", needsKey: true, local: false, help: "https://aistudio.google.com/apikey" },
  { id: "openrouter", name: "OpenRouter", protocol: "openai", baseUrl: "https://openrouter.ai/api/v1", needsKey: true, local: false, help: "https://openrouter.ai/keys" },
  { id: "mistral", name: "Mistral", protocol: "openai", baseUrl: "https://api.mistral.ai/v1", needsKey: true, local: false, help: "https://console.mistral.ai/api-keys" },
  { id: "custom", name: "OpenAI-compatible", protocol: "openai", baseUrl: "http://localhost:8080/v1", needsKey: false, local: true, help: "" },
];

export function preset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** The hosts the site's CSP lets the browser reach for a provider
 *  (lib/site.ts): every cloud preset, and the reader's own computer. */
export const PROVIDER_CONNECT_SRC: readonly string[] = [
  ...new Set(PRESETS.filter((p) => !p.local).map((p) => new URL(p.baseUrl).origin)),
  "http://localhost:*",
  "http://127.0.0.1:*",
];

/** Whether the CSP lets the browser call `url` (a custom server must be on
 *  the reader's own computer). */
export function urlAllowed(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === "http:" || u.protocol === "https:") {
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
  }
  return u.protocol === "https:" && PROVIDER_CONNECT_SRC.includes(u.origin);
}

export interface ProviderConfig {
  preset: string;
  baseUrl: string;
  model: string;
  key?: string;
}

/** Complete enough to be asked: a known preset, a model, a key if needed,
 *  and an address the CSP allows. */
export function configReady(c: ProviderConfig | null | undefined): c is ProviderConfig {
  if (!c) return false;
  const p = preset(c.preset);
  if (!p || !c.model.trim() || !urlAllowed(c.baseUrl)) return false;
  return !p.needsKey || !!c.key?.trim();
}

const trimSlash = (u: string) => u.replace(/\/+$/, "");

export interface Ask {
  system: string;
  prompt: string;
  history?: ChatTurn[];
  maxTokens?: number;
}

/** The streamed request for one prompt. */
export function buildRequest(c: ProviderConfig, ask: Ask): { url: string; init: RequestInit } {
  const p = preset(c.preset);
  const protocol = p?.protocol ?? "openai";
  const base = trimSlash(c.baseUrl);
  const turns = [...(ask.history ?? []), { role: "user" as const, content: ask.prompt }];
  const max = ask.maxTokens ?? 1024;
  const key = c.key?.trim() ?? "";
  if (protocol === "anthropic") {
    return {
      url: `${base}/messages`,
      init: {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          // Anthropic's opt-in for calls straight from a browser, made for
          // a reader's own key like this one.
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({ model: c.model, max_tokens: max, system: ask.system, messages: turns, stream: true }),
      },
    };
  }
  if (protocol === "gemini") {
    return {
      url: `${base}/models/${encodeURIComponent(c.model)}:streamGenerateContent?alt=sse`,
      init: {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: ask.system }] },
          contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.content }] })),
          generationConfig: { maxOutputTokens: max },
        }),
      },
    };
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${key}`;
  return {
    url: `${base}/chat/completions`,
    init: {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: c.model,
        messages: [{ role: "system", content: ask.system }, ...turns],
        stream: true,
        [p?.maxTokensField ?? "max_tokens"]: max,
      }),
    },
  };
}

/** The text one SSE `data:` payload adds, "" when it adds none. */
export function deltaOf(protocol: Protocol, json: unknown): string {
  const j = json as Record<string, unknown> | null;
  if (!j || typeof j !== "object") return "";
  if (protocol === "anthropic") {
    const d = j.delta as { type?: string; text?: string } | undefined;
    return j.type === "content_block_delta" && d?.type === "text_delta" ? (d.text ?? "") : "";
  }
  if (protocol === "gemini") {
    const parts = (j.candidates as { content?: { parts?: { text?: string; thought?: boolean }[] } }[] | undefined)?.[0]?.content?.parts;
    return (parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? "").join("");
  }
  const c = (j.choices as { delta?: { content?: string | null } }[] | undefined)?.[0];
  return c?.delta?.content ?? "";
}

/** The provider's error, in its own words, from an error body. */
export function errorOf(json: unknown): string {
  const j = json as { error?: { message?: string } | string; message?: string } | null;
  if (!j || typeof j !== "object") return "";
  if (typeof j.error === "string") return j.error;
  return j.error?.message ?? j.message ?? "";
}

/** Reasoning models (Qwen3, DeepSeek-R1 in Ollama) may write their thinking
 *  inside <think>…</think>: the reader sees the answer only, and nothing
 *  while the thinking is still open. */
export function stripThinking(text: string): string {
  const s = text.replace(/<think>[\s\S]*?<\/think>\s*/g, "");
  const open = s.indexOf("<think>");
  return open >= 0 ? s.slice(0, open) : s;
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Why the last call failed, for the settings ("" when it didn't). */
export interface StreamResult {
  text: string | null;
  error: string;
}

/** One prompt, streamed into `onText` (the whole text so far). `text` is
 *  null when the provider gave nothing; an abort rejects. */
export async function streamText(
  c: ProviderConfig,
  ask: Ask & { signal?: AbortSignal; onText?: (text: string) => void },
  fetchImpl: Fetch = fetch,
): Promise<StreamResult> {
  const protocol = preset(c.preset)?.protocol ?? "openai";
  const { url, init } = buildRequest(c, ask);
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: ask.signal });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    // CORS refused, server off, network down: the browser doesn't say which.
    return { text: null, error: "unreachable" };
  }
  if (!res.ok || !res.body) {
    let msg = `HTTP ${res.status}`;
    try {
      const m = errorOf(await res.json());
      if (m) msg += ` · ${m}`;
    } catch {
      /* not JSON */
    }
    return { text: null, error: msg };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buffer = "";
  let raw = "";
  let error = "";
  const take = (line: string) => {
    const t = line.trim();
    if (!t.startsWith("data:")) return;
    const data = t.slice(5).trim();
    if (!data || data === "[DONE]") return;
    try {
      const j = JSON.parse(data);
      const err = (j as { type?: string }).type === "error" || (j as { error?: unknown }).error ? errorOf(j) : "";
      if (err) error = err;
      const d = deltaOf(protocol, j);
      if (d) {
        raw += d;
        const shown = stripThinking(raw);
        if (shown) ask.onText?.(shown);
      }
    } catch {
      /* a keep-alive or a cut line */
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      take(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
  }
  take(buffer);
  const text = stripThinking(raw).trim();
  return text ? { text, error: "" } : { text: null, error: error || "empty" };
}

/** The models the provider offers, for the settings' list. Empty when it
 *  can't say (the reader then types the name). */
export async function listModels(c: Omit<ProviderConfig, "model">, fetchImpl: Fetch = fetch): Promise<{ models: string[]; error: string }> {
  const p = preset(c.preset);
  const base = trimSlash(c.baseUrl);
  const key = c.key?.trim() ?? "";
  let url = `${base}/models`;
  const headers: Record<string, string> = {};
  if (p?.protocol === "anthropic") {
    Object.assign(headers, { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" });
  } else if (p?.protocol === "gemini") {
    headers["x-goog-api-key"] = key;
    url += "?pageSize=1000";
  } else if (key) {
    headers.authorization = `Bearer ${key}`;
  }
  let res: Response;
  try {
    res = await fetchImpl(url, { headers });
  } catch {
    return { models: [], error: "unreachable" };
  }
  let j: unknown = null;
  try {
    j = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const m = errorOf(j);
    return { models: [], error: `HTTP ${res.status}${m ? ` · ${m}` : ""}` };
  }
  const o = j as { data?: { id?: string }[]; models?: { name?: string; supportedGenerationMethods?: string[] }[] } | null;
  const ids =
    p?.protocol === "gemini"
      ? (o?.models ?? [])
          .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"))
          .map((m) => String(m.name ?? "").replace(/^models\//, ""))
      : (o?.data ?? []).map((m) => String(m.id ?? ""));
  return { models: [...new Set(ids.filter(Boolean))].sort(), error: "" };
}
