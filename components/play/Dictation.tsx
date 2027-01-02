"use client";

import { useEffect, useMemo, useState } from "react";
import { DictationRun, questionsOf, type Question } from "@/components/play/DictationRun";
import { BIRD, HERO, KIND_ART } from "@/lib/dictation-art";
import {
  DICTATION_KEY,
  LANG_INFO,
  MAX_SEEN,
  draw,
  parsePrefs,
  pool,
  soundsOf,
  type DictationIndex,
  type DictationLang,
  type DictationPrefs,
  type Kind,
  type Sound,
} from "@/lib/dictation";
import { useClip } from "@/lib/client/use-clip";
import { useLocale } from "@/lib/client/use-locale";
import { t } from "@/lib/i18n";
import { STORAGE_KEY, parseStore } from "@/lib/reading-progress";

// /dictee/: the language, words or sentences, and the notes the sounds come
// from; then components/play/DictationRun.tsx. #lang=it and #note=<slug>
// (the card under a language note) choose for the reader.

export interface LangOffer {
  id: DictationLang;
  count: number;
  /** /dictee-sons/<lang>.json?v=… */
  src: string;
  /** Where its notes' slugs start. */
  prefix: string;
}
interface Data {
  lang: DictationLang;
  notes: [string, string][];
  sounds: Sound[];
}
/** Notes read, every note, or one of them (its index). */
type From = "read" | "all" | number;

const KINDS: Kind[] = ["mots", "phrases", "deux"];

const icon = (d: React.ReactNode) => (
  <svg className="dc-ic" viewBox="0 0 24 24" aria-hidden="true">
    {d}
  </svg>
);
const ICONS = {
  read: icon(<path d="M4 5.5C4 4 5 3 6.5 3H20v15H6.5C5 18 4 19 4 20.5zM4 20.5C4 21.5 5 22 6.5 22H20M9 10l2.5 2.5L16 8" />),
  all: icon(<path d="M12 3 3 8l9 5 9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5" />),
  note: icon(<path d="M4 4h16v12h-9l-5 5v-5H4zM8 8.5h8M8 12h5" />),
  other: icon(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4.5 4.5" />
    </>,
  ),
  go: icon(<path d="M8 5.5v13l11-6.5z" fill="currentColor" />),
};

/** "Salutations — Italien" under the Italian card: "Salutations". */
const short = (title: string) => title.split(/\s+[—–]\s+/)[0];

