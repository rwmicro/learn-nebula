// The downloaded models' weights, kept in Cache Storage piece by piece.
//
// Transformers.js reads a whole file into memory and only then writes it to
// the cache, in one entry. On an iPhone that lost everything: leaving the app
// ends the download (or the page), so half a gigabyte started again from
// zero, and one entry of that size may be refused after a full download.
// Here each PART_BYTES is written as soon as it has arrived: a download that
// was cut goes on from there, in this page or in the next one.
//
// Used by the worker as Transformers.js's own cache (env.customCache,
// public/js/local-llm-worker.js) and by the page to know what is on the
// device (lib/client/local-llm.ts). A part is stored at the file's URL plus
// "?gk-part=<index>.<count>.<file size>.<etag>": listing the keys is enough to
// know what is there, and a file changed upstream matches no old part.

export const PART_BYTES = 8 * 1024 * 1024;

/** The files kept in parts: the weights. The rest (a few MB) is cached whole. */
const WEIGHTS = /^https:\/\/.+\.onnx_data(?:_\d+)?$/;
const PART = /^(.+)\?gk-part=(\d+)\.(\d+)\.(\d+)\.([\w-]+)$/;

/** Tries without a single byte arriving before the download is given up. */
const MAX_TRIES = 6;
/** No byte for this long: the connection is dead (iOS leaves it hanging
 *  after the app was in the background) and is opened again. */
const STALL_MS = 30_000;

interface FileInfo {
  size: number;
  etag: string;
}
export interface PartCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
  keys(): Promise<readonly { url: string }[]>;
  delete(key: string): Promise<boolean>;
}
export interface StoredFile extends FileInfo {
  /** Bytes already on the device. */
  have: number;
}

const partCount = (size: number) => Math.ceil(size / PART_BYTES);
const partKey = (url: string, i: number, f: FileInfo) =>
  `${url}?gk-part=${i}.${partCount(f.size)}.${f.size}.${f.etag}`;
const cleanTag = (etag: string | null) => (etag ?? "").replace(/[^\w-]/g, "").slice(0, 80) || "none";

/** What is stored in parts, by file URL, read from the cache's keys. */
export function storedFiles(urls: Iterable<string>): Map<string, StoredFile> {
  const files = new Map<string, StoredFile>();
  for (const u of urls) {
    const m = PART.exec(u);
    if (!m) continue;
    const size = Number(m[4]);
    const bytes = Math.min(PART_BYTES, size - Number(m[2]) * PART_BYTES);
    const f = files.get(m[1]);
    // Two versions of a file (it changed upstream): the fuller one counts.
    if (f && f.etag !== m[5]) {
      if (f.have >= bytes) continue;
      files.delete(m[1]);
    }
    const cur = files.get(m[1]) ?? { size, etag: m[5], have: 0 };
    cur.have += bytes;
    files.set(m[1], cur);
  }
  return files;
}

class Changed extends Error {}

/** Opens the file from byte `at` on; checks it is the file we have parts of. */
async function openFrom(url: string, at: number, f: FileInfo, signal: AbortSignal): Promise<Response> {
  const res = await fetch(url, { headers: { Range: `bytes=${at}-` }, cache: "no-store", signal });
  if (res.status !== 206) {
    void res.body?.cancel().catch(() => {});
    throw new Error(`${res.status} for ${url.split("/").pop()}`);
  }
  const size = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1]);
  if (size !== f.size || cleanTag(res.headers.get("etag")) !== f.etag) {
    void res.body?.cancel().catch(() => {});
    throw new Changed("the model changed while it was downloading");
  }
  return res;
}

/** The file's bytes: the parts already stored, then the rest from the
 *  network, each part stored as soon as it is whole. */
