// The downloaded model (Qwen3.5-2B, LFM2-700M on a small device; Transformers.js
// on WebGPU, lib/client/local-llm.ts) as an engine of lib/ai-engines.ts.

import type { Engine } from "../../ai-engines";
import {
  loadLocalModel,
  localModelCached,
  localModelEnabled,
  localModelError,
  localModelLoaded,
  localModelLoading,
  localModelSupported,
  onLoadProgress,
  promptLocal,
} from "../local-llm";

export const localEngine: Engine<"local"> = {
  id: "local",
  kind: "device",
  async status() {
    if (!(await localModelSupported())) return "unavailable";
    if (!localModelEnabled()) return "setup";
    // Agreed to, but the files are not on the device (the download was cut
    // short, or the browser cleared them): the reader is asked again rather
    // than a gigabyte starting by itself, maybe on mobile data.
    if (localModelLoaded() || localModelLoading() || (await localModelCached())) return "ready";
    return "setup";
  },
  // Behind Nano, it takes over as soon as the reader agreed to it.
  async canBackUp() {
    return localModelEnabled() && (await localModelSupported());
  },
  generate(opts) {
    return promptLocal({
      system: opts.system,
      prompt: opts.prompt,
      history: opts.history,
      maxTokens: opts.maxTokens,
      signal: opts.signal,
      onText: opts.onText,
    });
  },
  async openSeries(opts) {
    const off = onLoadProgress((p) => p.total > 0 && opts.onLoad?.(Math.min(1, p.loaded / p.total)));
    const ok = await loadLocalModel();
    off();
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!ok) return null;
    return {
      run: (prompt, o) => promptLocal({ system: opts.system, prompt, maxTokens: o?.maxTokens, signal: o?.signal }),
      close() {},
    };
  },
  lastError: () => localModelError(),
};
