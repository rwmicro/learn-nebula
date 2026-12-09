// The garden's AI as a list of interchangeable engines. Every feature that
// writes text (the chat, translation, /parler/'s partner, revision cards)
// asks "an engine" through lib/client/garden-ai.ts, never Gemini Nano or the
// downloaded model by name, so a new engine (a reader's Ollama, an API key)
// is one more entry here, not a change in every caller.
//
// Pure and shared: the engines themselves live in lib/client/ai/ (browser),
// this file only holds the contract and the rules that pick and chain them,
// tested with fake engines (lib/ai-engines.test.ts).

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** Where the text is written, which is what the reader is told. */
export type EngineKind = "device" | "local-server" | "cloud";

/** - "ready": it can answer now (it may still have to load);
 *  - "setup": it could, once the reader agrees (a download, a key…);
 *  - "unavailable": not on this device. */
export type EngineStatus = "ready" | "setup" | "unavailable";

export interface GenerateOpts {
  system: string;
  /** The new user turn. */
  prompt: string;
  /** Earlier turns of the conversation. */
  history?: ChatTurn[];
  /** The language to write (base subtag). */
  lang: string;
  /** When the engine can't write `lang`: the reader's locale. */
  fallbackLang?: string;
  maxTokens?: number;
  signal?: AbortSignal;
  /** The text so far, streamed. */
  onText?: (text: string) => void;
  /** The engine fetching its model on first use (0…1). */
  onDownload?: (fraction: number) => void;
  /** Which engine answered, once one did (it may be a fallback). */
  onEngine?: (id: string) => void;
}

/** An engine held ready for a series of unrelated prompts under one system
 *  prompt: a note translated block by block. */
export interface EngineSeries {
  /** The answer, or null when the engine gave nothing for this prompt. An
   *  abort rejects. */
  run(prompt: string, opts?: { maxTokens?: number; signal?: AbortSignal }): Promise<string | null>;
  close(): void;
}

export interface SeriesOpts {
  system: string;
  lang: string;
  fallbackLang?: string;
  signal?: AbortSignal;
  /** Its download or loading (0…1). */
  onLoad?: (fraction: number) => void;
}

export interface Engine<Id extends string = string> {
  id: Id;
  kind: EngineKind;
  /** Can it answer in `lang` (or, failing that, in `alsoLang`)? */
  status(lang: string, alsoLang?: string): Promise<EngineStatus>;
  /** Whether it may take over when an engine before it gave nothing, with
   *  nothing asked of the reader. Defaults to status() === "ready". */
  canBackUp?(lang: string): Promise<boolean>;
  /** One prompt, streamed. Null when it can't answer; an abort rejects. */
  generate(opts: GenerateOpts): Promise<string | null>;
  /** Null when it can't start. */
  openSeries(opts: SeriesOpts): Promise<EngineSeries | null>;
  /** Why it last failed, in the engine's words ("" when it didn't say). */
  lastError?(): string;
}

/** What the reader can use, in the order they prefer:
 *  - the id of the first engine that is ready;
 *  - "setup" when none is, but one could be after the reader agrees (the
 *    first such engine is `setupBy`);
 *  - "none" otherwise. */
export type Pick<Id extends string> =
  | { kind: "ready"; id: Id }
  | { kind: "setup"; id: Id }
  | { kind: "none" };

export async function pickEngine<Id extends string>(
  engines: readonly Engine<Id>[],
  lang: string,
  alsoLang = "",
): Promise<Pick<Id>> {
  let setup: Id | null = null;
  for (const e of engines) {
    const s = await e.status(lang, alsoLang);
    if (s === "ready") return { kind: "ready", id: e.id };
    if (s === "setup" && setup === null) setup = e.id;
  }
  return setup !== null ? { kind: "setup", id: setup } : { kind: "none" };
}

const backs = async (e: Engine, lang: string) =>
  e.canBackUp ? e.canBackUp(lang) : (await e.status(lang)) === "ready";

/** The engines after `first` in the reader's order that may take over. */
function after<Id extends string>(engines: readonly Engine<Id>[], first: Id): Engine<Id>[] {
  const i = engines.findIndex((e) => e.id === first);
  return i < 0 ? [] : engines.slice(i + 1);
}

/** Run one prompt on `first`; when it gives nothing, on the next engine of
 *  the list that can back it up, and so on. Null when none answered. */
export async function generateWith<Id extends string>(
  engines: readonly Engine<Id>[],
  first: Id,
  opts: GenerateOpts,
): Promise<string | null> {
  const head = engines.find((e) => e.id === first);
  if (!head) return null;
  const out = await head.generate(opts);
  if (out !== null) {
    opts.onEngine?.(head.id);
    return out;
  }
  for (const e of after(engines, first)) {
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!(await backs(e, opts.lang))) continue;
    const next = await e.generate(opts);
    if (next !== null) {
      opts.onEngine?.(e.id);
      return next;
    }
  }
  return null;
}

/** Open a series on `first`, or on the next engine that can back it up when
 *  it can't start. A prompt the open engine gives nothing for goes to the
 *  next one (opened on first need). Null when no engine can start. */
export async function openSeriesWith<Id extends string>(
  engines: readonly Engine<Id>[],
  first: Id,
  opts: SeriesOpts,
): Promise<EngineSeries | null> {
  const head = engines.find((e) => e.id === first);
  if (!head) return null;
  const rest = after(engines, first);
  let series = await head.openSeries(opts);
  while (!series && rest.length) {
    const e = rest.shift()!;
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (await backs(e, opts.lang)) series = await e.openSeries(opts);
  }
  if (!series) return null;
  const main = series;
  // The engines still behind it, opened only when one is needed.
  let backup: EngineSeries | null | undefined;
  const openBackup = async (): Promise<EngineSeries | null> => {
    while (rest.length) {
      const e = rest.shift()!;
      if (!(await backs(e, opts.lang))) continue;
      const s = await e.openSeries(opts);
      if (s) return s;
    }
    return null;
  };
  return {
    async run(prompt, o) {
      const out = await main.run(prompt, o);
      if (out !== null) return out;
      if (backup === undefined) backup = await openBackup();
      return backup ? backup.run(prompt, o) : null;
    },
    close() {
      main.close();
      backup?.close();
    },
  };
}

/** The reader's order: the ids they saved that are known, then every known
 *  engine they didn't list, in the default order. */
export function orderEngines<Id extends string>(
  known: readonly Id[],
  saved: readonly string[] | null | undefined,
): Id[] {
  const out: Id[] = [];
  for (const id of saved ?? []) {
    if ((known as readonly string[]).includes(id) && !out.includes(id as Id)) out.push(id as Id);
  }
  for (const id of known) if (!out.includes(id)) out.push(id);
  return out;
}