function readPrefs(): DictationPrefs {
  try {
    return parsePrefs(localStorage.getItem(DICTATION_KEY));
  } catch {
    return { seen: [] };
  }
}
function writePrefs(p: DictationPrefs) {
  try {
    localStorage.setItem(DICTATION_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: the choices last for this visit */
  }
}

export function Dictation({ langs }: { langs: LangOffer[] }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const num = (n: number) => n.toLocaleString(locale);
  const [lang, setLang] = useState<DictationLang>(langs[0]?.id ?? "it");
  const [kind, setKind] = useState<Kind>("deux");
  const [from, setFrom] = useState<From | null>(null);
  const [wanted, setWanted] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [ready, setReady] = useState(false);
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const [run, setRun] = useState<Question[] | null>(null);
  const clip = useClip();

  // What the address asks for, else what was chosen last time.
  useEffect(() => {
    const apply = () => {
      const h = decodeURIComponent(location.hash);
      const note = /^#note=(.+)$/.exec(h)?.[1];
      const asked = langs.find((l) => (note ? note.startsWith(`${l.prefix}/`) : h === `#lang=${l.id}`));
      const p = readPrefs();
      const id = asked?.id ?? (langs.some((l) => l.id === p.lang) ? p.lang : undefined);
      if (id) setLang(id);
      if (p.kind && !note) setKind(p.kind);
      if (note) {
        setKind("deux");
        setFrom(null);
        setWanted(note);
      }
    };
    apply();
    try {
      const store = parseStore(localStorage.getItem(STORAGE_KEY));
      setRead(new Set(Object.keys(store).filter((s) => store[s].r != null)));
    } catch {
      /* storage blocked: no note read */
    }
    setReady(true);
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, [langs]);

  const src = langs.find((l) => l.id === lang)?.src;
  useEffect(() => {
    if (!ready || !src) return;
    let off = false;
    fetch(src)
      .then((r) => (r.ok ? (r.json() as Promise<DictationIndex>) : Promise.reject(new Error(String(r.status)))))
      .then((x) => {
        if (!off) setData({ lang, notes: x.notes, sounds: soundsOf(x) });
      })
      .catch(() => {
        if (!off) setFailed(true);
      });
    return () => {
      off = true;
    };
  }, [ready, src, lang, tries]);

  const own = data?.lang === lang ? data : null;
  const readIds = useMemo(
    () => new Set((own?.notes ?? []).flatMap(([slug], i) => (read.has(slug) ? [i] : []))),
    [own, read],
  );
  /** Its notes, the ones with the most sounds first. */
  const byCount = useMemo(() => {
    const n = (own?.notes ?? []).map((_, i) => i);
    const c = new Map<number, number>();
    for (const s of own?.sounds ?? []) for (const k of s.notes) c.set(k, (c.get(k) ?? 0) + 1);
    return n.sort((a, b) => (c.get(b) ?? 0) - (c.get(a) ?? 0));
  }, [own]);

  const soundsFrom = (f: From): Sound[] =>
    own ? pool(own.sounds, lang, kind, f === "all" ? null : f === "read" ? readIds : new Set([f])) : [];
  const asked = own && wanted ? own.notes.findIndex(([s]) => s === wanted) : -1;
  const chosen: From = from ?? (asked >= 0 ? asked : own && soundsFrom("read").length >= 10 ? "read" : "all");
  const now = soundsFrom(chosen);
  const shelf = byCount.slice(0, 2);
  const other = typeof chosen === "number" && !shelf.includes(chosen) ? chosen : null;

  const pickLang = (id: DictationLang) => {
    setLang(id);
    setFrom(null);
    setWanted(null);
    setFailed(false);
    writePrefs({ ...readPrefs(), lang: id, kind });
  };
  const start = () => {
    if (!own || !now.length) return;
    const q = questionsOf(draw(now, lang, kind, new Set(readPrefs().seen)), own.sounds, lang);
    writePrefs({ ...readPrefs(), lang, kind });
    clip.play(q[0].sound.src);
    setRun(q);
  };

  if (!langs.length) return <p className="dc-l">{tr("dictee.none")}</p>;

  const row = (f: From, ic: React.ReactNode, name: string, count: number | null) => (
    <li key={String(f)}>
      <button
        type="button"
        role="radio"
        aria-checked={chosen === f}
        className={`dc-row${chosen === f ? " dc-on" : ""}`}
        onClick={() => setFrom(f)}
        disabled={count === 0}
      >
        <i />
        {ic}
        <b>{name}</b>
        <small>{count === null ? "…" : f === "read" && !readIds.size ? tr("dictee.noneRead") : tr("dictee.sounds", { n: num(count) })}</small>
      </button>
    </li>
  );
  const countOf = (f: From) => (own ? soundsFrom(f).length : null);

  return (
    <>
      <div className="dc-hero">
        <div>
          <p className="dc-k">{tr("dictee.kicker")}</p>
          <h1>{tr("dictee.title")}</h1>
          <p className="dc-l">{tr("dictee.lede")}</p>
        </div>
        <div className="dc-art" dir="ltr">
          <div className="dc-hero-svg" dangerouslySetInnerHTML={{ __html: HERO }} />
          <div className="dc-heroB dc-sing" dangerouslySetInnerHTML={{ __html: BIRD }} />
        </div>
      </div>
      <div className="dc-cols">
        <div>
          <h2 className="dc-k">{tr("dictee.lang")}</h2>
          <ul className="dc-langs" role="radiogroup" aria-label={tr("dictee.lang")}>
            {langs.map((l) => (
              <li key={l.id} role="none">
                <button
                  type="button"
                  role="radio"
                  aria-checked={l.id === lang}
                  className={`dc-lg${l.id === lang ? " dc-on" : ""}`}
                  onClick={() => pickLang(l.id)}
                >
                  <b lang={LANG_INFO[l.id].tag} dir="auto">
                    {LANG_INFO[l.id].hello}
                  </b>
                  {tr(`dictee.lang_${l.id}`)}
                </button>
              </li>
            ))}
          </ul>
          <h2 className="dc-k">{tr("dictee.what")}</h2>
          <div className="dc-kinds" role="radiogroup" aria-label={tr("dictee.what")}>
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={k === kind}
                className={`dc-kind${k === kind ? " dc-on" : ""}`}
                onClick={() => setKind(k)}
              >
                <span dangerouslySetInnerHTML={{ __html: KIND_ART[k] }} />
                <span>
                  <b>{tr(`dictee.${k}`)}</b>
                  <small>{tr(`dictee.${k}Sub`)}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="dc-src">
          <h2 className="dc-k">{tr("dictee.from")}</h2>
          <ul className="dc-list" role="radiogroup" aria-label={tr("dictee.from")}>
            {row("read", ICONS.read, tr("dictee.fromRead"), countOf("read"))}
            {row("all", ICONS.all, tr("dictee.fromAll"), countOf("all"))}
            {!own &&
              [0, 1].map((k) => (
                <li key={`wait${k}`} aria-hidden="true">
                  <span className="dc-row">
                    <i />
                    {ICONS.note}
                    <b>…</b>
                  </span>
                </li>
              ))}
            {shelf.map((i) => row(i, ICONS.note, short(own!.notes[i][1]), countOf(i)))}
            {(!own || byCount.length > 2) && (
              <li>
                <label className={`dc-row${other !== null ? " dc-on" : ""}`}>
                  <i />
                  {ICONS.other}
                  <b>{other !== null ? short(own!.notes[other][1]) : tr("dictee.fromOther")}</b>
                  <small>{other !== null ? tr("dictee.sounds", { n: num(now.length) }) : ""}</small>
                  <select
                    aria-label={tr("dictee.fromOther")}
                    disabled={!own}
                    value={other ?? ""}
                    onChange={(e) => setFrom(e.target.value === "" ? "all" : Number(e.target.value))}
                  >
                    <option value="">{tr("dictee.fromOther")}</option>
                    {byCount
                      .slice(2)
                      .filter((i) => soundsFrom(i).length)
                      .map((i) => (
                        <option key={i} value={i}>
                          {short(own!.notes[i][1])} ({soundsFrom(i).length})
                        </option>
                      ))}
                  </select>
                </label>
              </li>
            )}
          </ul>
          {failed && !own && (
            <p className="dc-tip" role="alert">
              {tr("dictee.loadFailed")}{" "}
              <button
                type="button"
                className="dc-quiet"
                onClick={() => {
                  setFailed(false);
                  setTries(tries + 1);
                }}
              >
                {tr("dictee.retry")}
              </button>
            </p>
          )}
          <button type="button" className="dc-btn" onClick={start} disabled={!now.length}>
            {ICONS.go}
            {tr("dictee.start")}
          </button>
        </div>
      </div>
      {run && own && (
        <DictationRun
          first={run}
          lang={lang}
          langName={tr(`dictee.lang_${lang}`)}
          notes={own.notes}
          clip={clip}
          tr={tr}
          onHeard={(s) => {
            const p = readPrefs();
            writePrefs({ ...p, seen: [...p.seen.filter((x) => x !== s.src), s.src].slice(-MAX_SEEN) });
          }}
          onClose={() => setRun(null)}
        />
      )}
    </>
  );
}
