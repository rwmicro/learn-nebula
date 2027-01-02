"use client";

import { SCENES } from "@/lib/deco-art";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/account/Avatar";
import { ActivityCalendar } from "@/components/progress/ActivityCalendar";
import { HoldButton } from "@/components/ui/HoldButton";
import { Milestones } from "@/components/progress/Milestones";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import {
  authConfig,
  fetchMe,
  logout,
  readHint,
  requestLink,
  syncNow,
  writeHint,
  type AuthConfig,
  type Me,
} from "@/lib/client/account-client";
import { ITEMS, MAX_FREEZES, STREAK_FREEZE, sanitizeLook, type Look, type Slot } from "@/lib/avatar";
import { usePhone } from "@/lib/client/use-phone";
import {
  dayLabel,
  groupLedger,
  itemName,
  ledgerDays,
  nextMilestone,
  plural,
  prettyRef,
  signed,
  type AccountData,
} from "@/components/account/shared";
import { nextParam, useTurnstile } from "@/components/account/use-turnstile";
import { AccountPhone } from "@/components/account/AccountPhone";
import { AccountWait } from "@/components/account/AccountWait";
import { LoginPhone } from "@/components/account/LoginPhone";
import { Passkeys, Reminders } from "@/components/account/Security";
import { usePasskeyAutofill } from "@/components/account/use-passkey-autofill";
import { autoRegisterAfterLogin, passkeysSupported } from "@/lib/client/passkey-client";
import { IconCoinLine, IconKey, IconSprout, IconSync } from "@/components/account/icons";

const SLOTS: Slot[] = ["body", "hat", "accessory", "background"];

/**
 * /compte/: the reader's private page. Signed out, a sign-in form (a link by
 * e-mail, no password). Signed in: the sprout and its wardrobe, the coins and
 * where they came from, the streak, the regularity calendar, sync and the
 * account controls. Everything comes from /api/* with the session cookie;
 * nothing of it is in the static page, and the page is out of search engines.
 */
