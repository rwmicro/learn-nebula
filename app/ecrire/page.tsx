import type { Metadata } from "next";
import { preload } from "react-dom";
import { HanziPractice } from "@/components/play/HanziPractice";
import { HANZI_LANGS, type HanziLang } from "@/lib/hanzi";
import { getHanziIndex, hanziIndexVersion } from "@/lib/node/hanzi";
import { t } from "@/lib/i18n";
import { SITE_TITLE } from "@/lib/site";
import { pageMetadata } from "@/lib/node/seo";
import "@/assets/css/ecrire.css";
import { PageHeader } from "@/components/ui/PageHeader";

// Writing the Chinese characters of the Mandarin, Teochew and Hakka notes by
// hand, stroke by stroke (components/play/HanziPractice.tsx). The page ships
// the counts only; the words come from /hanzi-index.json and the strokes, one
// character at a time, from /hanzi/.
export const metadata: Metadata = pageMetadata({
  title: `Écrire les caractères chinois · ${SITE_TITLE}`,
  description:
    "Trace au doigt les caractères des notes de mandarin, de teochew et de hakka, trait par trait, dans le bon ordre.",
  path: "/ecrire/",
});

export default function EcrirePage() {
  const index = getHanziIndex();
  const counts = Object.fromEntries(HANZI_LANGS.map((l) => [l, [...index[l].c].length])) as Record<HanziLang, number>;
  const src = `/hanzi-index.json?v=${hanziIndexVersion()}`;
  preload(src, { as: "fetch", crossOrigin: "anonymous" });
  return (
    <main id="main" className="ecrire">
      <PageHeader
        name="ecrire"
        back={{ href: "/notes/", labelKey: "tabbar.notes" }}
        title={t("ecrire.title")}
        titleProps={{ "data-i18n": "ecrire.title" }}
        intro={t("ecrire.intro")}
        introProps={{ "data-i18n": "ecrire.intro" }}
      />
      <HanziPractice counts={counts} src={src} />
    </main>
  );
}
