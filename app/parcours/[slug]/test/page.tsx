import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getReadingPaths } from "@/lib/node/content";
import { mayHaveExam, pathExam } from "@/lib/node/path-extras";
import { PathExam } from "@/components/paths/PathExam";
import { AppBack } from "@/components/layout/AppBack";
import { shortNoteTitles } from "@/lib/path-titles";
import { pathFamily } from "@/lib/path-family";
import { SITE_TITLE } from "@/lib/site";
import { i18nProps, pathName, pathNameProps, t } from "@/lib/i18n";
import "@/assets/css/path-exam.css";

// /parcours/<slug>/test/: the path's final test (lib/path-exam.ts). Only the
// paths with enough questions have the page, and the links to it.

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  const open = getReadingPaths()
    .filter(mayHaveExam)
    .map((p) => ({ slug: p.slug }));
  // `output: "export"` refuses a dynamic route with no params.
  return open.length ? open : [{ slug: "_" }];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const p = getReadingPaths().find((x) => x.slug === slug);
  return {
    title: `Test final · ${p?.name ?? "Parcours"} · ${SITE_TITLE}`,
    robots: { index: false, follow: true },
  };
}

export default async function Page({ params }: Params) {
  const { slug } = await params;
  const path = getReadingPaths().find((x) => x.slug === slug);
  const items = path ? await pathExam(path) : [];
  if (!path || !items.length) notFound();
  const family = pathFamily(path.discipline);
  const short = shortNoteTitles(path.name, path.notes);
  const notes = path.notes.map((n) => ({ slug: n.slug, title: short.get(n.slug) ?? n.title, href: n.href }));
  const math = items.some((i) => /class="katex/.test(i.q + i.a + (i.choices ?? []).map((c) => c.t).join("")));
  return (
    <main id="main" className="pexam" data-family={family ?? undefined} data-pagefind-ignore>
      {math && <link rel="stylesheet" href="/katex/katex.min.css" />}
      <AppBack href={`/parcours/${slug}/`} labelKey="pathExam.back" />
      <a className="old-back pexam-back" href={`/parcours/${slug}/`}>
        ← <span {...i18nProps("pathExam.back")}>{t("pathExam.back")}</span>
      </a>
      <p className="pexam-kicker" {...i18nProps("pathExam.title")}>
        {t("pathExam.title")}
      </p>
      <h1 className="page-title pexam-title" {...pathNameProps(path)}>
        {pathName(path)}
      </h1>
      <PathExam path={{ slug, name: path.name, family }} notes={notes} items={items} />
    </main>
  );
}
