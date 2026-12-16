"use client";

import { trellis, weekPots } from "@/lib/deco-art";
import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { calendarDays, currentRun, loadActivity, localDay } from "@/lib/personal";
import { loadStore } from "@/lib/reading-progress";
import { loadLog } from "@/lib/srs-log";
import { dayKey } from "@/lib/srs";
import { authConfig, fetchMe, readHint } from "@/lib/client/account-client";
import { PageHeader } from "@/components/ui/PageHeader";
import type { PathFamily } from "@/lib/path-family";
import {
  DUELS_KEY,
  MONTH_GOAL,
  PARTNER_HISTORY_KEY,
  STREAK_TIERS,
  bestRunSpan,
  monthBadges,
  newFamilySince,
  nextTier,
  parseDuels,
  pathsFinishedIn,
  scenePassedSince,
  seasonOf,
  type Season,
} from "@/lib/progress-extras";

// /defis/ — the day run and three small goals for today, from this browser's
// own records (lib/personal.ts's activity, the reading store, the review
// log): 20 cards, a note read to the end, 5 right answers; and one for the
// month, two reading paths finished. Coins show only for a signed-in reader,
// at the server's own scale (server/accounts.ts: 1 per review, 5 per note
// read), and the streak freezes come from the account too.

export interface DefisPath {
  slug: string;
  slugs: string[];
}

const GOALS = { cards: 20, read: 1, right: 5, paths: MONTH_GOAL } as const;
/** The bonus, once the day's three are met: this many more cards. */
const BONUS_CARDS = 10;
/** Dots (goals met) that fill the week's basket. */
const BASKET = 15;
/** The colour family of each goal's dot: cards, reading, right answers
 *  (the same as their icons below). */
const DOT_FAMILY = ["", "langues", "sciences"] as const;
/** server/accounts.ts COINS: review 1, read 5. */
const COIN = { review: 1, read: 5 } as const;

const svg = (d: React.ReactNode, w = 1.8) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const ICON = {
  cards: svg(
    <>
      <rect x="4" y="6" width="13" height="15" rx="2" />
      <path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </>,
  ),
  book: svg(
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
      <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />
    </>,
  ),
  quiz: svg(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01" />
    </>,
  ),
  star: svg(<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />),
  trophy: svg(<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8M9.5 18h5" />),
  snow: svg(<path d="M12 2v20M4 7l16 10M20 7 4 17M9.5 3.5l2.5 2 2.5-2M9.5 20.5l2.5-2 2.5 2" />, 1.6),
  gift: svg(<path d="M5 9h14a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19v-8.5A1.5 1.5 0 0 1 5 9zM2.5 6h19v3h-19zM12 6v14.5M12 6c-1.5-3.5-5.5-3.5-5 0M12 6c1.5-3.5 5.5-3.5 5 0" />),
  lock: svg(<path d="M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />),
  basket: svg(<path d="M3 10h18l-2 10H5zM7.5 10 11 4M16.5 10 13 4M8 14v3M12 14v3M16 14v3" />),
  compass: svg(<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z" />),
  swords: svg(<path d="M4 4l9 9M4 4v3.5M4 4h3.5M20 4l-9 9M20 4v3.5M20 4h-3.5M7 14l3 3M14 17l3-3M6 18l2-2M18 18l-2-2" />),
  mic: svg(<path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />),
  check: svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, 2.6),
  coin: svg(<><circle cx="12" cy="12" r="8" /><path d="M12 8v8M9.5 10.5h4a1.5 1.5 0 0 1 0 3h-3" /></>, 1.7),
};

/** A month's badge: the season's picture. */
const SEASON_ICON: Record<Season, React.ReactNode> = {
  winter: ICON.snow,
  spring: svg(<path d="M12 21v-7M12 14c-3 0-5-2-5-5 3 0 5 2 5 5zM12 14c0-4 2-7 6-8 0 4-2 7-6 8z" />),
  summer: svg(<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />),
  autumn: svg(<path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15M5 19l8-8" />),
};

interface Data {
  run: number;
  week: ("y" | "t" | "f" | "")[];
  /** Per day of this week, which of today's three goals were met (cards, read, right). */
  goals: [boolean, boolean, boolean][];
  /** The last day with a read or a review before today, "" if none. */
  last: string;
  cards: number;
  read: number;
  right: number;
  paths: number;
  /** The longest run ever, with its days. */
  best: ReturnType<typeof bestRunSpan>;
  /** Past months whose goal was met ("YYYY-MM"), newest first. */
  badges: string[];
  /** The week's specials: a discipline read for the first time, a duel won, a partner scene passed. */
  explore: PathFamily | null;
  duel: boolean;
  speak: boolean;
}

function load(paths: DefisPath[]): Data {
  const store = loadStore();
  const reads = Object.values(store)
    .map((e) => e.r)
    .filter((r): r is number => typeof r === "number");
  const days = calendarDays(loadActivity(), reads);
  const today = localDay();
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const k = localDay(d);
    const on = !!days[k] && (days[k].r > 0 || days[k].c > 0);
    return on ? "y" : k === today ? "t" : k > today ? "f" : "";
  }) as Data["week"];
  const log = loadLog();
  const goals = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const k = localDay(d);
    const [ln, lf] = log[dayKey(d)] ?? [0, 0];
    return [
      (days[k]?.c ?? 0) >= GOALS.cards,
      (days[k]?.r ?? 0) >= GOALS.read,
      ln - lf >= GOALS.right,
    ] as [boolean, boolean, boolean];
  });
  const last = Object.keys(days)
    .filter((k) => k < today && (days[k].r > 0 || days[k].c > 0))
    .sort()
    .pop() ?? "";
  const [n, f] = log[dayKey()] ?? [0, 0];
  const month = new Date();
  month.setDate(1);
  month.setHours(0, 0, 0, 0);
  const since = month.getTime() / 1000;
  const finished = pathsFinishedIn(store, paths, since, Infinity);
  const weekFrom = new Date(monday);
  weekFrom.setHours(0, 0, 0, 0);
  return {
    run: currentRun(days),
    week,
    goals,
    last,
    cards: days[today]?.c ?? 0,
    read: days[today]?.r ?? 0,
    right: n - f,
    paths: finished,
    best: bestRunSpan(days),
    badges: monthBadges(store, paths, new Date()),
    explore: newFamilySince(store, weekFrom.getTime() / 1000),
    duel: parseDuels(localStorage.getItem(DUELS_KEY)).some((r) => r.won && Date.parse(r.at) >= weekFrom.getTime()),
    speak: scenePassedSince(localStorage.getItem(PARTNER_HISTORY_KEY), weekFrom.getTime()),
  };
}

