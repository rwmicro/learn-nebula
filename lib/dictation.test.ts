import { describe, expect, it } from "vitest";
import {
  check,
  checkPieces,
  clipsOf,
  dictationLangOfPath,
  draw,
  isPhrase,
  parsePrefs,
  piecesFor,
  pool,
  type DictationLang,
  type Sound,
} from "./dictation";

const table = (head: string, ...rows: string[]) =>
  [`| ${head} |`, `|${head.split("|").map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r} |`)].join("\n");
const c = (t: string, f = "x") => `![${t}](audio/${f}.mp3)`;
const got = (md: string, lang: DictationLang) => clipsOf(md, lang).map((x) => [x.t, x.s, x.r].filter((v) => v !== undefined));

describe("dictationLangOfPath", () => {
  it("knows a language and a dialect one folder deeper", () => {
    const base = "Social Sciences/Languages - Dialects";
    expect(dictationLangOfPath(`${base}/Italien/02/Salutations.md`)).toBe("it");
    expect(dictationLangOfPath(`${base}/Arabe/Libanais/x.md`)).toBe("lb");
    expect(dictationLangOfPath(`${base}/Hakka-Khek/x.md`)).toBeNull();
    expect(dictationLangOfPath("Applied Sciences/x.md")).toBeNull();
  });
});

describe("clipsOf", () => {
  it("reads the meaning beside the word, before or after it", () => {
    expect(got(table("Italien | Sens", `${c("A domani")} | À demain`), "it")).toEqual([["A domani", "À demain"]]);
    expect(got(table("Français | Turc", `Bonjour | ${c("Merhaba")}`), "tr")).toEqual([["Merhaba", "Bonjour"]]);
  });
  it("pairs the columns of a double table", () => {
    expect(got(table("Italien | Sens | Italien | Sens", `${c("rosso")} | rouge | ${c("verde")} | vert`), "it")).toEqual([
      ["rosso", "rouge"],
      ["verde", "vert"],
    ]);
    expect(got(table("FR | Turc | FR | Turc", `0 | ${c("Sıfır")} | 10 | ${c("On")}`), "tr")).toEqual([
      ["Sıfır", "0"],
      ["On", "10"],
    ]);
  });
  it("pairs alternatives, and gives the whole meaning when it can't", () => {
    expect(got(table("Italien | Sens", `${c("Sì.")} / ${c("No.")} | Oui. / Non.`), "it")).toEqual([
      ["Sì.", "Oui."],
      ["No.", "Non."],
    ]);
    expect(got(table("Sambas | Français", `${c("kamek")} / ${c("aku")} / ${c("kole")} | je / moi`), "sbs")[0]).toEqual(["kamek", "je / moi"]);
  });
  it("keeps the transcription of another alphabet", () => {
    expect(got(table("Caractères | Pinyin | Sens", `${c("星期一")} / ${c("周一")} | xīngqī yī / zhōu yī | Lundi`), "zh")).toEqual([
      ["星期一", "Lundi", "xīngqī yī"],
      ["周一", "Lundi", "zhōu yī"],
    ]);
    expect(got(table("Français | Passé (huwe) | Présent (ana)", `Aller | ${c("راح")} (rā7) | ${c("بروح")} (brū7)`), "lb")).toEqual([
      ["راح", "Aller · passé", "rā7"],
      ["بروح", "Aller · présent", "brū7"],
    ]);
  });
  it("leaves out what the row doesn't explain", () => {
    // A contrary with no meaning of its own, a root spelt in letters, a blank to fill in.
    expect(got(table("Tamoul | Translittération | Français | Contraire", `${c("பெரிய")} | periya | Grand | ${c("சிறிய")} (ciṟiya, petit)`), "ta")).toEqual([
      ["பெரிய", "Grand", "periya"],
    ]);
    expect(got(table("Français | Racine", `Écrire | ${c("ك")}-${c("ت")}-${c("ب")}`), "ar")).toEqual([]);
    expect(got(table("Français | Sambas", `Je m'appelle... | ${c("Namek aku ...")}`), "sbs")).toEqual([]);
    expect(got(`Texte ${c("Ciao")} hors tableau`, "it")).toEqual([]);
    // The note swapped its two columns.
    expect(got(table("Français | Malais", `Dia makan nasi. | ${c("Il mange du riz.")}`), "ms")).toEqual([]);
  });
});

