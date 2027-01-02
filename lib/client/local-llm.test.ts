import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The downloaded model's page side (local-llm.ts) against a stand-in worker:
// what a load that fails, is stopped or is turned off leaves behind.

type Msg = { type: string; model?: string; id?: number };
class FakeWorker {
  static all: FakeWorker[] = [];
  sent: Msg[] = [];
  terminated = false;
  private on = new Map<string, Set<(e: unknown) => void>>();
  constructor() {
    FakeWorker.all.push(this);
  }
  addEventListener(t: string, f: (e: unknown) => void) {
    if (!this.on.has(t)) this.on.set(t, new Set());
    this.on.get(t)!.add(f);
  }
  removeEventListener(t: string, f: (e: unknown) => void) {
    this.on.get(t)?.delete(f);
  }
  postMessage(m: Msg) {
    this.sent.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  say(data: unknown) {
    for (const f of [...(this.on.get("message") ?? [])]) f({ data });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));
let adapter: unknown;
let llm: typeof import("./local-llm");

beforeEach(async () => {
  FakeWorker.all = [];
  adapter = { features: new Set(["shader-f16"]) };
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal("navigator", {
    userAgent: "Chrome",
    platform: "Linux",
    maxTouchPoints: 0,
    gpu: { requestAdapter: async () => adapter },
  });
  vi.stubGlobal("caches", { open: async () => ({ keys: async () => [], delete: async () => true }) });
  vi.stubGlobal("Worker", FakeWorker);
  vi.resetModules();
  llm = await import("./local-llm");
});
afterEach(() => vi.unstubAllGlobals());

describe("loadLocalModel", () => {
  it("is tried again after a worker that couldn't start", async () => {
    vi.stubGlobal("Worker", class {
      constructor() {
        throw new Error("blocked");
      }
    });
    expect(await llm.loadLocalModel()).toBe(false);
    expect(llm.localModelLoading()).toBe(false);
    vi.stubGlobal("Worker", FakeWorker);
    const again = llm.loadLocalModel();
    await tick();
    FakeWorker.all[0].say({ type: "ready", model: llm.localModel().id });
    expect(await again).toBe(true);
  });

  it("doesn't start a model turned off while it was being looked up", async () => {
    llm.setLocalModelEnabled(true);
    const load = llm.loadLocalModel();
    llm.setLocalModelEnabled(false);
    expect(await load).toBe(false);
    expect(FakeWorker.all).toHaveLength(0);
  });
});

describe("promptLocal", () => {
  it("« Arrêter » doesn't wait for the download, which goes on", async () => {
    const ctrl = new AbortController();
    const out = llm.promptLocal({ system: "s", prompt: "p", signal: ctrl.signal });
    await tick();
    ctrl.abort();
    await expect(out).rejects.toMatchObject({ name: "AbortError" });
    expect(llm.localModelLoading()).toBe(true);
    expect(FakeWorker.all[0].terminated).toBe(false);
    expect(FakeWorker.all[0].sent.map((m) => m.type)).toEqual(["load"]);
  });
});

describe("deleteCorrector", () => {
  it("stops its download", async () => {
    const load = llm.loadLocalModel(llm.CORRECTOR);
    await tick();
    await llm.deleteCorrector();
    expect(await load).toBe(false);
    expect(FakeWorker.all[0].terminated).toBe(true);
  });
  it("leaves the assistant's worker alone when the corrector never loaded", async () => {
    void llm.loadLocalModel();
    await tick();
    await llm.deleteCorrector();
    expect(FakeWorker.all[0].terminated).toBe(false);
  });
});
