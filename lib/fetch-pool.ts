/**
 * `job` over several items, a few at a time: the host answers a burst of
 * parallel requests with 429 (Too Many Requests), and a "Tout réviser" that
 * fetched every deck at once lost one at random
 * (components/home/TodayReview.tsx). Same cure as the palette's Pagefind
 * fragments (public/js/palette.js). Resolves with one entry per item, null
 * where the job failed; it does its own retries (lib/deck-parts.ts).
 */
export async function mapPool<T, R>(
  items: readonly T[],
  job: (item: T) => Promise<R>,
  onEach?: (done: number) => void,
  concurrency = 3,
): Promise<(R | null)[]> {
  const out: (R | null)[] = items.map(() => null);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await job(items[i]);
      } catch {
        /* left null: the caller names it */
      }
      onEach?.(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return out;
}
