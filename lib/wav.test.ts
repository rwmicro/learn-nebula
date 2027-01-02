import { describe, expect, it } from "vitest";
import { encodeWav, joinPcm, silentWav } from "./wav";

describe("encodeWav", () => {
  it("writes a 16-bit mono header and clamps the samples", () => {
    const w = encodeWav(Float32Array.of(0, 1, -2), 22050);
    const v = new DataView(w.buffer);
    expect(new TextDecoder().decode(w.subarray(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(w.subarray(8, 16))).toBe("WAVEfmt ");
    expect(v.getUint32(4, true)).toBe(w.length - 8);
    expect(v.getUint32(24, true)).toBe(22050);
    expect(v.getUint32(40, true)).toBe(6);
    expect([0, 1, 2].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32767]);
  });
});

describe("silentWav", () => {
  it("lasts what it is asked", () => {
    const w = silentWav(5000);
    const v = new DataView(w.buffer);
    expect(v.getUint32(40, true) / v.getUint32(28, true)).toBe(5);
    expect(w.subarray(44).every((b) => b === 0)).toBe(true);
  });
});

describe("joinPcm", () => {
  it("leaves a breath between the pieces, none after the last", () => {
    const out = joinPcm([Float32Array.of(1, 1), Float32Array.of(1)], 10, 0.2);
    expect([...out]).toEqual([1, 1, 0, 0, 1]);
  });
});
