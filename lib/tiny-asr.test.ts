import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PARTNER_DATA, PARTNER_LANGS } from "./partner-scenes";
import { EARS_WASM, earsModel, joinWords, loudness, padded } from "./tiny-asr";

describe("TinyASR", () => {
  it("has a model for every language of /parler/, from its recognition tag", () => {
    for (const l of PARTNER_LANGS) expect(earsModel(PARTNER_DATA[l].tag), l).not.toBeNull();
    expect(earsModel("jv-ID")).toBeNull();
    expect(earsModel("constructor")).toBeNull();
  });

  it("serves the two builds it names", () => {
    for (const p of Object.values(EARS_WASM)) expect(existsSync(`public${p}`), p).toBe(true);
  });

  it("joins words, and Chinese characters without spaces", () => {
    expect(joinWords([{ text: "Selamat" }, { text: "pagi." }])).toBe("Selamat pagi.");
    expect(joinWords([{ text: "你" }, { text: "好", join: true }, { text: "。", join: true }])).toBe("你好。");
    expect(joinWords([])).toBe("");
  });

  it("surrounds the recording with quiet, and keeps it intact", () => {
    const out = padded(new Float32Array([0.5, -0.5]), 10);
    expect(out.length).toBe(12);
    expect([...out.slice(5, 7)]).toEqual([0.5, -0.5]);
    expect(Math.max(...out.slice(0, 5).map(Math.abs))).toBeLessThan(0.001);
  });

  it("measures a voice between silence and full", () => {
    expect(loudness(new Float32Array(100))).toBe(0);
    expect(loudness(new Float32Array(0))).toBe(0);
    const voice = loudness(new Float32Array(100).fill(0.05));
    expect(voice).toBeGreaterThan(0.4);
    expect(voice).toBeLessThan(0.9);
    expect(loudness(new Float32Array(100).fill(0.9))).toBe(1);
  });
});