export function Defis({ paths }: { paths: DefisPath[] }) {
  const locale = useLocale();
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v, locale);
  const [d, setD] = useState<Data | null>(null);
  const [account, setAccount] = useState<{ freezes: number } | null>(null);
  const [left, setLeft] = useState("");

  useEffect(() => {
    const refresh = () => {
      try {
        setD(load(paths));
      } catch {
        /* storage blocked: the page stays empty */
      }
      const now = new Date();
      const end = new Date(now);
      end.setHours(24, 0, 0, 0);
      const h = Math.floor((end.getTime() - now.getTime()) / 3_600_000);
      setLeft(h >= 1 ? tr("defis.hoursLeft", { n: h }) : tr("defis.lastHour"));
    };
    refresh();
    void authConfig().then(async (c) => {
      if (!c.enabled || !readHint().in) return;
      const me = await fetchMe();
      if (me) setAccount({ freezes: me.streak.freezes });
    });
    window.addEventListener("gk:activity", refresh);
    return () => window.removeEventListener("gk:activity", refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths]);

  const day = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const names = Array.from({ length: 7 }, (_, i) => day.format(new Date(2024, 0, 1 + i)));
  const monthName = new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date());
  const now = new Date();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const daysLeft = monthEnd.getDate() - now.getDate();
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
  const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });
  const weekdayLong = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const goalNames = [tr("defis.cards", { n: GOALS.cards }), tr("defis.read"), tr("defis.right", { n: GOALS.right })];
  const weekCount = d ? d.goals.reduce((a, g) => a + g.filter(Boolean).length, 0) : 0;
  const lastDone = d
    ? d.goals.map((g, i) => ({ g, i })).filter((x) => x.g.some(Boolean)).pop()
    : undefined;
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

  const goal = (
    key: string,
    icon: React.ReactNode,
    fam: string,
    have: number,
    want: number,
    coins: number,
  ) => {
    const done = have >= want;
    return (
      <li className="defi" data-family={fam || undefined}>
        <span className="defi-ico">{icon}</span>
        <span className="defi-tx">
          <b>
            {tr(`defis.${key}`, { n: want })}
            {/* What it earns: coins for an account (server/accounts.ts), so a
                guest is told so rather than shown a reward they won't get. */}
            <span
              className={`defi-reward${account ? (done ? " got" : "") : " guest"}`}
              title={account ? tr("defis.coins", { n: coins }) : tr("defis.coinsGuest", { n: coins })}
            >
              {account && done ? ICON.check : ICON.coin}+{coins}
            </span>
          </b>
          <span
            className="defi-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={want}
            aria-valuenow={Math.min(have, want)}
            aria-label={tr(`defis.${key}`, { n: want })}
          >
            <i style={{ width: `${Math.min(100, (100 * have) / want)}%` }} />
            <em className={have / want > 0.45 ? "in" : undefined}>
              {done ? tr("defis.done") : `${have} / ${want}`}
            </em>
          </span>
        </span>
      </li>
    );
  };

  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

  const tier = nextTier(d?.run ?? 0);
  const allThree = !!d && d.cards >= GOALS.cards && d.read >= GOALS.read && d.right >= GOALS.right;
  const bonusHave = Math.max(0, (d?.cards ?? 0) - GOALS.cards);
  const monthLabel = (ym: string) => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(`${ym}-15T12:00:00`));
  const span = (a: string, b: string) => tr("defis.recordDates", { a: dayMonth.format(new Date(`${a}T12:00:00`)), b: dayMonth.format(new Date(`${b}T12:00:00`)) });
  const specials = [
    { key: "explore", icon: ICON.compass, fam: "pensee", href: "/disciplines/", done: !!d?.explore },
    { key: "duel", icon: ICON.swords, fam: "jeux", href: "/duel/", done: !!d?.duel },
    { key: "speak", icon: ICON.mic, fam: "langues", href: "/parler/", done: !!d?.speak },
  ];

  // Only once the data is read: the build knows no "today".
  const todayIdx = d ? (new Date().getDay() + 6) % 7 : -1;
  const pots = weekPots(
    Array.from({ length: 7 }, (_, i) => d?.week[i] === "y"),
    todayIdx,
  );

  return (
    <main className="defis" data-pagefind-ignore>
      <PageHeader name="defis" back={{ href: "/progression/", labelKey: "moi.title" }} title={tr("defis.title")} />

      {/* The week as seven pots (lib/deco-art.ts): a day read sprouts, taller
          as the run goes on; today waits as a seed. */}
      <section className="defis-card defis-pots deco">
        <div className="defis-pots-h">
          <b>
            {d?.run
              ? tr(d.run === 1 ? "defis.runOne" : "defis.runMany", { n: d.run })
              : tr(d?.last ? "defis.noRunNow" : "defis.noRun")}
          </b>
          {/* A reader who has grown something before is told when, not
              "start your streak" as if they never had. */}
          <small>
            {d?.run
              ? tr("defis.pots")
              : d?.last
                ? tr("defis.lastSprout", { date: longDay.format(new Date(`${d.last}T12:00:00`)) })
                : tr("defis.start")}
          </small>
        </div>
        <ol className="defis-week" aria-label={tr("defis.week")}>
          {names.map((n, i) => {
            const s = d?.week[i] ?? "";
            return (
              <li key={i} className={`${s}${i === todayIdx ? " now" : ""}`.trim() || undefined}>
                <i dangerouslySetInnerHTML={{ __html: pots[i] }} />
                <span>{n}</span>
              </li>
            );
          })}
        </ol>
        {/* The record, the freezes (an account's), the next tier. */}
        {d && (d.best.len > 0 || account) && (
          <div className="defis-side">
            {d.best.len > 0 && (
              <p className="defis-side-row" data-tone="record">
                <span className="defis-side-ico">{ICON.trophy}</span>
                <span>
                  {tr("defis.record")}
                  <small>{d.best.len > 1 ? span(d.best.start, d.best.end) : dayMonth.format(new Date(`${d.best.start}T12:00:00`))}</small>
                </span>
                <b>{tr(d.best.len === 1 ? "defis.runDays1" : "defis.runDays", { n: d.best.len })}</b>
              </p>
            )}
            {account && (
              <p className="defis-side-row" data-tone="freeze">
                <span className="defis-side-ico">{ICON.snow}</span>
                <span>{tr(account.freezes ? "defis.freezes" : "defis.noFreeze", { n: account.freezes })}</span>
              </p>
            )}
            <div className="defis-tiers">
              <small>
                {tier
                  ? tr(account ? "defis.nextTierCoins" : "defis.nextTier", { n: tier.at, coins: tier.coins })
                  : tr("compte.streakTop")}
              </small>
              <ol aria-hidden="true">
                {STREAK_TIERS.map((at, i) => (
                  <li key={at} className={d.run >= at ? "on" : tier?.at === at ? "next" : undefined}>
                    {i > 0 && <i />}
                    <em>{at}</em>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </section>

      {/* Two columns from 1024px (defis.css): the day, then the month. */}
      <div className="defis-cols">
        <div className="defis-col">
          <div className="defis-h">
            <h2>{tr("defis.today")}</h2>
            <span>{left}</span>
          </div>
          <ul className="defis-list">
            {goal("cards", ICON.cards, "", d?.cards ?? 0, GOALS.cards, GOALS.cards * COIN.review)}
            {goal("read", ICON.book, "langues", d?.read ?? 0, GOALS.read, GOALS.read * COIN.read)}
            {goal("right", ICON.quiz, "sciences", d?.right ?? 0, GOALS.right, GOALS.right * COIN.review)}
          </ul>
          {/* Opens once the day's three are met: ten cards more. */}
          {d && (
            <div className={`defis-bonus${allThree ? " open" : ""}`}>
              <span className="defi-ico">{ICON.gift}</span>
              <span className="defi-tx">
                <b>{tr(allThree ? "defis.bonusGoal" : "defis.bonus", { n: BONUS_CARDS })}</b>
                {allThree ? (
                  <span className="defi-bar" role="progressbar" aria-valuemin={0} aria-valuemax={BONUS_CARDS} aria-valuenow={Math.min(bonusHave, BONUS_CARDS)} aria-label={tr("defis.bonusGoal", { n: BONUS_CARDS })}>
                    <i style={{ width: `${Math.min(100, (100 * bonusHave) / BONUS_CARDS)}%` }} />
                    <em className={bonusHave / BONUS_CARDS > 0.45 ? "in" : undefined}>
                      {bonusHave >= BONUS_CARDS ? tr("defis.done") : `${bonusHave} / ${BONUS_CARDS}`}
                    </em>
                  </span>
                ) : (
                  <small className="defi-sub">{tr("defis.bonusLocked")}</small>
                )}
              </span>
              {!allThree && (
                <span className="defis-bonus-lock" aria-hidden="true">
                  <span className="defis-pips">
                    {[d.cards >= GOALS.cards, d.read >= GOALS.read, d.right >= GOALS.right].map((on, i) => (
                      <i key={i} className={on ? "on" : undefined} />
                    ))}
                  </span>
                  {ICON.lock}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="defis-col">
          <div className="defis-h">
            <h2>{tr(/^[aeiouyàâéèêh]/i.test(monthName) ? "defis.monthVowel" : "defis.month", { month: monthName })}</h2>
          </div>
          <ul className="defis-list">
            <li className="defi defi-month" data-family="pensee">
              <span className="defi-ico">{ICON.star}</span>
              <span className="defi-tx">
                <b>{tr("defis.paths", { n: GOALS.paths })}</b>
                <span className="defi-bar" role="progressbar" aria-valuemin={0} aria-valuemax={GOALS.paths} aria-valuenow={Math.min(d?.paths ?? 0, GOALS.paths)} aria-label={tr("defis.paths", { n: GOALS.paths })}>
                  <i style={{ width: `${Math.min(100, (100 * (d?.paths ?? 0)) / GOALS.paths)}%` }} />
                  <em className={(d?.paths ?? 0) / GOALS.paths > 0.45 ? "in" : undefined}>
                    {(d?.paths ?? 0) >= GOALS.paths ? tr("defis.done") : `${d?.paths ?? 0} / ${GOALS.paths}`}
                  </em>
                </span>
                {d && (
                  <small className="defi-sub">
                    {daysLeft
                      ? tr("defis.monthLeft", { n: daysLeft, date: dayMonth.format(monthEnd) })
                      : tr("defis.monthLastDay")}
                  </small>
                )}
              </span>
              {/* One storey per path, the vine climbing as they're finished. */}
              <span className="defi-trellis deco" dangerouslySetInnerHTML={{ __html: trellis(d?.paths ?? 0, GOALS.paths) }} />
            </li>
            {/* The month's badge, and the ones earned before (lib/progress-extras.ts). */}
            <li className="defis-badge" data-season={seasonOf(now.getMonth())}>
              <span className={`defis-medal${(d?.paths ?? 0) >= GOALS.paths ? " got" : ""}`}>{SEASON_ICON[seasonOf(now.getMonth())]}</span>
              <span className="defi-tx">
                <b>{tr((d?.paths ?? 0) >= GOALS.paths ? "defis.badgeGot" : "defis.badgeWin", { month: monthLabel(localDay().slice(0, 7)) })}</b>
                <small className="defi-sub">
                  {d?.badges.length ? tr(d.badges.length === 1 ? "defis.badges1" : "defis.badges", { n: d.badges.length }) : tr("defis.badgesNone")}
                </small>
              </span>
              {!!d?.badges.length && (
                <span className="defis-shelf">
                  {d.badges.slice(0, 4).map((ym) => (
                    <span key={ym} data-season={seasonOf(Number(ym.slice(5)) - 1)} title={monthLabel(ym)}>
                      {SEASON_ICON[seasonOf(Number(ym.slice(5)) - 1)]}
                    </span>
                  ))}
                </span>
              )}
            </li>
          </ul>
          <p className="defis-note">{tr("defis.note")}</p>
        </div>
      </div>

      {/* The week of daily challenges: one dot per goal met, per day. */}
      <section className="defis-weekly" aria-labelledby="defis-weekly-h">
        <div className="defis-h">
          <h2 id="defis-weekly-h">{tr("defis.week")}</h2>
          <span>
            <span className="defis-legend" aria-hidden="true">
              {(["legendCards", "legendRead", "legendRight"] as const).map((k, j) => (
                <span key={k} data-family={DOT_FAMILY[j] || undefined}>
                  <i />
                  {tr(`defis.${k}`)}
                </span>
              ))}
            </span>
            {tr("defis.weekHint")}
          </span>
        </div>
        <div className="defis-card defis-weekly-card">
          <ol className="defis-weekly-days">
            {names.map((n, i) => (
              <li key={i} className={i === todayIdx ? "now" : undefined}>
                <span className="defis-dots" aria-label={d ? goalNames.filter((_, j) => d.goals[i][j]).join(", ") || undefined : undefined}>
                  {[0, 1, 2].map((j) => (
                    <i key={j} className={d?.goals[i][j] ? "on" : undefined} data-family={DOT_FAMILY[j] || undefined} />
                  ))}
                </span>
                <b>{n}</b>
              </li>
            ))}
          </ol>
          <p className="defis-weekly-tx">
            {weekCount === 0 ? tr("defis.weekNone") : weekCount === 1 ? tr("defis.weekOne") : tr("defis.weekMany", { n: weekCount })}
            {lastDone && (
              <small>
                {tr("defis.weekLast", {
                  day: cap(weekdayLong.format(new Date(monday.getTime() + lastDone.i * 86_400_000))),
                  goal: goalNames.filter((_, j) => lastDone.g[j]).join(", "),
                })}
              </small>
            )}
            {/* The week's basket: filled at fifteen dots. */}
            {d && (
              <span className="defis-basket">
                <span className="defi-ico">{ICON.basket}</span>
                <span className="defi-bar" role="progressbar" aria-valuemin={0} aria-valuemax={BASKET} aria-valuenow={Math.min(weekCount, BASKET)} aria-label={tr("defis.basketAria")}>
                  <i style={{ width: `${Math.min(100, (100 * weekCount) / BASKET)}%` }} />
                </span>
                <small>{weekCount >= BASKET ? tr("defis.basketFull") : tr("defis.basket", { n: weekCount, max: BASKET })}</small>
              </span>
            )}
          </p>
        </div>
      </section>

      {/* The week's specials, measured from this browser: a discipline read
          for the first time, a duel won (components/play/Duel.tsx logs it),
          a partner scene passed (lib/partner.ts's history). */}
      <section className="defis-special" aria-labelledby="defis-special-h">
        <div className="defis-h">
          <h2 id="defis-special-h">{tr("defis.special")}</h2>
          <span>{tr("defis.specialHint")}</span>
        </div>
        <ul className="defis-special-list">
          {specials.map((sp) => (
            <li key={sp.key} data-family={sp.fam} className={sp.done ? "done" : undefined}>
              <a href={sp.href}>
                <span className="defi-ico">{sp.done ? ICON.check : sp.icon}</span>
                <b>{tr(`defis.sp_${sp.key}`)}</b>
                <small>
                  {sp.done
                    ? sp.key === "explore" && d?.explore
                      ? tr("defis.spExplored", { name: tr(`parcours.family.${d.explore}`) })
                      : tr("defis.done")
                    : tr(`defis.sp_${sp.key}Tx`)}
                </small>
                {!sp.done && <span className="defis-special-go">{tr(`defis.sp_${sp.key}Go`)}</span>}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
