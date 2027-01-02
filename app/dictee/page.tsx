import type { Metadata } from "next";
import { Dictation, type LangOffer } from "@/components/play/Dictation";
import { AppBack } from "@/components/layout/AppBack";
import { DICTATION_LANGS, LANG_INFO } from "@/lib/dictation";
import { dictationSrc, getDictationIndex } from "@/lib/node/dictation";
import { slugifyPath } from "@/lib/node/content";
import { SITE_TITLE } from "@/lib/site";
import { pageMetadata } from "@/lib/node/seo";
import "@/assets/css/dictee-bird.css";
import "@/assets/css/dictee.css";

// Writing what one hears, from the clips of the language notes
// (components/play/Dictation.tsx). The page ships the counts; the sounds of
// the language chosen come from /dictee-sons/<lang>.json.
export const metadata: Metadata = pageMetadata({
  title: `Dictée · ${SITE_TITLE}`,
  description: "Écoute un mot ou une phrase des notes de langue, écris-le, et vois où ça diffère.",
  path: "/dictee/",
});

export default function DicteePage() {
  const index = getDictationIndex();
  const langs: LangOffer[] = DICTATION_LANGS.filter((id) => index[id].sounds.length).map((id) => ({
    id,
    count: index[id].sounds.length,
    src: dictationSrc(id),
    prefix: slugifyPath(`Social Sciences/Languages - Dialects/${LANG_INFO[id].folder}`),
  }));
  return (
    <main id="main" className="dictee dc">
      <AppBack href="/cartes/entrainer/" labelKey="practice.title" />
      <Dictation langs={langs} />
    </main>
  );
}
