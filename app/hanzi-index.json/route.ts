// /hanzi-index.json — the Chinese characters of the Mandarin, Teochew and
// Hakka notes, with the word, reading, meaning and clip the notes give for
// each (lib/node/hanzi.ts). Emitted once at build; /ecrire/ asks for
// ?v=<content hash>. ~110 KB, too much to inline in the page.
import { hanziIndexJson } from "@/lib/node/hanzi";

export const dynamic = "force-static";

export async function GET() {
  return new Response(hanziIndexJson(), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
