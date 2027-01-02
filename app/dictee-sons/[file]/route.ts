// /dictee-sons/<lang>.json — the clips of a language's notes with their text,
// meaning and transcription (lib/node/dictation.ts). One file per language,
// emitted at build; /dictee/ asks for ?v=<content hash>.
import { DICTATION_LANGS, isDictationLang } from "@/lib/dictation";
import { dictationJson } from "@/lib/node/dictation";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return DICTATION_LANGS.map((l) => ({ file: `${l}.json` }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const lang = (await params).file.replace(/\.json$/, "");
  if (!isDictationLang(lang)) return new Response(null, { status: 404 });
  return new Response(dictationJson(lang), { headers: { "content-type": "application/json; charset=utf-8" } });
}
