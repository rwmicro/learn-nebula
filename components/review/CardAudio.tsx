"use client";

import type { CardAudio as CardAudioState } from "@/lib/client/use-card-audio";
import { rateLabel } from "@/lib/card-audio";

/**
 * The player under an Anki card that has audio (lib/client/use-card-audio.ts):
 * one large button that plays every clip in order (R on a keyboard), a chip
 * per clip named as the deck names it ("♂ word") or numbered, which fills
 * while it plays, and the speed (1×, 0.75×, 0.5×). One clip: the button, its
 * progress and the speed. On a phone ReviewPhone keeps its round button for
 * "play all" and shows only the chips (`chipsOnly`). Styles:
 * assets/css/site/card-audio.css.
 */
export function CardAudio({
  audio,
  tr,
  locale,
  chipsOnly = false,
  keys = false,
}: {
  audio: CardAudioState;
  tr: (k: string, v?: Record<string, string | number>) => string;
  locale: string;
  chipsOnly?: boolean;
  /** Show the R shortcut (the page listens for it). */
  keys?: boolean;
}) {
  const { clips, current, playing, progress, rate } = audio;
  if (!clips.length || (chipsOnly && clips.length < 2)) return null;
  const many = clips.length > 1;
  const chips = many && (
    <div className="cau-chips" role="group" aria-label={tr("cardAudio.clips")}>
      {clips.map((c, i) => {
        const on = i === current;
        const name = c.label || String(i + 1);
        return (
          <button
            key={c.src}
            type="button"
            className={`cau-chip${on ? " on" : ""}${on && playing ? " live" : ""}`}
            style={on ? ({ "--p": progress } as React.CSSProperties) : undefined}
            aria-pressed={on && playing}
            aria-label={c.label ? tr("cardAudio.clipNamed", { name: c.label }) : tr("cardAudio.clip", { n: i + 1 })}
            onClick={() => audio.playClip(i)}
            dir="auto"
          >
            <span className="cau-chip-ico" aria-hidden="true">
              {on && playing ? PAUSE : PLAY}
            </span>
            <span>{name}</span>
          </button>
        );
      })}
    </div>
  );
  if (chipsOnly) return <div className="cau cau-phone">{chips}</div>;
  return (
    <div className={`cau${many ? " many" : ""}`} role="group" aria-label={tr("cardAudio.label")}>
      <button
        type="button"
        className={`cau-main${playing ? " live" : ""}`}
        onClick={audio.toggle}
        aria-label={tr(playing ? "cardAudio.pause" : many ? "cardAudio.playAll" : "cardAudio.play")}
        aria-keyshortcuts={keys ? "r" : undefined}
      >
        {playing ? PAUSE : SPEAKER}
      </button>
      <div className="cau-body">
        <div className="cau-head">
          <span className="cau-title">
            {tr(many ? "cardAudio.playAll" : "cardAudio.play")}
            {many && <span className="cau-count"> · {tr("cardAudio.count", { n: clips.length })}</span>}
          </span>
          {keys && (
            <kbd className="kbd-only cau-kbd" aria-hidden="true">
              R
            </kbd>
          )}
        </div>
        {many ? (
          chips
        ) : (
          <div className="cau-line" aria-hidden="true">
            <i style={{ transform: `scaleX(${current >= 0 ? progress : 0})` }} />
          </div>
        )}
      </div>
      <button
        type="button"
        className={`cau-rate${rate !== 1 ? " slow" : ""}`}
        onClick={audio.cycleRate}
        aria-label={tr("cardAudio.rate", { r: rateLabel(rate, locale) })}
        title={tr("cardAudio.rate", { r: rateLabel(rate, locale) })}
      >
        {rateLabel(rate, locale)}
      </button>
    </div>
  );
}

const svg = (d: React.ReactNode, fill = false) => (
  <svg
    viewBox="0 0 24 24"
    fill={fill ? "currentColor" : "none"}
    stroke={fill ? "none" : "currentColor"}
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {d}
  </svg>
);
const SPEAKER = svg(
  <>
    <path d="M11 5 6 9H3v6h3l5 4V5Z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </>,
);
const PLAY = svg(<path d="M8 5.5v13l10.5-6.5z" />, true);
const PAUSE = svg(
  <>
    <rect x="6.5" y="5" width="4" height="14" rx="1" />
    <rect x="13.5" y="5" width="4" height="14" rx="1" />
  </>,
  true,
);
