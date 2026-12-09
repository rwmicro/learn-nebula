// Gemini Nano (Chrome's Prompt API, lib/client/browser-ai.ts) as an engine
// of lib/ai-engines.ts: free, keyless, nothing leaves the browser.

import type { Engine } from "../../ai-engines";
import {
  nanoBroken,
  nanoSetAsideReason,
  openNanoSession,
  promptAvailable,
  promptOnDevice,
} from "../browser-ai";

export const nanoEngine: Engine<"nano"> = {
  id: "nano",
  kind: "device",
  async status(lang, alsoLang = "") {
    if (nanoBroken()) return "unavailable";
    if (await promptAvailable(lang)) return "ready";
    if (alsoLang && alsoLang !== lang && (await promptAvailable(alsoLang))) return "ready";
    return "unavailable";
  },
  async generate(opts) {
    // The Prompt API session takes one prompt here: earlier turns go in
    // front, and the bare question when that doesn't fit Nano's input quota.
    const past = (opts.history ?? [])
      .map((t) => `${t.role === "user" ? "Utilisateur" : "Assistant"} : ${t.content}`)
      .join("\n\n");
    return promptOnDevice({
      system: opts.system,
      prompt: past ? [`${past}\n\nUtilisateur : ${opts.prompt}`, opts.prompt] : opts.prompt,
      lang: opts.lang,
      fallbackLang: opts.fallbackLang,
      signal: opts.signal,
      onText: opts.onText,
      onDownload: opts.onDownload,
    });
  },
  async openSeries(opts) {
    const nano = await openNanoSession({
      system: opts.system,
      lang: opts.lang,
      fallbackLang: opts.fallbackLang,
      signal: opts.signal,
      onDownload: opts.onLoad,
    });
    if (!nano) return null;
    return { run: (prompt, o) => nano.prompt(prompt, o?.signal), close: () => nano.close() };
  },
  lastError: () => nanoSetAsideReason(),
};