async function* fileBytes(
  cache: PartCache,
  url: string,
  f: FileInfo,
  wait: (ms: number) => Promise<void>,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  let pos = 0;
  while (pos < f.size) {
    const hit = await cache.match(partKey(url, pos / PART_BYTES, f));
    if (!hit) break;
    const part = new Uint8Array(await hit.arrayBuffer());
    if (part.length !== Math.min(PART_BYTES, f.size - pos)) break;
    pos += part.length;
    yield part;
  }
  let part = new Uint8Array(Math.min(PART_BYTES, f.size - pos));
  let filled = 0;
  let tries = 0;
  while (pos < f.size) {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => ctrl.abort(), STALL_MS);
    };
    try {
      alive();
      const reader = (await openFrom(url, pos, f, ctrl.signal)).body!.getReader();
      for (;;) {
        alive();
        const { done, value } = await reader.read();
        if (done) break;
        tries = 0;
        // Storing and the reader's own work are not the network's silence.
        clearTimeout(timer);
        let rest = value as Uint8Array<ArrayBuffer>;
        while (rest.length) {
          const take = rest.subarray(0, part.length - filled);
          part.set(take, filled);
          filled += take.length;
          pos += take.length;
          rest = rest.subarray(take.length);
          if (filled === part.length) {
            const key = partKey(url, Math.ceil(pos / PART_BYTES) - 1, f);
            await cache
              .put(key, new Response(part, { headers: { "content-length": String(part.length) } }))
              // No room: the model still loads, it just isn't kept.
              .catch((e) => console.warn(`model part not kept: ${e}`));
            part = new Uint8Array(Math.min(PART_BYTES, f.size - pos));
            filled = 0;
          }
          yield take;
        }
      }
      if (pos < f.size) throw new Error("connection closed early");
    } catch (e) {
      if (e instanceof Changed || ++tries >= MAX_TRIES) throw e;
      await wait(Math.min(20_000, 500 * 2 ** tries));
    } finally {
      clearTimeout(timer);
      ctrl.abort();
    }
  }
}

/** A cache for Transformers.js (env.customCache): weights come from their
 *  parts and the network, anything else from `open()`'s cache as before. */
export function partsCache(
  open: () => Promise<PartCache>,
  {
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    onProgress,
  }: {
    wait?: (ms: number) => Promise<void>;
    onProgress?: (url: string, loaded: number, total: number) => void;
  } = {},
) {
  const infos = new Map<string, Promise<FileInfo | null>>();

  async function lookUp(cache: PartCache, url: string): Promise<FileInfo | null> {
    const keys = (await cache.keys()).map((r) => r.url).filter((u) => u.startsWith(`${url}?`));
    const stored = storedFiles(keys).get(url);
    // All there: no request, so it also loads offline.
    if (stored && stored.have === stored.size) return stored;
    let res: Response | null = null;
    for (let i = 1; i <= 3 && !res?.ok; i++) {
      if (i > 1) await wait(500 * 2 ** i);
      res = await fetch(url, {
        headers: { Range: "bytes=0-0" },
        cache: "no-store",
        signal: AbortSignal.timeout(STALL_MS),
      }).catch(() => null);
      void res?.body?.cancel().catch(() => {});
    }
    // No answer: go on from what we have (each request checks the version).
    if (!res?.ok) return stored ?? null;
    const size = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1]);
    // No ranges here: Transformers.js downloads it its own way.
    if (res.status !== 206 || !size) return null;
    const f = { size, etag: cleanTag(res.headers.get("etag")) };
    // Parts of an older version are only taking room.
    for (const k of keys) if (!k.endsWith(`.${f.size}.${f.etag}`)) await cache.delete(k);
    return f;
  }

  return {
    async match(key: string): Promise<Response | undefined> {
      const cache = await open();
      const whole = await cache.match(key);
      if (whole || !WEIGHTS.test(key)) return whole;
      let info = infos.get(key);
      if (!info) {
        info = lookUp(cache, key);
        infos.set(key, info);
        // Asked again at the next load: the file may have changed, or the
        // network be back.
        const forget = () => infos.delete(key);
        info.then((f) => !f && forget(), forget);
      }
      const f = await info;
      if (!f) return undefined;
      const bytes = fileBytes(cache, key, f, wait);
      let loaded = 0;
      const body = new ReadableStream<Uint8Array>(
        {
          async pull(c) {
            try {
              const { done, value } = await bytes.next();
              if (done) c.close();
              else {
                loaded += value.length;
                onProgress?.(key, loaded, f.size);
                c.enqueue(value);
              }
            } catch (e) {
              infos.delete(key);
              c.error(e);
            }
          },
          async cancel() {
            await bytes.return(undefined);
          },
        },
        // Nothing is read until asked: a Response is also made just to know
        // the file's size.
        { highWaterMark: 0 },
      );
      return new Response(body, { headers: { "content-length": String(f.size) } });
    },
    async put(key: string, res: Response): Promise<void> {
      await (await open()).put(key, res);
    },
  };
}
