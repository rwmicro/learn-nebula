import type { Metadata } from "next";
import { preload } from "react-dom";
import { getAllPosts, getPost, getReadingPaths, INDEX_NOTE } from "@/lib/node/content";
import { ParcoursIndex, namedLevels } from "@/components/paths/Parcours";
import { ParcoursDesk } from "@/components/paths/ParcoursDesk";
import type { HeroLevels } from "@/components/paths/ParcoursDeskHero";
import { pathExtras, type PathExtras } from "@/lib/node/path-extras";
import { homeDataVersion } from "@/lib/node/home-data";
import { SITE_TITLE } from "@/lib/site";
import { pageMetadata } from "@/lib/node/seo";
import "@/assets/css/themes.css";
import "@/assets/css/parcours.css";
import "@/assets/css/parcours-desk.css";
import "@/assets/css/path-now.css";

export const metadata: Metadata = pageMetadata({
  title: `Parcours de lecture · ${SITE_TITLE}`,
  description: "Des suites de notes du jardin à lire dans l’ordre de leurs prérequis.",
  path: "/parcours/",
});

export default async function ParcoursIndexPage() {
  const paths = getReadingPaths();
  const extras: Record<string, PathExtras> = {};
  for (const p of paths) extras[p.slug] = await pathExtras(p);
  // The hero's "levels fading": each path's levels, as positions.
  const levels: HeroLevels = {};
  for (const p of paths)
    levels[p.slug] = namedLevels(p, (slug) => getPost(slug).frontmatter.title).map((l) => [l.n, l.name, l.from, l.to]);
  const noteCount = getAllPosts().filter((d) => d.rawPath !== INDEX_NOTE).length;
  // The desktop page finds the path in progress in it: fetched from <head>, as
  // on the home, rather than once React has hydrated. Phones don't use it.
  preload(`/home-data.json?v=${homeDataVersion()}`, { as: "fetch", crossOrigin: "anonymous", media: "(min-width: 1024px)" });
  return (
    <ParcoursIndex
      paths={paths}
      extras={extras}
      desk={<ParcoursDesk paths={paths} extras={extras} levels={levels} noteCount={noteCount} dataVersion={homeDataVersion()} />}
    />
  );
}
