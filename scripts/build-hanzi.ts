// Copies the strokes of the vault's Chinese characters to public/hanzi/, one
// file per character named by its code point ("6c34.json" for 水), fetched one
// by one by /ecrire/ (components/play/HanziPractice.tsx). About 900 files of
// 2.5 KB out of the 9,500 of hanzi-writer-data, copied as they are: that data
// (Make Me a Hanzi) is under the Arphic Public License, whose text must go
// with every copy. Git-ignored; regenerated on predev/build.
import fs from "node:fs";
import path from "node:path";
import { HANZI_LANGS, strokesFile } from "../lib/hanzi";
import { STROKES_DIR, getHanziIndex } from "../lib/node/hanzi";

const OUT = path.join(process.cwd(), "public", "hanzi");
const LICENSE = "ARPHICPL.TXT";

const index = getHanziIndex();
const chars = new Set(HANZI_LANGS.flatMap((l) => [...index[l].c]));
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(path.join(STROKES_DIR, LICENSE), path.join(OUT, LICENSE));
for (const c of chars) fs.copyFileSync(path.join(STROKES_DIR, `${c}.json`), path.join(OUT, strokesFile(c)));
const missing = [...new Set(HANZI_LANGS.flatMap((l) => [...index[l].missing]))].join("");
console.log(`hanzi: ${chars.size} characters -> public/hanzi/${missing ? ` (no strokes for ${missing})` : ""}`);
