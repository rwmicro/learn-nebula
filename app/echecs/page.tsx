import type { Metadata } from "next";
import { ChessHub } from "@/components/play/ChessHub";
import { getAllPosts } from "@/lib/node/content";
import { CHESS_NOTES, type ChessTopic } from "@/lib/chess-play";
import { t } from "@/lib/i18n";
import { openingShares } from "@/lib/node/chess-shares";
import { SITE_TITLE } from "@/lib/site";
import { pageMetadata } from "@/lib/node/seo";
import "@/assets/css/echecs.css";
import "@/assets/css/echecs-games.css";
import { PageHeader } from "@/components/ui/PageHeader";

// A game against Stockfish, the reader's Elo and a review that points each
// mistake to a chess note of the vault; tactical problems and openings to train
// on; a game with a friend. Only the notes that exist at build
// are linked, so a renamed note drops its link rather than a 404.
export const metadata: Metadata = pageMetadata({
  title: `Échecs : jouer et s’entraîner · ${SITE_TITLE}`,
  description: "Une partie contre Stockfish à ton niveau, la revue de tes erreurs avec la note qui en parle, tes ouvertures, des problèmes chaque jour, et une partie avec un ami.",
  path: "/echecs/",
});

export default function EchecsPage() {
  const posts = new Map(getAllPosts().map((d) => [d.slug, d.frontmatter.title]));
  const notes: Partial<Record<ChessTopic, { href: string; title: string }>> = {};
  for (const [topic, slug] of Object.entries(CHESS_NOTES) as [ChessTopic, string][]) {
    const title = posts.get(slug);
    if (title) notes[topic] = { href: `/posts/${slug}/`, title };
  }
  return (
    <main id="main" className="echecs">
      <PageHeader
        name="echecs"
        back={{ href: "/", labelKey: "tabbar.home" }}
        title={t("chess.title")}
        titleProps={{ "data-i18n": "chess.title" }}
      />
      <ChessHub notes={notes} shares={openingShares()} />
    </main>
  );
}
