// TinyASR in a Web Worker: what the reader says to /parler/'s partner becomes
// text on the device. Bundled as an ES module by scripts/bundle-js.mjs into
// device-ears.worker.js (git-ignored) and driven by lib/client/device-ears.ts.
//
// The library is a small WebAssembly file of our own (public/ears/); the
// speech model of the language comes from Hugging Face once and stays in
// Cache Storage ("device-ears"). One model in memory at a time (~120 MB).
//
// Messages in:  {type: "load", id, file}
//               {type: "hear", id, file, code, pcm}   16 kHz mono Float32Array
// Messages out: {type: "progress", id, loaded, total}
//               {type: "ready", id} | {type: "text", id, text}
//               {type: "error", id, message}
import { EARS_VAD_URL, EARS_WASM, earsModelUrl, joinWords } from "../../lib/tiny-asr.ts";

const CACHE_NAME = "device-ears";
/** Beam width of the pass: 4 is the library's best, ~15% slower than 1. */
const BEAM = 4;

let x = null; // the library's exports
let vad = null;
let current = { file: "", ptr: 0 };

const mem = () => new Uint8Array(x.memory.buffer);

/** Copy bytes in, run `f` on their address, free them. */
function withBytes(bytes, f) {
  const p = x.tinyasr_alloc(bytes.length);
  mem().set(bytes, p);
  try {
    return f(p, bytes.length);
  } finally {
    x.tinyasr_dealloc(p, bytes.length);
  }
}
function str(p) {
  if (!p) return "";
  const m = mem();
  let e = p;
  while (m[e]) e++;
  return new TextDecoder().decode(m.slice(p, e));
}
/** Run `make(err, size)`; a null pointer throws the library's own reason. */
function orThrow(make) {
  const size = 512;
  const err = x.tinyasr_alloc(size);
  mem()[err] = 0;
  try {
    const p = make(err, size);
    if (!p) throw new Error(str(err) || "tinyasr");
    return p;
  } finally {
    x.tinyasr_dealloc(err, size);
  }
}

/** A gzipped file, from Cache Storage when it is there, unpacked. */
async function gzipped(url, onProgress) {
  let cache = null;
  let packed = null;
  try {
    cache = await caches.open(CACHE_NAME);
    packed = await (await cache.match(url))?.blob();
  } catch {
    cache = null;
  }
  if (!packed) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    const total = Number(res.headers.get("Content-Length")) || 0;
    const reader = res.body.getReader();
    const parts = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      loaded += value.length;
      onProgress?.(loaded, total);
    }
    packed = new Blob(parts);
    try {
      await cache?.put(url, new Response(packed));
    } catch {
      /* quota: it is downloaded again next time */
    }
  }
  const stream = packed.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function library() {
  if (x) return;
  const get = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} for ${url}`);
    return r.arrayBuffer();
  };
  // Safari has no relaxed SIMD: the plain build gives the same text.
  let bytes = await get(EARS_WASM.relaxed).catch(() => null);
  if (!bytes || !WebAssembly.validate(bytes)) bytes = await get(EARS_WASM.plain);
  const env = { now: () => performance.now() / 1000 };
  x = (await WebAssembly.instantiate(bytes, { env })).instance.exports;
}

async function load(file, onProgress) {
  if (current.file === file) return;
  await library();
  vad ??= await gzipped(EARS_VAD_URL);
  const model = await gzipped(earsModelUrl(file), onProgress);
  if (current.ptr) x.tinyasr_free(current.ptr);
  current = { file: "", ptr: 0 };
  const ptr = withBytes(model, (m, mn) =>
    withBytes(vad, (v, vn) => orThrow((err, n) => x.tinyasr_load(m, mn, v, vn, err, n))),
  );
  current = { file, ptr };
}

function hear(code, pcm) {
  const f = withBytes(new TextEncoder().encode(`${code}\0`), (lang) =>
    orThrow((err, n) => x.tinyasr_file_new(current.ptr, lang, BEAM, err, n)),
  );
  try {
    const words = [];
    const drain = () => {
      for (let r; (r = x.tinyasr_file_next(f)); ) words.push(...JSON.parse(str(r)));
    };
    withBytes(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), (p) =>
      x.tinyasr_file_push(f, p, pcm.length),
    );
    drain();
    x.tinyasr_file_finish(f);
    drain();
    return joinWords(words);
  } finally {
    x.tinyasr_file_free(f);
  }
}

// One message at a time: a line said while the model downloads waits for it.
let queue = Promise.resolve();
self.onmessage = (e) => {
  const m = e.data;
  queue = queue.then(async () => {
    try {
      await load(m.file, (loaded, total) =>
        self.postMessage({ type: "progress", id: m.id, loaded, total }),
      );
      if (m.type === "hear") self.postMessage({ type: "text", id: m.id, text: hear(m.code, m.pcm) });
      else self.postMessage({ type: "ready", id: m.id });
    } catch (err) {
      self.postMessage({ type: "error", id: m.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
};
