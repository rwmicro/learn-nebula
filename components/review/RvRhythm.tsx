"use client";

import type { RhythmDay } from "@/lib/review-rhythm";

const LEAF = (
  <svg className="rv-rhythm-leaf" viewBox="0 0 20 16" aria-hidden="true">
    <path d="M10 16V9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
    <path d="M10 10C5.6 9.7 3 7.2 3 4.2c3.4 0 6.4 2 7 5.8Z" fill="currentColor" opacity=".6" />
    <path d="M10 8c4.4-.3 7-2.8 7-5.8-3.4 0-6.4 2-7 5.8Z" fill="currentColor" />
  </svg>
);

type Tr = (k: string, v?: Record<string, string | number>) => string;

/**
 * Réviser's "Ton rythme" card (CartesPhone.tsx): a fortnight of bars around
 * today, the week behind as reviews done, today as done + still to do, the
 * days ahead as reviews planned, on one scale; then three small figures
 * (success over 30 days, reviews over the last 7 days, cards known; the
 * run of days is already on today's card). Pure drawing: the
 * figures come from CartesPhone, which already reads this browser's storage.
 */
export function RvRhythm({
  days,
  rate,
  known,
  locale,
  tr,
}: {
  days: RhythmDay[];
  /** First-try success over 30 days, %, or null with no review. */
  rate: number | null;
  known: number;
  locale: string;
  tr: Tr;
}) {
  const max = Math.max(1, ...days.map((d) => d.done + d.due));
  // 80 % at most: room above the tallest bar for its sprout.
  const pct = (n: number) => `${(80 * n) / max}%`;
  const narrow = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const long = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric" });
  const at = (day: string) => new Date(`${day}T12:00:00`);

  return (
    <section className="rv-rhythm" aria-labelledby="rv-rhythm-h">
      <div className="rv-rhythm-head">
        <h2 id="rv-rhythm-h">{tr("rv.rhythm")}</h2>
        <p className="rv-rhythm-key" aria-hidden="true">
          <span className="is-done">{tr("rv.rhythmDone")}</span>
          <span className="is-due">{tr("rv.rhythmComing")}</span>
        </p>
      </div>
      <ol className="rv-rhythm-bars">
        {days.map((d) => {
          const label = d.offset === 0 ? tr("progression.statsToday") : narrow.format(at(d.day));
          const n = d.done + d.due;
          return (
            <li
              key={d.day}
              className={d.offset < 0 ? "is-past" : d.offset === 0 ? "is-today" : "is-next"}
              aria-current={d.offset === 0 ? "date" : undefined}
              title={tr("rv.rhythmBar", { day: long.format(at(d.day)), n })}
            >
              <span className="rv-rhythm-col">
                {n === 0 ? (
                  <i className="is-zero" />
                ) : (
                  <>
                    {/* A day with reviews done grows a sprout. */}
                    {d.done > 0 && LEAF}
                    {d.due > 0 && <i className="is-due" style={{ height: pct(d.due) }} />}
                    {d.done > 0 && <i className="is-done" style={{ height: pct(d.done) }} />}
                  </>
                )}
              </span>
              <span className="rv-rhythm-day">{label}</span>
              <span className="sr-only">{tr("rv.rhythmBar", { day: long.format(at(d.day)), n })}</span>
            </li>
          );
        })}
      </ol>
      <dl className="rv-rhythm-figs">
        <div>
          <dt>{tr("progression.statsRate")}</dt>
          <dd className={rate === null ? "is-none" : undefined}>
            {rate === null ? tr("progression.statsRateNone") : `${rate} %`}
          </dd>
        </div>
        <div>
          <dt>{tr("rv.week")}</dt>
          <dd>{days.filter((d) => d.offset <= 0).reduce((n, d) => n + d.done, 0).toLocaleString(locale)}</dd>
        </div>
        <div>
          <dt>{tr("rv.known")}</dt>
          <dd>{known.toLocaleString(locale)}</dd>
        </div>
      </dl>
    </section>
  );
}
