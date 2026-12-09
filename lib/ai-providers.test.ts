import { describe, expect, it } from "vitest";
import {
  buildRequest,
  configReady,
  deltaOf,
  listModels,
  PROVIDER_CONNECT_SRC,
  streamText,
  stripThinking,
  urlAllowed,
  type Fetch,
} from "./ai-providers";

/** A streamed response cut at awkward places, as networks do. */
function sse(lines: string[], status = 200): Response {
  const text = lines.map((l) => `data: ${l}\n\n`).join("");
  const enc = new TextEncoder();
  const chunks = [text.slice(0, 7), text.slice(7, 40), text.slice(40)];
  const body = new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}

const ask = { system: "Tu es le jardinier.", prompt: "Qu'est-ce qu'un signe ?", history: [{ role: "assistant" as const, content: "Bonjour" }] };

describe("buildRequest", () => {
  it("speaks OpenAI's chat completions, system first, key as a bearer", () => {
    const { url, init } = buildRequest({ preset: "openrouter", baseUrl: "https://openrouter.ai/api/v1/", model: "m", key: "k" }, ask);
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer k");
    const body = JSON.parse(init.body as string);
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(["system", "assistant", "user"]);
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(1024);
  });
  it("sends no key to a local server, and OpenAI's newer token field to OpenAI", () => {
    const local = buildRequest({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" }, ask);
    expect((local.init.headers as Record<string, string>).authorization).toBeUndefined();
    const oa = JSON.parse(buildRequest({ preset: "openai", baseUrl: "https://api.openai.com/v1", model: "m", key: "k" }, ask).init.body as string);
    expect(oa.max_completion_tokens).toBe(1024);
    expect(oa.max_tokens).toBeUndefined();
  });
  it("speaks Anthropic's Messages API with the browser opt-in", () => {
    const { url, init } = buildRequest({ preset: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-x", key: "k" }, ask);
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const h = init.headers as Record<string, string>;
    expect(h["x-api-key"]).toBe("k");
    expect(h["anthropic-dangerous-direct-browser-access"]).toBe("true");
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe(ask.system);
    expect(body.messages).toHaveLength(2);
  });
  it("speaks Gemini's own API, the assistant as « model »", () => {
    const { url, init } = buildRequest({ preset: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-x", key: "k" }, ask);
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse");
    const body = JSON.parse(init.body as string);
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["model", "user"]);
    expect(body.systemInstruction.parts[0].text).toBe(ask.system);
  });
});

describe("deltaOf", () => {
  it("reads each protocol's text", () => {
    expect(deltaOf("openai", { choices: [{ delta: { content: "a" } }] })).toBe("a");
    expect(deltaOf("openai", { choices: [{ delta: {} }] })).toBe("");
    expect(deltaOf("anthropic", { type: "content_block_delta", delta: { type: "text_delta", text: "b" } })).toBe("b");
    expect(deltaOf("anthropic", { type: "message_start" })).toBe("");
    expect(deltaOf("gemini", { candidates: [{ content: { parts: [{ text: "pense", thought: true }, { text: "c" }] } }] })).toBe("c");
  });
});

describe("stripThinking", () => {
  it("hides a reasoning model's thinking, even while it is still open", () => {
    expect(stripThinking("<think>hmm</think>\nRéponse")).toBe("Réponse");
    expect(stripThinking("<think>encore")).toBe("");
  });
});

describe("streamText", () => {
  it("streams the text so far and returns it whole", async () => {
    const f: Fetch = async () =>
      sse([
        JSON.stringify({ choices: [{ delta: { content: "La sémio" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "logie." } }] }),
        "[DONE]",
      ]);
    const seen: string[] = [];
    const out = await streamText({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "m" }, { ...ask, onText: (t) => seen.push(t) }, f);
    expect(out).toEqual({ text: "La sémiologie.", error: "" });
    expect(seen.at(-1)).toBe("La sémiologie.");
  });
  it("says why it failed: unreachable, the provider's message, or nothing written", async () => {
    const c = { preset: "openai", baseUrl: "https://api.openai.com/v1", model: "m", key: "k" };
    expect(await streamText(c, ask, async () => Promise.reject(new TypeError("Failed to fetch")))).toEqual({ text: null, error: "unreachable" });
    const denied: Fetch = async () => Response.json({ error: { message: "Invalid API key" } }, { status: 401 });
    expect(await streamText(c, ask, denied)).toEqual({ text: null, error: "HTTP 401 · Invalid API key" });
    expect((await streamText(c, ask, async () => sse(["[DONE]"]))).error).toBe("empty");
  });
  it("lets an abort reject", async () => {
    const f: Fetch = async () => Promise.reject(new DOMException("Aborted", "AbortError"));
    await expect(streamText({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "m" }, ask, f)).rejects.toThrow("Aborted");
  });
});

describe("listModels", () => {
  it("lists OpenAI-style and Gemini models", async () => {
    const oa: Fetch = async () => Response.json({ data: [{ id: "qwen3:8b" }, { id: "llama3.2" }] });
    expect((await listModels({ preset: "ollama", baseUrl: "http://localhost:11434/v1" }, oa)).models).toEqual(["llama3.2", "qwen3:8b"]);
    const ge: Fetch = async () =>
      Response.json({
        models: [
          { name: "models/gemini-a", supportedGenerationMethods: ["generateContent"] },
          { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
        ],
      });
    expect((await listModels({ preset: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", key: "k" }, ge)).models).toEqual(["gemini-a"]);
  });
});

describe("what the CSP allows", () => {
  it("lets the cloud presets and the reader's own computer through, nothing else", () => {
    expect(PROVIDER_CONNECT_SRC).toContain("https://api.anthropic.com");
    expect(urlAllowed("http://localhost:11434/v1")).toBe(true);
    expect(urlAllowed("http://127.0.0.1:1234/v1")).toBe(true);
    expect(urlAllowed("https://api.mistral.ai/v1")).toBe(true);
    expect(urlAllowed("https://my-vps.example/v1")).toBe(false);
    expect(urlAllowed("http://192.168.1.10:11434/v1")).toBe(false);
  });
  it("asks only a complete config", () => {
    expect(configReady({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "llama3.2" })).toBe(true);
    expect(configReady({ preset: "ollama", baseUrl: "http://localhost:11434/v1", model: "" })).toBe(false);
    expect(configReady({ preset: "openai", baseUrl: "https://api.openai.com/v1", model: "m" })).toBe(false);
    expect(configReady({ preset: "custom", baseUrl: "https://my-vps.example/v1", model: "m" })).toBe(false);
  });
});