export function Account() {
  const locale = useLocale();
  const phone = usePhone();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t(k, v, locale), [locale]);
  const [cfg, setCfg] = useState<AuthConfig | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [data, setData] = useState<AccountData | null>(null);
  const [freeze, setFreeze] = useState<{ price: number; held: number; max: number } | null>(null);
  const [draft, setDraft] = useState<Look | null>(null);
  const [slot, setSlot] = useState<Slot>("body");
  const [msg, setMsg] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const [ledgerAll, setLedgerAll] = useState(false);
  const [freezeHelp, setFreezeHelp] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("login") === "expired") setExpired(true);
    // Opening the e-mail link while already on this page only changes the
    // fragment, which mounts nothing: reload so the sign-in below runs.
    const onHash = () => {
      if (new URLSearchParams(location.hash.slice(1)).get("login")) location.reload();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const load = useCallback(async () => {
    const user = await fetchMe();
    setMe(user);
    if (!user) return null;
    try {
      const [a, s] = await Promise.all([
        fetch("/api/account", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
        fetch("/api/shop", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (a) {
        setData(a as AccountData);
        setDraft((d) => d ?? (a as AccountData).look);
      }
      if (s?.freeze) setFreeze(s.freeze);
    } catch {
      /* the header still shows; the rest stays empty */
    }
    return user;
  }, []);

  useEffect(() => {
    // Back from the e-mail link: /compte/#login=<token>&next=…. The token is
    // handed to the server here (POST), never by a GET a mail scanner could
    // spend; then the fragment is wiped from the address bar and history.
    const hash = new URLSearchParams(location.hash.slice(1));
    const token = hash.get("login");
    const next = hash.get("next");
    const signIn = token
      ? fetch("/api/auth/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        })
          .then((r) => {
            history.replaceState(null, "", location.pathname);
            if (!r.ok) {
              setExpired(true);
              return false;
            }
            writeHint({ ...readHint(), in: true });
            return true;
          })
          .catch(() => false)
      : Promise.resolve(false);
    void signIn.then((justIn) => {
      if (justIn && next && /^\/(?!\/)/.test(next) && !next.startsWith("/compte/")) {
        // First sync before leaving, so the coins are waiting there.
        void syncNow({ force: true }).finally(() => location.assign(next));
        return;
      }
      void authConfig().then((c) => {
        setCfg(c);
        if (c.enabled) {
          // Not signed in by this browser's account: show the sign-in form
          // now rather than after /api/me answers (a slow Pi kept the page on
          // "Chargement…"); load() still runs and corrects it if needed.
          if (!readHint().in) setMe(null);
          void load().then((u) => {
            if (u) void syncNow({ force: true }).then(() => load());
            // Just in by the e-mailed link: offer a passkey for next time.
            if (u && justIn && c.passkey) void autoRegisterAfterLogin();
          });
        } else setMe(null);
      });
    });
  }, [load]);

  if (cfg === null || me === undefined) {
    return (
      <>
        {/* Signed in here (`data-account`, set before the first paint): the
            phone's profile as a silhouette; else the words. */}
        <AccountWait label={tr("account.loading")} />
        <p className="acct-loading">{tr("account.loading")}</p>
      </>
    );
  }
  if (!cfg.enabled) {
    return (
      <section className="acct-card acct-card--off">
        <h2>{tr(cfg.unreachable ? "account.downTitle" : "account.offTitle")}</h2>
        <p>{tr(cfg.unreachable ? "account.downText" : "account.offText")}</p>
        <p>
          <a className="acct-btn" href="/progression/">
            {tr("account.offLink")} →
          </a>
        </p>
      </section>
    );
  }
  if (!me) return phone ? <LoginPhone cfg={cfg} expired={expired} tr={tr} /> : <Login cfg={cfg} expired={expired} tr={tr} locale={locale} />;
  if (phone)
    return (
      <AccountPhone me={me} data={data} freeze={freeze} reload={load} tr={tr} locale={locale} passkey={cfg.passkey} />
    );

  const owned = new Set([...(data?.owned ?? []), ...ITEMS.filter((i) => i.price === 0).map((i) => i.id)]);
  const look = draft ?? me.look;
  const coins = data?.coins ?? me.coins;
  const changed = JSON.stringify(look) !== JSON.stringify(data?.look ?? me.look);

  async function buy(id: string) {
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/shop/buy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) setMsg(tr(j.error === "insufficient" ? "shop.noFunds" : "shop.error"));
      else {
        setMsg(tr("shop.bought"));
        const item = ITEMS.find((i) => i.id === id);
        if (item) setDraft((d) => ({ ...(d ?? me!.look), [item.slot]: item.id }));
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveLook() {
    setBusy(true);
    try {
      const r = await fetch("/api/me", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ look }),
      });
      setMsg(tr(r.ok ? "avatar.saved" : "shop.error"));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await fetch("/api/account", { method: "DELETE" });
      writeHint({ in: false });
      location.href = "/";
    } finally {
      setBusy(false);
    }
  }

  const streak = data?.streak ?? me.streak;
  const lastSync = readHint().sync;
  const run = streak?.current ?? 0;
  const freezes = freeze?.held ?? streak?.freezes ?? 0;
  const next = nextMilestone(run);
  const days = ledgerDays(groupLedger(data?.ledger ?? []));
  const shownDays = ledgerAll ? days : days.slice(0, LEDGER_DAYS);
  const savedLook = data?.look ?? me.look;

  return (
    <div className="acct">
      <section className="acct-hero">
        <Avatar look={look} size={148} label={tr("avatar.aria")} />
        <div className="acct-hero-text">
          <p className="acct-hello">{tr("account.hello")}</p>
          <p className="acct-email">{me.email}</p>
          <div className="acct-stats">
            <div className="acct-stat acct-stat--coins">
              <strong>
                <span className="coin-dot coin-dot--big" aria-hidden="true" />
                {coins}
              </strong>
              <span>{plural(tr, locale, "coins.unit", coins)}</span>
              {(me.todayCoins ?? 0) > 0 && (
                <span className="acct-stat-sub">{tr("coins.today", { n: me.todayCoins ?? 0 })}</span>
              )}
            </div>
            <div className="acct-stat">
              <strong>{run}</strong>
              <span>{plural(tr, locale, "streak.days", run)}</span>
            </div>
            <div className="acct-stat">
              <strong>{streak?.best ?? 0}</strong>
              <span>{tr("streak.best")}</span>
            </div>
            <div className="acct-stat">
              <strong>{freezes}</strong>
              <span className="acct-stat-k">
                {plural(tr, locale, "streak.freezes", freezes)}
                <button
                  type="button"
                  className="acct-info"
                  aria-expanded={freezeHelp}
                  aria-controls="acct-freeze-help"
                  aria-label={tr("streak.freezeWhat")}
                  title={tr("streak.freezeWhat")}
                  onClick={() => setFreezeHelp((v) => !v)}
                >
                  ?
                </button>
              </span>
            </div>
          </div>
          {freezeHelp && (
            <p id="acct-freeze-help" className="acct-help">
              {tr("streak.freezeHelp", { max: freeze?.max ?? MAX_FREEZES })}
            </p>
          )}
          {/* The band already says how many days in a row: this says only
              what the next bonus is. With no run, an invitation instead of
              an empty bar. */}
          {run === 0 ? (
            <p className="acct-next acct-next--start">{tr("streak.start")}</p>
          ) : (
            next && (
              <div className="acct-next">
                <p>
                  <span>{tr("streak.goal", { m: next.at, bonus: next.bonus })}</span>
                  <span className="acct-next-n">{tr("jalons.count", { n: run, total: next.at })}</span>
                </p>
                <div
                  className="acct-next-bar"
                  role="progressbar"
                  aria-valuemin={next.from}
                  aria-valuemax={next.at}
                  aria-valuenow={run}
                  aria-label={tr("streak.nextAria", { m: next.at })}
                >
                  <span style={{ width: `${Math.round(((run - next.from) / (next.at - next.from)) * 100)}%` }} />
                </div>
              </div>
            )
          )}
          <p className="acct-private">{tr("account.private")}</p>
        </div>
      </section>

      <Milestones className="acct-card acct-card--jalons" badges />

      <section className="acct-card acct-card--wardrobe" aria-labelledby="acct-wardrobe">
        <h2 id="acct-wardrobe">{tr("avatar.title")}</h2>
        <p className="acct-muted">{tr("avatar.intro")}</p>
        <div className="wardrobe-tabs" role="tablist">
          {SLOTS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={slot === s}
              className="wardrobe-tab"
              onClick={() => setSlot(s)}
            >
              {tr(`avatar.slot.${s}`)}
            </button>
          ))}
        </div>
        <div className="wardrobe-grid" role="tabpanel">
          {ITEMS.filter((i) => i.slot === slot).map((i) => {
            const have = owned.has(i.id);
            const on = look[slot] === i.id;
            const preview = sanitizeLook({ ...look, [slot]: i.id }, ITEMS.map((x) => x.id));
            return (
              <div key={i.id} className={`wardrobe-item${on ? " is-on" : ""}${have ? "" : " is-locked"}`}>
                <button
                  type="button"
                  className="wardrobe-try"
                  aria-pressed={on}
                  disabled={!have}
                  onClick={() => setDraft({ ...look, [slot]: i.id })}
                  title={tr(`avatar.items.${i.name}`)}
                >
                  <Avatar look={preview} size={64} still />
                  <span className="wardrobe-name">{tr(`avatar.items.${i.name}`)}</span>
                </button>
                {!have &&
                  (coins >= i.price ? (
                    <button
                      type="button"
                      className="wardrobe-buy"
                      disabled={busy}
                      onClick={() => void buy(i.id)}
                    >
                      <span className="coin-dot" aria-hidden="true" /> {i.price} · {tr("shop.buy")}
                    </button>
                  ) : (
                    <span className="wardrobe-short">
                      <span className="coin-dot" aria-hidden="true" /> {i.price} ·{" "}
                      {tr("shop.missing", { n: i.price - coins })}
                    </span>
                  ))}
              </div>
            );
          })}
        </div>
        <div className="acct-row">
          <button type="button" className="acct-btn acct-btn--primary" disabled={!changed || busy} onClick={() => void saveLook()}>
            {tr("avatar.save")}
          </button>
          {changed && (
            <>
              <button type="button" className="acct-btn" disabled={busy} onClick={() => setDraft(savedLook)}>
                {tr("avatar.cancel")}
              </button>
              <span className="acct-unsaved">{tr("avatar.unsaved")}</span>
            </>
          )}
          {msg && (
            <span className="acct-msg" role="status">
              {msg}
            </span>
          )}
        </div>
      </section>

      <section className="acct-card" aria-labelledby="acct-shop">
        <h2 id="acct-shop">{tr("shop.title")}</h2>
        <div className="shop-freeze">
          <div>
            <strong>{tr("shop.freezeName")}</strong>{" "}
            <span className="shop-held">{tr("shop.held", { n: freezes, max: freeze?.max ?? MAX_FREEZES })}</span>
            <p className="acct-muted">{tr("shop.freezeText", { max: MAX_FREEZES })}</p>
          </div>
          <button
            type="button"
            className="wardrobe-buy"
            disabled={busy || coins < (freeze?.price ?? STREAK_FREEZE.price) || freezes >= (freeze?.max ?? MAX_FREEZES)}
            onClick={() => void buy(STREAK_FREEZE.id)}
          >
            <span className="coin-dot" aria-hidden="true" /> {freeze?.price ?? STREAK_FREEZE.price}
          </button>
        </div>
        <details className="acct-how">
          <summary>{tr("coins.howTitle")}</summary>
          <ul className="acct-rules">
            <li>{tr("coins.ruleRead")}</li>
            <li>{tr("coins.ruleReview")}</li>
            <li>{tr("coins.ruleDay")}</li>
            <li>{tr("coins.ruleStreak")}</li>
          </ul>
        </details>
      </section>

      <section className="acct-card" aria-labelledby="acct-cal">
        <h2 id="acct-cal">{tr("calendar.title")}</h2>
        <ActivityCalendar />
      </section>

      {days.length > 0 && (
        <section className="acct-card acct-card--ledger" aria-labelledby="acct-ledger">
          <h2 id="acct-ledger">{tr("coins.ledgerTitle")}</h2>
          <ul className="ledger">
            {shownDays.map((d) => (
              <li key={d.day}>
                <div className="ledger-head">
                  <span>{dayLabel(d.day, locale)}</span>
                  <span className={`ledger-amount${d.total < 0 ? " is-neg" : ""}`}>{signed(d.total)}</span>
                </div>
                <ul className="ledger-rows">
                  {d.rows.map((e, i) => (
                    <li key={`${e.kind}-${e.ref}-${i}`}>
                      <span className="ledger-what">
                        {tr(`coins.kind.${e.kind}`)}
                        {e.n > 1 && <span className="ledger-ref"> × {e.n}</span>}
                        {e.ref && (e.kind === "read" || e.kind === "purchase") && (
                          <span className="ledger-ref"> · {e.kind === "purchase" ? itemName(e.ref, tr) : prettyRef(e.ref)}</span>
                        )}
                      </span>
                      <span className={`ledger-amount${e.amount < 0 ? " is-neg" : ""}`}>{signed(e.amount)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {days.length > LEDGER_DAYS && (
            <button type="button" className="acct-more" aria-expanded={ledgerAll} onClick={() => setLedgerAll((v) => !v)}>
              {tr(ledgerAll ? "coins.less" : "coins.more")}
            </button>
          )}
        </section>
      )}

      <section className="acct-card acct-card--settings" aria-labelledby="acct-settings">
        <h2 id="acct-settings">{tr("account.settings")}</h2>
        <p className="acct-muted">
          {lastSync
            ? tr("account.syncedAt", { time: new Date(lastSync).toLocaleString(locale) })
            : tr("account.notSynced")}
        </p>
        <div className="acct-row">
          <SyncButton tr={tr} onDone={load} />
          <a className="acct-btn" href="/progression/">
            {tr("nav.progression")}
          </a>
          <button
            type="button"
            className="acct-btn"
            onClick={() => void logout().then(() => (location.href = "/"))}
          >
            {tr("account.logout")}
          </button>
        </div>
        {cfg.passkey && <Passkeys tr={tr} locale={locale} />}
        <Reminders tr={tr} locale={locale} />
        <DangerZone tr={tr} busy={busy} onDelete={remove} />
      </section>
    </div>
  );
}

/** Days of the coin history shown before "Voir plus" (the server sends the
 *  last 50 events). */
const LEDGER_DAYS = 5;

/** Deleting the account: set apart at the bottom of the settings. Opening
 *  it shows what goes, then a button that acts only once held down until it
 *  is full (components/ui/HoldButton.tsx). */
function DangerZone({
  tr,
  busy,
  onDelete,
}: {
  tr: (k: string, v?: Record<string, string | number>) => string;
  busy: boolean;
  onDelete: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="acct-danger">
      <h3>{tr("account.dangerTitle")}</h3>
      <p className="acct-muted">{tr("account.deleteText")}</p>
      {open ? (
        <div className="acct-row">
          <HoldButton
            className="acct-btn acct-btn--danger-solid"
            disabled={busy}
            hint={tr("hold.hint")}
            tooShort={tr("hold.tooShort")}
            onConfirm={() => void onDelete()}
          >
            {tr("account.deleteNow")}
          </HoldButton>
          <button type="button" className="acct-btn" onClick={() => setOpen(false)}>
            {tr("account.cancel")}
          </button>
        </div>
      ) : (
        <button type="button" className="acct-btn acct-btn--danger" onClick={() => setOpen(true)}>
          {tr("account.delete")}
        </button>
      )}
    </div>
  );
}

function SyncButton({ tr, onDone }: { tr: (k: string) => string; onDone: () => Promise<unknown> }) {
  const [state, setState] = useState<"" | "busy" | "done">("");
  return (
    <button
      type="button"
      className="acct-btn"
      disabled={state === "busy"}
      onClick={() => {
        setState("busy");
        void syncNow({ force: true }).then(async () => {
          await onDone();
          setState("done");
        });
      }}
    >
      {tr(state === "done" ? "account.synced" : "account.syncNow")}
    </button>
  );
}

function Login({
  cfg,
  expired,
  tr,
  locale,
}: {
  cfg: AuthConfig;
  expired: boolean;
  tr: (k: string, v?: Record<string, string | number>) => string;
  locale: string;
}) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"" | "busy" | "sent" | "invalid" | "limited" | "disabled" | "error">("");
  const [pk, setPk] = useState<"" | "busy" | "failed">("");
  const { box: tsBox, token: tsToken, reset: tsReset } = useTurnstile(cfg.turnstileSiteKey, locale);
  const passkeyLogin = usePasskeyAutofill(cfg.passkey);
  // Rendered only in the browser, once /api/auth/config answered.
  const pkShown = !!cfg.passkey && passkeysSupported();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    // /compte/?next=/admin/ (the admin page's "log in with your account"):
    // the e-mailed link brings the reader back there.
    const r = await requestLink(email.trim(), tsToken(), nextParam());
    setState(r);
    tsReset();
  }

  async function withPasskey() {
    setPk("busy");
    const r = await passkeyLogin();
    // "retry" is also a dismissed dialog: say nothing then.
    setPk(r === "stop" ? "failed" : "");
  }

  // One column (the title is the page's: .acct-title steps aside, account.css):
  // the sprout, the title, the form and its passkey door, then what an account
  // brings, in three short columns.
  return (
    <section className="acct-login">
      <Avatar size={96} label={tr("avatar.aria")} />
      <h1 className="acct-login-title">{tr("account.loginTitle")}</h1>
      <p className="acct-login-intro">{tr("account.loginIntro")}</p>
      {expired && <p className="acct-warn">{tr("account.expired")}</p>}
      {state === "sent" ? (
        // A letterbox with its flag up (lib/deco-art.ts).
        <div className="acct-sent" role="status">
          <div className="acct-sent-scene deco" dangerouslySetInnerHTML={{ __html: SCENES.mailbox }} />
          <h2>{tr("account.sentTitle")}</h2>
          <p>{tr("account.sent", { email })}</p>
          <button type="button" className="acct-btn" onClick={() => setState("")}>
            {tr("account.resend")}
          </button>
        </div>
      ) : (
        <form className="acct-form" onSubmit={(e) => void submit(e)}>
          <label>
            <span>{tr("account.emailLabel")}</span>
            <input
              type="email"
              required
              autoComplete="username webauthn"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={tr("account.emailPlaceholder")}
            />
          </label>
          <div ref={tsBox} className="acct-turnstile" />
          <button type="submit" className="acct-btn acct-btn--primary acct-btn--wide" disabled={state === "busy"}>
            {tr("account.sendLink")}
          </button>
          {state && state !== "busy" && (
            <p className="acct-warn" role="alert">
              {tr(`account.err.${state}`)}
            </p>
          )}
          {pkShown && (
            <>
              <p className="acct-or" aria-hidden="true">
                <span>{tr("account.orSeparator")}</span>
              </p>
              <button
                type="button"
                className="acct-btn acct-btn--wide"
                disabled={pk === "busy"}
                onClick={() => void withPasskey()}
              >
                <IconKey />
                {tr("account.passkeyLogin")}
              </button>
              {pk === "failed" && (
                <p className="acct-warn" role="alert">
                  {tr("passkey.failed")}
                </p>
              )}
            </>
          )}
        </form>
      )}
      <ul className="acct-perks">
        <li>
          <IconSync />
          <b>{tr("compte.perkSyncT")}</b>
          <span>{tr("compte.perkSyncS")}</span>
        </li>
        <li>
          <IconCoinLine />
          <b>{tr("compte.perkCoinsT")}</b>
          <span>{tr("compte.perkCoinsS")}</span>
        </li>
        <li>
          <IconSprout />
          <b>{tr("compte.perkAvatarT")}</b>
          <span>{tr("compte.perkAvatarS")}</span>
        </li>
      </ul>
      <p className="acct-login-fine">{tr("account.privacy")}</p>
    </section>
  );
}
