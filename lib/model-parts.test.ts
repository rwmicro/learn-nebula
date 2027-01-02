import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PART_BYTES, partsCache, storedFiles, type PartCache } from "./model-parts";

const URL_ = "https://huggingface.co/o/m/resolve/main/onnx/model_q4f16.onnx_data";
const SIZE = PART_BYTES * 3 + 1000;
const file = new Uint8Array(SIZE).map((_, i) => (i * 31 + (i >> 13)) & 255);

class MemCache implements PartCache {
  map = new Map<string, Uint8Array<ArrayBuffer>>();
  full = false;
  async match(k: string) {
    const b = this.map.get(k);
    return b && new Response(b);
  }
  async put(k: string, r: Response) {
    if (this.full) throw new DOMException("full", "QuotaExceededError");
    this.map.set(k, new Uint8Array(await r.arrayBuffer()));
  }
  async keys() {
    return [...this.map.keys()].map((url) => ({ url }));
  }
  async delete(k: string) {
    return this.map.delete(k);
  }
}

/** Ranges asked for, and after how many bytes the network drops (once each). */
let asked: string[];
let cuts: number[];
let down: boolean;
let etag: string;
const server = async (_u: string, init: { headers: { Range: string } }) => {
  const range = init.headers.Range;
  asked.push(range);
  if (down) throw new TypeError("Load failed");
  const [a, b] = range.slice(6).split("-");
  const from = Number(a);
  const to = b ? Number(b) + 1 : SIZE;
  const cut = b ? undefined : cuts.shift();
  let at = from;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (cut !== undefined && at - from >= cut) return c.error(new TypeError("network lost"));
      if (at >= to) return c.close();
      const end = Math.min(to, at + 700_000);
      c.enqueue(file.slice(at, end));
      at = end;
    },
  });
  return new Response(body, {
    status: 206,
    headers: { "content-range": `bytes ${from}-${to - 1}/${SIZE}`, etag },
  });
};
const noWait = async () => {};
const read = async (cache: PartCache) =>
  new Uint8Array(await (await partsCache(async () => cache, { wait: noWait }).match(URL_))!.arrayBuffer());
const same = (a: Uint8Array) => Buffer.compare(Buffer.from(a), Buffer.from(file)) === 0;
const have = (c: MemCache) => storedFiles(c.map.keys()).get(URL_)?.have ?? 0;

beforeEach(() => {
  asked = [];
  cuts = [];
  down = false;
  etag = '"v1"';
  vi.stubGlobal("fetch", server);
});
afterEach(() => vi.unstubAllGlobals());

describe("partsCache", () => {
  it("downloads once, then reads from the device with no request", async () => {
    const c = new MemCache();
    expect(same(await read(c))).toBe(true);
    expect(c.map.size).toBe(4);
    expect(have(c)).toBe(SIZE);
    asked = [];
    down = true;
    expect(same(await read(c))).toBe(true);
    expect(asked).toEqual([]);
  });

  it("goes on from the last byte when the connection drops", async () => {
    const c = new MemCache();
    cuts = [PART_BYTES + 1_400_000, 2_100_000];
    expect(same(await read(c))).toBe(true);
    const from = asked.slice(1).map((r) => Number(r.slice(6, -1)));
    expect(from[0]).toBe(0);
    expect(from[1]).toBeGreaterThan(PART_BYTES);
    expect(from[2]).toBeGreaterThan(from[1]);
  });

  it("a page closed midway leaves its parts, the next page downloads the rest", async () => {
    const c = new MemCache();
    const res = await partsCache(async () => c, { wait: noWait }).match(URL_);
    const reader = res!.body!.getReader();
    for (let got = 0; got < PART_BYTES * 2 + 5_000_000; ) got += (await reader.read()).value!.length;
    await reader.cancel();
    expect(have(c)).toBe(PART_BYTES * 2);
    asked = [];
    expect(same(await read(c))).toBe(true);
    expect(asked[1]).toBe(`bytes=${PART_BYTES * 2}-`);
  });

  it("drops the parts of an older version", async () => {
    const c = new MemCache();
    await read(c);
    c.map.delete([...c.map.keys()][3]);
    etag = '"v2"';
    expect(same(await read(c))).toBe(true);
    expect([...c.map.keys()].every((k) => k.endsWith(".v2"))).toBe(true);
    expect(c.map.size).toBe(4);
  });

  it("gives up after several tries, keeping what it has", async () => {
    const c = new MemCache();
    cuts = [PART_BYTES + 2_000_000, 0, 0, 0, 0, 0, 0];
    await expect(read(c)).rejects.toThrow("network lost");
    expect(have(c)).toBe(PART_BYTES);
  });

  it("still gives the file when there is no room to keep it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = new MemCache();
    c.full = true;
    expect(same(await read(c))).toBe(true);
    expect(c.map.size).toBe(0);
    warn.mockRestore();
  });

  it("leaves small files and whole entries of before alone", async () => {
    const c = new MemCache();
    const p = partsCache(async () => c, { wait: noWait });
    expect(await p.match("https://huggingface.co/o/m/resolve/main/config.json")).toBeUndefined();
    await c.put(URL_, new Response("whole"));
    expect(await (await p.match(URL_))!.text()).toBe("whole");
    expect(asked).toEqual([]);
  });
});
