import { describe, expect, it } from "vitest";
import {
  generateWith,
  openSeriesWith,
  orderEngines,
  pickEngine,
  type Engine,
  type EngineStatus,
} from "./ai-engines";

/** A fake engine: its status, what it answers (null = nothing), and a log
 *  of what was asked of it. */
function fake(
  id: string,
  status: EngineStatus,
  answer: string | null,
  opts: { canBackUp?: boolean; seriesFails?: boolean; runAnswer?: (p: string) => string | null } = {},
) {
  const log: string[] = [];
  const e: Engine = {
    id,
    kind: "device",
    status: async () => status,
    ...(opts.canBackUp !== undefined ? { canBackUp: async () => opts.canBackUp! } : {}),
    async generate(o) {
      log.push(`gen:${o.prompt}`);
      if (answer !== null) o.onText?.(answer);
      return answer;
    },
    async openSeries() {
      log.push("open");
      if (opts.seriesFails) return null;
      return {
        run: async (p) => {
          log.push(`run:${p}`);
          return opts.runAnswer ? opts.runAnswer(p) : answer;
        },
        close: () => log.push("close"),
      };
    },
  };
  return { e, log };
}

const ask = { system: "S", prompt: "Q", lang: "fr" };

describe("pickEngine", () => {
  it("takes the first ready engine in the reader's order", async () => {
    const a = fake("nano", "unavailable", "a");
    const b = fake("local", "ready", "b");
    expect(await pickEngine([a.e, b.e], "fr")).toEqual({ kind: "ready", id: "local" });
  });
  it("prefers a ready engine further down to a setup one before it", async () => {
    const a = fake("local", "setup", null);
    const b = fake("nano", "ready", "b");
    expect(await pickEngine([a.e, b.e], "fr")).toEqual({ kind: "ready", id: "nano" });
  });
  it("names the first engine that needs a setup when none is ready", async () => {
    const a = fake("nano", "unavailable", null);
    const b = fake("local", "setup", null);
    expect(await pickEngine([a.e, b.e], "fr")).toEqual({ kind: "setup", id: "local" });
    expect(await pickEngine([a.e], "fr")).toEqual({ kind: "none" });
  });
  it("passes the question's own language along", async () => {
    const seen: string[] = [];
    const e: Engine = { ...fake("nano", "ready", "x").e, status: async (l, also) => (seen.push(`${l}/${also}`), "ready") };
    await pickEngine([e], "fr", "es");
    expect(seen).toEqual(["fr/es"]);
  });
});

describe("generateWith", () => {
  it("answers on the engine asked for", async () => {
    const a = fake("nano", "ready", "A");
    const b = fake("local", "ready", "B");
    const texts: string[] = [];
    expect(await generateWith([a.e, b.e], "nano", { ...ask, onText: (t) => texts.push(t) })).toBe("A");
    expect(b.log).toEqual([]);
    expect(texts).toEqual(["A"]);
  });
  it("falls back down the list when an engine gives nothing", async () => {
    const a = fake("nano", "ready", null);
    const b = fake("local", "setup", "B", { canBackUp: true });
    const by: string[] = [];
    expect(await generateWith([a.e, b.e], "nano", { ...ask, onEngine: (id) => by.push(id) })).toBe("B");
    expect(by).toEqual(["local"]);
  });
  it("skips an engine that can't take over without asking", async () => {
    const a = fake("nano", "ready", null);
    const b = fake("local", "setup", "B", { canBackUp: false });
    const c = fake("other", "ready", "C");
    expect(await generateWith([a.e, b.e, c.e], "nano", ask)).toBe("C");
    expect(b.log).toEqual([]);
  });
  it("never goes back up the list", async () => {
    const a = fake("nano", "ready", "A");
    const b = fake("local", "ready", null);
    expect(await generateWith([a.e, b.e], "local", ask)).toBeNull();
    expect(a.log).toEqual([]);
  });
  it("is null for an unknown engine", async () => {
    expect(await generateWith([fake("nano", "ready", "A").e], "gone", ask)).toBeNull();
  });
});

describe("openSeriesWith", () => {
  it("opens the next engine when the first can't start", async () => {
    const a = fake("nano", "ready", "A", { seriesFails: true });
    const b = fake("local", "ready", "B");
    const s = await openSeriesWith([a.e, b.e], "nano", ask);
    expect(await s!.run("p1")).toBe("B");
  });
  it("sends a block the open engine gives nothing for to the next, opened once", async () => {
    const a = fake("nano", "ready", "A", { runAnswer: (p) => (p === "long" ? null : `A:${p}`) });
    const b = fake("local", "ready", "B");
    const s = (await openSeriesWith([a.e, b.e], "nano", ask))!;
    expect(await s.run("short")).toBe("A:short");
    expect(b.log).toEqual([]);
    expect(await s.run("long")).toBe("B");
    expect(await s.run("long")).toBe("B");
    expect(b.log.filter((l) => l === "open")).toHaveLength(1);
    s.close();
    expect(a.log).toContain("close");
    expect(b.log).toContain("close");
  });
  it("is null when no engine can start", async () => {
    const a = fake("nano", "ready", "A", { seriesFails: true });
    const b = fake("local", "setup", "B", { canBackUp: false });
    expect(await openSeriesWith([a.e, b.e], "nano", ask)).toBeNull();
  });
});

describe("orderEngines", () => {
  const known = ["nano", "local"] as const;
  it("keeps the default order without a saved one", () => {
    expect(orderEngines(known, null)).toEqual(["nano", "local"]);
  });
  it("follows the saved order, drops unknown ids and adds the missing ones", () => {
    expect(orderEngines(known, ["local", "ollama", "local"])).toEqual(["local", "nano"]);
  });
});
