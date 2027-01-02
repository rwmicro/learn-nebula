import type { Metadata } from "next";
import { Terminal } from "@/components/play/Terminal";
import { PageHeader } from "@/components/ui/PageHeader";
import { t } from "@/lib/i18n";
import { getAllPosts } from "@/lib/node/content";
import { pageMetadata } from "@/lib/node/seo";
import { MISSIONS } from "@/lib/shell-missions";
import { SITE_TITLE } from "@/lib/site";
import "@/assets/css/terminal.css";

// LFCS missions in a simulated Linux shell (components/play/Terminal.tsx),
// each beside the note it practises. Only the notes that exist at build are
// linked, so a renamed note drops its link rather than a 404.
export const metadata: Metadata = pageMetadata({
  title: `Terminal Linux d'entraînement · ${SITE_TITLE}`,
  description:
    "Des missions LFCS dans un shell simulé : fichiers, liens, permissions, ACL et find, avec vérification du résultat.",
  path: "/terminal/",
});

export default function TerminalPage() {
  const posts = getAllPosts();
  const notes: Record<string, { href: string; title: string }> = {};
  for (const m of MISSIONS) {
    const d = posts.find((p) => p.slug.endsWith(m.note));
    if (d) notes[m.id] = { href: `/posts/${d.slug}/`, title: d.frontmatter.title };
  }
  return (
    <main id="main" className="terminal">
      <PageHeader
        name="terminal"
        back={{ href: "/notes/", labelKey: "tabbar.notes" }}
        title={t("terminal.title")}
        titleProps={{ "data-i18n": "terminal.title" }}
        intro={t("terminal.intro")}
        introProps={{ "data-i18n": "terminal.intro" }}
      />
      <Terminal notes={notes} />
    </main>
  );
}
