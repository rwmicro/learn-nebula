"use client";

import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { lastChoice } from "@/components/home/HomeTalk";
import { Sprout } from "@/components/ui/GrowLoader";
import { paintingForPath, paintingText } from "@/lib/paintings";
import { srcSet } from "@/lib/responsive-image";

// The phone home's "Le mot du jour" (components/home/HomeDashboard.tsx): one
// word a day in the language last practised on /parler/ (Spanish before
// that), with its clip to play and a link to the vocabulary note it comes
// from, where the pronunciation coach records the reader. The card is the
// page's one editorial block: the word set large on its language's picture
// (lib/paintings.ts, the family's tablet when the language has none). The words are
// read at build from the vault's vocabulary tables (app/page.tsx,
// lib/home-picks.ts vocabFromMarkdown), ten per language.

export interface HomeWordLang {
  id: string;
  words: {
    w: string;
    g: string;
    audio: string;
    tr?: string;
    ex?: string;
    /** The note it comes from. */
    note: string;
    href: string;
  }[];
}

/** The word of the day (one a day, in the language last practised) and its
 *  clip; shared with the desktop home (HomeDesk). Null before hydration. */
export function useWordOfDay(langs: HomeWordLang[]) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  // Chosen after hydration (the date and the stored language are the
  // browser's); the first paint keeps the slot empty.
  const [pick, setPick] = useState<{ lang: HomeWordLang; i: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const want = lastChoice()?.lang ?? "es";
    const lang = langs.find((l) => l.id === want) ?? langs.find((l) => l.id === "es") ?? langs[0];
    if (!lang) return;
    const now = new Date();
    const day = Math.floor(now.getTime() / 86_400_000 - now.getTimezoneOffset() / 1440);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the date and localStorage after hydration
    setPick({ lang, i: day % lang.words.length });
    return () => audio.current?.pause();
  }, [langs]);

  if (!pick) return null;
  const { lang } = pick;
  const word = lang.words[pick.i];
  const langName = tr(`parler.lang_${lang.id}`);
  const play = () => {
    try {
      audio.current?.pause();
      const a = new Audio(word.audio);
      audio.current = a;
      a.onended = a.onerror = () => setPlaying(false);
      setPlaying(true);
      void a.play().catch(() => setPlaying(false));
    } catch {
      setPlaying(false);
    }
  };
  return { lang, word, langName, play, playing, tr, locale };
}

export function HomeWord({ langs }: { langs: HomeWordLang[] }) {
  const w = useWordOfDay(langs);
  const wait = useLocale();
  // Its place is held until the browser's date and language are read.
  if (!w)
    return langs.length ? (
      <section className="dash-word-sec" aria-hidden="true">
        <div className="dash-row-h">
          <h2 className="dash-h">{t("dash.word", undefined, wait)}</h2>
        </div>
        <div className="dash-word-wait">
          <Sprout />
          <i className="sk" />
          <i className="sk" />
        </div>
      </section>
    ) : null;
  const { lang, word, langName, play, playing, tr, locale } = w;
  const art = paintingForPath("langues", word.href.replace(/^\/posts\//, ""));

  return (
    <section className="dash-word-sec" aria-labelledby="dash-word-h">
      <div className="dash-row-h">
        <h2 className="dash-h" id="dash-word-h">
          {tr("dash.word")}
        </h2>
        <a href={`/parler/#lang=${lang.id}`}>{langName}</a>
      </div>
      <div className="dash-word" data-family="langues">
        <picture className="dash-word-art">
          <source type="image/avif" srcSet={srcSet(art.src, "avif")} sizes="100vw" />
          <img src={`${art.src}.webp`} srcSet={srcSet(art.src, "webp")} sizes="100vw" alt="" decoding="async" loading="lazy" style={{ objectPosition: art.focus }} />
        </picture>
        <a className="dash-word-k" href={word.href}>
          {/* "Vocabulaire — Espagnol" already says the language. */}
          {langName} · {word.note.replace(/\s+[—–-]\s+[^—–-]+$/, "")}
        </a>
        <b className="dash-word-w" lang={lang.id} dir="auto">
          {word.w}
        </b>
        {word.tr && <span className="dash-word-tr">{word.tr}</span>}
        <span className="dash-word-g">{word.g}</span>
        {word.ex && (
          <p className="dash-word-ex" lang={lang.id} dir="auto">
            {word.ex}
          </p>
        )}
        <div className="dash-word-btns">
          <button type="button" className={playing ? "is-main is-playing" : "is-main"} onClick={play} aria-label={tr("dash.wordListen", { w: word.w })}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H3v6h3l5 4z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
            </svg>
            <span aria-hidden="true">{tr("dash.wordPlay")}</span>
          </button>
          <a href={word.href} aria-label={tr("dash.wordRepeat")}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </a>
        </div>
        <small className="dash-word-credit">{paintingText(art, "credit", locale)}</small>
      </div>
    </section>
  );
}
