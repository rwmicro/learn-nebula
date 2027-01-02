import { describe, expect, it } from "vitest";
import { mapPool } from "./fetch-pool";

describe("mapPool", () => {
  it("keeps the order, runs a few at a time, and tells how far it is", async () => {
    let running = 0;
    let most = 0;
    const seen: number[] = [];
    const out = await mapPool(
      ["a", "b", "c", "d", "e"],
      async (x) => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, 2));
        running--;
        return x.toUpperCase();
      },
      (n) => seen.push(n),
      2,
    );
    expect(out).toEqual(["A", "B", "C", "D", "E"]);
    expect(most).toBe(2);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });

  it("leaves null where a job fails, and goes on", async () => {
    expect(await mapPool([1, 2, 3], async (n) => (n === 2 ? Promise.reject(new Error("down")) : n))).toEqual([1, null, 3]);
  });
});