describe("check", () => {
  const say = (typed: string, t: string, lang: DictationLang = "it", r = "") => check(typed, { t, r }, lang);
  it("ignores capitals and punctuation", () => {
    expect(say("dov'e il bagno", "Dov'è il bagno?").verdict).toBe("accent");
    expect(say("DOV’È IL BAGNO", "Dov'è il bagno?").verdict).toBe("ok");
  });
  it("accepts a missing accent and names it", () => {
    expect(say("perche", "Perché")).toMatchObject({ verdict: "accent", letter: ["é", "e"] });
    expect(say("strasse", "Straße", "de").verdict).toBe("accent");
    expect(say("kirmizi", "Kırmızı", "tr")).toMatchObject({ verdict: "accent", letter: ["ı", "i"] });
    expect(say("INGILIZCE", "İngilizce", "tr").verdict).toBe("accent");
    expect(say("şi", "și", "ro").verdict).toBe("ok");
  });
  it("accepts glued words and says so", () => {
    expect(say("buona notte", "Buonanotte").verdict).toBe("space");
  });
  it("marks what differs", () => {
    const x = say("A dimani", "A domani");
    expect(x.verdict).toBe("ko");
    expect(x.mine).toEqual([{ text: "A d", ok: true }, { text: "i", ok: false }, { text: "mani", ok: true }]);
    expect(x.right).toEqual([{ text: "A d", ok: true }, { text: "o", ok: false }, { text: "mani", ok: true }]);
    expect(say("", "Ciao").verdict).toBe("ko");
  });
  it("takes the characters or the pinyin, tones aside", () => {
    expect(say("谢谢", "谢谢", "zh", "xièxie").verdict).toBe("ok");
    expect(say("xiexie", "谢谢", "zh", "xièxie")).toMatchObject({ verdict: "accent", reading: true });
    expect(say("ham thim", "हम थीं", "hi", "ham the / ham thīṁ").verdict).toBe("accent");
    expect(say("sayyidati", "سَيِّداتي", "ar", "sayyidātī").verdict).toBe("accent");
  });
  it("ignores harakat, never a Hindi vowel sign", () => {
    expect(say("كتب", "كَتَبَ", "ar").verdict).toBe("ok");
    expect(say("का", "की", "hi").verdict).toBe("ko");
  });
});

describe("pieces", () => {
  it("cuts a word in letters and a sentence in words, with two intruders", () => {
    const p = piecesFor("谢谢", ["你好吗"], "zh", () => 0);
    expect(p).toHaveLength(4);
    expect(p.filter((x) => x === "谢")).toHaveLength(2);
    const w = piecesFor("मैं घर जा रहा हूँ अभी अब", ["नमस्ते दोस्त आप कैसे हैं आज यहाँ पर"], "hi", () => 0);
    expect(w).toContain("घर");
  });
  it("compares them without the spaces", () => {
    expect(checkPieces([..."بابكبير"], { t: "باب كبير" }, "lb").verdict).toBe("ok");
    expect(checkPieces(["谢"], { t: "谢谢" }, "zh").verdict).toBe("ko");
  });
});

describe("a session", () => {
  const s = (t: string, note = 0): Sound => ({ t, s: "x", r: "", src: `/${t}.mp3`, notes: [note] });
  const words = Array.from({ length: 12 }, (_, i) => s(`parola${i}`));
  const phrases = Array.from({ length: 12 }, (_, i) => s(`una frase numero${i}`, 1));
  it("tells a sentence from a word", () => {
    expect(isPhrase("Di niente.", "it")).toBe(false);
    expect(isPhrase("Dov'è il bagno?", "it")).toBe(true);
    expect(isPhrase("吃了吗", "zh")).toBe(false);
    expect(isPhrase("我预订了房间", "zh")).toBe(true);
  });
  it("filters by kind and by note", () => {
    expect(pool([...words, ...phrases], "it", "phrases", null)).toHaveLength(12);
    expect(pool([...words, ...phrases], "it", "deux", new Set([1]))).toEqual(phrases);
  });
  it("draws ten, in turn, unheard ones first", () => {
    const out = draw([...words, ...phrases], "it", "deux", new Set());
    expect(out.map((x) => isPhrase(x.t, "it"))).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1].map(Boolean));
    const heard = new Set(words.slice(0, 4).map((x) => x.src));
    expect(draw(words, "it", "mots", heard, Math.random, 8).some((x) => heard.has(x.src))).toBe(false);
    expect(draw(words.slice(0, 3), "it", "deux", new Set())).toHaveLength(3);
  });
  it("survives junk in storage", () => {
    expect(parsePrefs("{")).toEqual({ seen: [] });
    expect(parsePrefs('{"lang":"xx","kind":"mots","seen":[1,"a"]}')).toEqual({ kind: "mots", seen: ["a"] });
  });
});
