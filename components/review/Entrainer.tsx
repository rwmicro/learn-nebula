"use client";

import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { dayKey } from "@/lib/srs";
import { isStarted, loadDeckProgress, storageOk } from "@/lib/client/review-item";
import { countSaved, loadAllNoteDecks } from "@/lib/note-quiz";
import { FRAGILE_LAPSES, practicePick, type PracticeMode } from "@/lib/practice";
import { BIRD } from "@/lib/dictation-art";
import { AppBack } from "@/components/layout/AppBack";

// /cartes/entrainer/ — "S'entraîner": four extra sessions over what the
// reader has already studied (lib/practice.ts), each a tile with how much it
// holds. Counts from this browser's storage, after hydration. Shares
// defis.css (same narrow column, same cards).

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const TILES: { mode: PracticeMode; tone: string; icon: React.ReactNode }[] = [
  { mode: "erreurs", tone: "societe", icon: svg(<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />) },
  {
    mode: "fragiles",
    tone: "pensee",
    icon: svg(
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1.5" />
      </>,
    ),
  },
  {
    mode: "ecoute",
    tone: "sciences",
    icon: svg(
      <>
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
      </>,
    ),
  },
  {
    mode: "melange",
    tone: "langues",
    icon: svg(<path d="M4 7h4l8 10h4M4 17h4l2.5-3.1M13.5 10.1 16 7h4M18 4l3 3-3 3M18 14l3 3-3 3" />),
  },
  {
    mode: "eclair",
    tone: "vivant",
    icon: svg(
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01" />
      </>,
    ),
  },
];

export function Entrainer({ decks }: { decks: { slug: string; langues: boolean }[] }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [n, setN] = useState<Record<PracticeMode, number> | null>(null);

  useEffect(() => {
    if (!storageOk()) return;
    const today = dayKey();
    const c: Record<PracticeMode, number> = { erreurs: 0, fragiles: 0, ecoute: 0, eclair: 0, melange: 0, "mains-libres": 0 };
    for (const d of decks) {
      const p = loadDeckProgress(d.slug);
      if (!isStarted(p)) continue;
      for (const st of Object.values(p.cards)) {
        if (practicePick("erreurs", st, today)) c.erreurs++;
        if (practicePick("fragiles", st, today)) c.fragiles++;
        if (practicePick("melange", st, today)) c.melange++;
      }
      if (d.langues) c.ecoute++;
    }
    const notes = loadAllNoteDecks(localStorage);
    for (const nd of Object.values(notes))
      for (const id of Object.keys(nd.items)) {
        if (practicePick("erreurs", nd.cards[id], today)) c.erreurs++;
        if (practicePick("fragiles", nd.cards[id], today)) c.fragiles++;
      }
    c.eclair = countSaved(notes);
    c.melange += c.eclair;
    setN(c);
  }, [decks]);

  const sub = (m: PracticeMode) => {
    if (!n) return tr(`practice.${m}Sub`, { n: FRAGILE_LAPSES });
    if (m === "erreurs") return tr("practice.erreursN", { n: n.erreurs });
    if (m === "fragiles") return n.fragiles ? tr("practice.fragilesN", { n: n.fragiles }) : tr("practice.fragilesSub", { n: FRAGILE_LAPSES });
    if (m === "ecoute") return tr("practice.ecouteSub");
    if (m === "melange") return tr("practice.melangeN", { n: n.melange });
    return tr("practice.eclairN", { n: n.eclair });
  };
  const empty = (m: PracticeMode) => !!n && (m === "ecoute" ? n.ecoute === 0 : n[m] === 0);

  return (
    <main className="defis entrainer" data-pagefind-ignore>
      <AppBack href="/cartes/" labelKey="tabbar.review" />
      <a className="old-back entrainer-back" href="/cartes/">
        ← {tr("tabbar.review")}
      </a>
      <h1 className="page-title defis-title">{tr("practice.title")}</h1>
      <p className="entrainer-lede">{tr("practice.lede")}</p>
      <ul className="entrainer-tiles">
        {TILES.map(({ mode, tone, icon }) => (
          <li key={mode} data-family={tone} className={empty(mode) ? "is-empty" : undefined}>
            <a href={`/cartes/entrainer/${mode}/`}>
              <span className="defi-ico">{icon}</span>
              <b>{tr(`practice.${mode}`)}</b>
              <small>{sub(mode)}</small>
            </a>
          </li>
        ))}
        {/* Not a pick of studied cards: its own page (app/dictee/). */}
        <li className="dc-tile dc-sing">
          <a href="/dictee/">
            <span className="defi-ico">
              {svg(
                <>
                  <path d="M3 12h1.5M7 8v8M10.5 5v14M14 9v6" />
                  <path d="m13.5 20.5.6-2.6 5.3-5.3a1.4 1.4 0 0 1 2 2l-5.3 5.3z" />
                </>,
              )}
            </span>
            <b>{tr("dictee.title")}</b>
            <small>{tr("dictee.tileSub")}</small>
            <span className="dc-tile-bird" dangerouslySetInnerHTML={{ __html: BIRD }} />
          </a>
        </li>
      </ul>
      <a className="entrainer-hf" href="/cartes/entrainer/mains-libres/">
        {svg(<path d="M4 15v-2a8 8 0 0 1 16 0v2M4 15h3v5H5.5A1.5 1.5 0 0 1 4 18.5V15ZM20 15h-3v5h1.5a1.5 1.5 0 0 0 1.5-1.5V15Z" />)}
        <span>
          <b>{tr("practice.mains-libres")}</b>
          <small>{tr("practice.mains-libresSub")}</small>
        </span>
      </a>
      <p className="defis-note">{tr("practice.note")}</p>
    </main>
  );
}
