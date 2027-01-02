"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { DAY_MS, MAIL_DAYS, NAME_MAX, mailName, mailTime, mailTurn, sortMail, type MailAct, type MailGame, type MailInvite } from "@/lib/chess-mail";
import { boardOf } from "@/lib/chess-friend";
import { START, openingOf, sanFor } from "@/lib/chess-play";
import { moveNumber } from "@/lib/chess-review";
import { readHint } from "@/lib/client/account-client";
import { loadGames, saveGame } from "@/lib/client/chess-games";
import { actMail, createMail, loadName, mailGames, openMail, saveName, type MailError } from "@/lib/client/chess-mail";
import { readPrefs, tellMove } from "@/lib/client/chess-sound";
import { chessPushOn, pushState, subscribeChess, unsubscribeChess, type PushState } from "@/lib/client/push-client";
import { recordActivity } from "@/lib/personal";
import { analyse } from "./chess-analysis";
import { ChessBoard, PieceIcon } from "./ChessBoard";
import { ShareLink, TalkSheet, useShare } from "./ChessShare";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import { BackLink, Crop, Sheet, count, ltr, useTop, type Tr } from "./chess-ui";
import { useMoves } from "./use-moves";

// Chess by correspondence: "#ami=differe" makes the link, "#differe" lists
// the games, "#differe=<id>" is one of them, or its invitation. The server
// keeps and referees them (server/routes/chess.ts); a move is tried on the
// board first and only leaves with "Envoyer ce coup".

const POLL_MS = 20_000;
const timeWord = (ms: number, tr: Tr) => {
  const { n, unit } = mailTime(ms);
  return tr(`chessMail.${unit}`, { n });
};
const signInHref = (hash: string) => `/compte/?next=${encodeURIComponent(`/echecs/${hash}`)}`;

/** "il y a 3 heures", "hier": the browser's own wording. */
function ago(at: number, tr: Tr, locale: string): string {
  const min = Math.round((at - Date.now()) / 60_000);
  const f = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (min > -1) return tr("chessMail.justNow");
  if (min > -60) return f.format(min, "minute");
  return min > -1440 ? f.format(Math.round(min / 60), "hour") : f.format(Math.round(min / 1440), "day");
}

/** `run` now, whenever the page is looked at again, and every so often. */
function usePolling(run: () => void) {
  useEffect(() => {
    run();
    const look = () => document.visibilityState === "visible" && run();
    const id = setInterval(look, POLL_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", look);
    };
  }, [run]);
}

function NameField({ value, onChange, tr }: { value: string; onChange: (v: string) => void; tr: Tr }) {
  const id = useId();
  return (
    <p className="chess-nameask">
      <label htmlFor={id}>{tr("chessMail.name")}</label>
      <input id={id} value={value} maxLength={NAME_MAX} autoComplete="given-name" aria-describedby={`${id}-h`} onChange={(e) => onChange(e.target.value)} />
      <small id={`${id}-h`}>{tr("chessMail.nameHint")}</small>
    </p>
  );
}

function Notify({ tr, locale }: { tr: Tr; locale: string }) {
  const [st, setSt] = useState<PushState | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let live = true;
    void Promise.all([pushState(), chessPushOn()]).then(([s, o]) => {
      if (!live) return;
      setSt(s);
      setOn(o);
    });
    return () => {
      live = false;
    };
  }, []);
  if (!st?.enabled || (!st.supported && !st.needsInstall)) return null;
  if (!st.supported) return <p className="chess-quiet">{tr("push.iosInstall")}</p>;
  const change = async (next: boolean) => {
    setBusy(true);
    setMsg("");
    const r = next ? await subscribeChess(st.publicKey!, locale) : (await unsubscribeChess()) ? "ok" : "error";
    if (r === "ok") setOn(next);
    else setMsg(tr(r === "denied" ? "push.denied" : "push.error"));
    setBusy(false);
  };
  return (
    <>
      <label className="chess-switch">
        <span>
          <b>{tr("chessMail.notify")}</b>
          <small>{tr("chessMail.notifySub")}</small>
        </span>
        <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)} />
      </label>
      {msg && (
        <p className="chess-error" role="alert">
          {msg}
        </p>
      )}
    </>
  );
}

const Trouble = ({ e, tr }: { e: MailError; tr: Tr }) => (
  <p className="chess-error" role="alert">
    {tr(`chessMail.e_${e}`)}
  </p>
);

/** The second half of "#ami", once "En différé" is chosen. */
export function MailSetup({ tr, locale }: { tr: Tr; locale: string }) {
  const [days, setDays] = useState<number>(3);
  const [color, setColor] = useState<"w" | "b" | "random">("random");
  const [name, setName] = useState("");
  const [signed, setSigned] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<MailError | null>(null);
  useEffect(() => {
    // Client-only: what this browser remembers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(loadName());
    setSigned(readHint().in);
  }, []);
  const create = async () => {
    setBusy(true);
    setErr(null);
    saveName(mailName(name));
    const r = await createMail({ days, color: color === "random" ? (Math.random() < 0.5 ? "w" : "b") : color, name });
    setBusy(false);
    if (r.ok) location.hash = `#differe=${r.v.id}`;
    else if (r.e === "signin") setSigned(false);
    else setErr(r.e === "gone" ? "net" : r.e);
  };
  return (
    <>
      <fieldset className="chess-choice">
        <legend>{tr("chessMail.perMove")}</legend>
        {MAIL_DAYS.map((d) => (
          <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>
            {count(tr, "chessMail.day", d)}
          </button>
        ))}
      </fieldset>
      <fieldset className="chess-choice">
        <legend>{tr("chessFriend.yourColor")}</legend>
        {(["w", "b", "random"] as const).map((c) => (
          <button key={c} type="button" aria-pressed={color === c} onClick={() => setColor(c)}>
            {tr(c === "w" ? "chess.whites" : c === "b" ? "chess.blacks" : "chess.random")}
          </button>
        ))}
      </fieldset>
      {signed ? (
        <>
          <NameField value={name} onChange={setName} tr={tr} />
          <Notify tr={tr} locale={locale} />
          <button type="button" className="chess-btn chess-btn--pri chess-wide" disabled={busy || !mailName(name)} onClick={() => void create()}>
            <ChessIcon name="link" />
            {tr("chessFriend.create")}
          </button>
        </>
      ) : (
        <a className="chess-btn chess-btn--pri chess-wide" href={signInHref("#ami=differe")}>
          {tr("chessMail.signIn")}
        </a>
      )}
      {err && <Trouble e={err} tr={tr} />}
      <p className="chess-quiet">{tr("chessMail.stored")}</p>
      {signed && (
        <a className="chess-link" href="#differe">
          {tr("chessMail.mine")}
        </a>
      )}
    </>
  );
}

/** On the "Jouer" tab: the games that wait for the reader, or the list. */
export function MailWaiting({ tr }: { tr: Tr }) {
  const [games, setGames] = useState<MailGame[]>([]);
  useEffect(() => {
    if (!readHint().in) return;
    let live = true;
    void mailGames().then((r) => live && r.ok && setGames(r.v.games));
    return () => {
      live = false;
    };
  }, []);
  const { mine, theirs, invites } = sortMail(games);
  if (!mine.length && !theirs.length && !invites.length) return null;
  const first = mine[0];
  return (
    <a className={`chess-btn chess-wide chess-mail-waiting${first ? " is-mine" : ""}`} href={mine.length === 1 ? `#differe=${first.id}` : "#differe"}>
      <ChessIcon name="cal" />
      {first ? tr("chessMail.turnOf", { name: first.them ?? "" }) : tr("chessMail.mine")}
    </a>
  );
}

const Page = ({ children, back, tr, k }: { children: ReactNode; back: "#jouer" | "#differe"; tr: Tr; k: string }) => {
  const top = useTop(k);
  return (
    <div className="chess chess-run chess-page chess-narrow" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href={back}>{tr(back === "#jouer" ? "chessTrain.tabPlay" : "chessMail.list")}</BackLink>
      </div>
      {children}
    </div>
  );
};

const lastMove = (sans: readonly string[], locale: string) => ltr(moveNumber(START, sans.length - 1) + sanFor(sans.at(-1)!, locale));

function Row({ g, tr, locale }: { g: MailGame; tr: Tr; locale: string }) {
  const pos = useMemo(() => boardOf(g.sans), [g.sans]);
  const last = pos.history({ verbose: true }).at(-1);
  const n = Math.max(1, Math.ceil(g.sans.length / 2));
  const opening = openingOf(g.sans, locale);
  const score = g.over && (g.me === "w" ? g.over.white : 1 - g.over.white);
  return (
    <a className="chess-mail-row" href={`#differe=${g.id}`}>
      <Crop fen={pos.fen()} flip={g.me === "b"} rows={[0, 8]} mark={last ? [last.from, last.to] : undefined} />
      <span>
        <b>{g.them ?? tr("chessFriend.waiting")}</b>
        <small>
          {g.state === "invite" ? tr("chessMail.noSeat") : g.over ? tr(`chessFriend.${g.over.how}`) : opening ? tr("chessMail.atMove", { opening, n }) : tr("chessMail.move", { n })}
        </small>
      </span>
      <em>{g.state === "on" ? timeWord(g.left, tr) : score === null ? "" : score === 0.5 ? "½" : score}</em>
    </a>
  );
}

const Rows = ({ title, games, tr, locale }: { title: string; games: MailGame[]; tr: Tr; locale: string }) =>
  games.length ? (
    <section className="chess-mail-rows">
      <div className="chess-row">
        <h3>{title}</h3>
        <span className="chess-quiet">{count(tr, "chessMail.games", games.length)}</span>
      </div>
      {games.map((g) => (
        <Row key={g.id} g={g} tr={tr} locale={locale} />
      ))}
    </section>
  ) : null;

/** "#differe" */
export function MailList({ tr, locale }: { tr: Tr; locale: string }) {
  const [games, setGames] = useState<MailGame[] | null>(null);
  const [err, setErr] = useState<MailError | null>(null);
  const load = useCallback(() => {
    void mailGames().then((r) => {
      if (r.ok) setGames(r.v.games);
      setErr(r.ok ? null : r.e === "gone" ? "net" : r.e);
    });
  }, []);
  usePolling(load);
  const { mine, theirs, invites, over } = sortMail(games ?? []);
  const first = mine[0];
  const body = () => {
    if (err === "signin")
      return (
        <>
          <h2 className="chess-xl2">{tr("chessMail.mine")}</h2>
          <p className="chess-idea">{tr("chessMail.signInList")}</p>
          <a className="chess-btn chess-btn--pri chess-wide" href={signInHref("#differe")}>
            {tr("chessMail.signInBtn")}
          </a>
        </>
      );
    if (!games)
      return (
        <>
          <h2 className="chess-xl2">{tr("chessMail.mine")}</h2>
          {err ? (
            <>
              <Trouble e={err} tr={tr} />
              <button type="button" className="chess-btn" onClick={load}>
                {tr("chessMail.retry")}
              </button>
            </>
          ) : (
            <p className="chess-quiet" role="status">
              {tr("chessFriend.joining")}
            </p>
          )}
        </>
      );
    const open = mine.length + theirs.length + invites.length;
    return (
      <>
        {first ? (
          <MyTurn g={first} tr={tr} locale={locale} />
        ) : (
          <>
            <h2 className="chess-xl2">{tr(open ? "chessMail.noTurn" : "chessMail.none")}</h2>
            {!open && <p className="chess-idea">{tr("chessMail.noneSub")}</p>}
          </>
        )}
        <Rows title={tr("chessMail.alsoYours")} games={mine.slice(1)} tr={tr} locale={locale} />
        <Rows title={tr("chessMail.waiting")} games={theirs} tr={tr} locale={locale} />
        <Rows title={tr("chessMail.sent")} games={invites} tr={tr} locale={locale} />
        <a className="chess-btn chess-wide" href="#ami=differe">
          <ChessIcon name="link" />
          {tr("chessMail.new")}
        </a>
        <Notify tr={tr} locale={locale} />
        <Rows title={tr("chessMail.done")} games={over} tr={tr} locale={locale} />
      </>
    );
  };
  return (
    <Page back="#jouer" tr={tr} k="list">
      {body()}
    </Page>
  );
}

function MyTurn({ g, tr, locale }: { g: MailGame; tr: Tr; locale: string }) {
  const pos = useMemo(() => boardOf(g.sans), [g.sans]);
  const last = pos.history({ verbose: true }).at(-1);
  const share = g.left / (g.days * DAY_MS);
  return (
    <section className="chess-mail-first">
      <h2 className="chess-xl2">{tr("chessMail.yourTurn")}</h2>
      <p className="chess-quiet">
        {last ? tr("chessMail.played", { name: g.them ?? "", san: lastMove(g.sans, locale), ago: ago(g.at, tr, locale) }) : tr("chessMail.begins", { name: g.them ?? "" })}
      </p>
      <a href={`#differe=${g.id}`} tabIndex={-1} aria-hidden="true">
        <Crop fen={pos.fen()} flip={g.me === "b"} rows={[0, 8]} mark={last ? [last.from, last.to] : undefined} />
      </a>
      <p className="chess-mail-left">
        <b>{timeWord(g.left, tr)}</b> {tr("chessMail.toAnswer")}
      </p>
      <span className={`chess-bar${share < 0.34 ? " is-low" : ""}`} aria-hidden="true">
        <i style={{ width: `${Math.round(100 * share)}%` }} />
      </span>
      <a className="chess-btn chess-btn--pri chess-wide" href={`#differe=${g.id}`}>
        <ChessIcon name="play" />
        {tr("chessMail.play")}
      </a>
    </section>
  );
}

/** "#differe=<id>" */
export function MailRoom({ id, tr, locale }: { id: string; tr: Tr; locale: string }) {
  const [game, setGame] = useState<MailGame | null>(null);
  const [invite, setInvite] = useState<MailInvite | null>(null);
  const [err, setErr] = useState<MailError | null>(null);
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = seq.current;
    void openMail(id).then((r) => {
      // Something was sent meanwhile: its answer is newer than this one.
      if (n !== seq.current) return;
      if (r.ok) {
        setGame(r.v.game ?? null);
        setInvite(r.v.invite ?? null);
      }
      setErr(r.ok ? null : r.e);
    });
  }, [id]);
  usePolling(load);
  const act = async (a: MailAct): Promise<boolean> => {
    const n = ++seq.current;
    const r = await actMail(id, a);
    if (n !== seq.current) return r.ok;
    seq.current++;
    if (r.ok) {
      setInvite(null);
      if (r.v.game) setGame(r.v.game);
      else location.hash = "#differe";
    }
    setErr(r.ok ? null : r.e);
    // Refused: the friend moved or resigned first, show where the game is.
    if (!r.ok && r.e !== "signin") load();
    return r.ok;
  };

  // Over: into "Mes parties", read by Stockfish, once on each device.
  useEffect(() => {
    if (!game?.over || !game.sans.length) return;
    const s = loadGames();
    if (s.games.some((g) => g.id === game.id) || s.gone.includes(game.id)) return;
    saveGame({
      id: game.id,
      t: Math.round(game.at / 1000),
      level: null,
      opp: game.them ?? tr("chessFriend.friend"),
      color: game.me,
      score: (game.me === "w" ? game.over.white : 1 - game.over.white) as 0 | 0.5 | 1,
      end: `chessFriend.${game.over.how}`,
      start: START,
      sans: game.sans,
      elo: null,
      d: null,
    });
    analyse(game.id);
  }, [game, tr]);

  if (game?.state === "invite") return <Sent g={game} onCancel={() => void act({ act: "cancel" })} tr={tr} locale={locale} />;
  if (game) return <Table key={game.id} g={game} act={act} err={err} tr={tr} locale={locale} />;
  if (invite?.state === "open") return <Invited inv={invite} act={act} err={err} tr={tr} />;
  return (
    <Page back="#differe" tr={tr} k="wait">
      {invite || err ? (
        <>
          <h2 className="chess-xl2">{tr("chessFriend.noGame")}</h2>
          <Trouble e={invite ? "taken" : err === "signin" ? "gone" : err!} tr={tr} />
          {err === "net" ? (
            <button type="button" className="chess-btn" onClick={load}>
              {tr("chessMail.retry")}
            </button>
          ) : (
            <a className="chess-btn chess-btn--pri chess-wide" href="#ami=differe">
              {tr("chessFriend.newLink")}
            </a>
          )}
        </>
      ) : (
        <p className="chess-quiet" role="status">
          {tr("chessFriend.joining")}
        </p>
      )}
    </Page>
  );
}

function Sent({ g, onCancel, tr, locale }: { g: MailGame; onCancel: () => void; tr: Tr; locale: string }) {
  const link = useShare(`#differe=${g.id}`, tr);
  return (
    <Page back="#differe" tr={tr} k="sent">
      <ShareLink link={link} tr={tr} />
      <p className="chess-quiet">{tr("chessMail.linkLasts")}</p>
      <Notify tr={tr} locale={locale} />
      <button type="button" className="chess-link is-danger" onClick={onCancel}>
        {tr("chessFriend.cancel")}
      </button>
    </Page>
  );
}

function Invited({ inv, act, err, tr }: { inv: MailInvite; act: (a: MailAct) => Promise<boolean>; err: MailError | null; tr: Tr }) {
  const [name, setName] = useState("");
  const [signed, setSigned] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(loadName());
    setSigned(readHint().in);
  }, []);
  const enter = async () => {
    setBusy(true);
    saveName(mailName(name));
    await act({ act: "enter", name: mailName(name) });
    setBusy(false);
  };
  return (
    <Page back="#jouer" tr={tr} k="invited">
      <div className="chess-invited-king" aria-hidden="true">
        <PieceIcon piece={`${inv.color}k`} />
      </div>
      <h2 className="chess-xl2">{tr("chessMail.invitedBy", { name: inv.from })}</h2>
      <p className="chess-idea">{tr(inv.color === "w" ? "chessFriend.youWhite" : "chessFriend.youBlack")}</p>
      <p className="chess-plan-figures">
        <span>
          <b>{inv.days}</b>
          <small>{count(tr, "chessMail.daysEach", inv.days)}</small>
        </span>
      </p>
      {signed && err !== "signin" ? (
        <>
          <NameField value={name} onChange={setName} tr={tr} />
          <button type="button" className="chess-btn chess-btn--pri chess-wide" disabled={busy || !mailName(name)} onClick={() => void enter()}>
            {tr("chessMail.enter")}
          </button>
        </>
      ) : (
        <a className="chess-btn chess-btn--pri chess-wide" href={signInHref(`#differe=${inv.id}`)}>
          {tr("chessMail.signInJoin")}
        </a>
      )}
      {err && err !== "signin" && <Trouble e={err} tr={tr} />}
      <p className="chess-quiet">{tr("chessMail.stored")}</p>
    </Page>
  );
}

function Table({ g, act, err, tr, locale }: { g: MailGame; act: (a: MailAct) => Promise<boolean>; err: MailError | null; tr: Tr; locale: string }) {
  const [tried, setTried] = useState<{ n: number; san: string } | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [sheet, setSheet] = useState<"talk" | "resign" | null>(null);
  const [busy, setBusy] = useState(false);
  const top = useTop(`table ${!!g.over}`);
  const n = g.sans.length;
  // A move tried on a position that has changed since is forgotten.
  const san = tried?.n === n && cursor === null && !g.over ? tried.san : null;
  const pos = useMemo(() => boardOf([...g.sans.slice(0, cursor ?? undefined), ...(san ? [san] : [])]), [g.sans, cursor, san]);
  const them = g.me === "w" ? "b" : "w";
  const name = g.them ?? tr("chessFriend.friend");
  const myTurn = !g.over && mailTurn(g.sans) === g.me;
  const input = useMoves(pos, g.me, myTurn && cursor === null && !san && !busy, (uci) => {
    const m = pos.moves({ verbose: true }).find((x) => x.from + x.to + (x.promotion ?? "") === uci);
    if (!m) return;
    setTried({ n, san: m.san });
    tellMove(m.san, true, readPrefs());
  });
  const last = pos.history({ verbose: true }).at(-1);
  const opening = openingOf(g.sans, locale);
  const shown = cursor ?? n;
  const said = g.talk.at(-1);
  const run = async (a: MailAct) => {
    setBusy(true);
    const ok = await act(a);
    setBusy(false);
    return ok;
  };
  const send = async () => {
    if (!san || !(await run({ act: "play", n, san }))) return;
    setTried(null);
    try {
      recordActivity("c");
    } catch {
      /* storage blocked */
    }
  };
  const score = g.over && (g.me === "w" ? g.over.white : 1 - g.over.white);
  return (
    <div className="chess chess-run chess-friend chess-mail" ref={top} data-pagefind-ignore>
      <div className="chess-problem">
        <div className="chess-main">
          <div className="chess-page-top chess-mail-back">
            <BackLink href="#differe">{tr("chessMail.list")}</BackLink>
          </div>
          <div className="chess-friend-row">
            <span className="chess-avatar" aria-hidden="true">
              <PieceIcon piece={`${them}k`} />
            </span>
            <span className="chess-player-name">
              <b>{name}</b>
              <small>{opening ?? tr(them === "w" ? "chess.whites" : "chess.blacks")}</small>
            </span>
            <button type="button" className="chess-round-btn" aria-label={tr("chessFriend.message")} onClick={() => setSheet("talk")}>
              <ChessIcon name="chat" />
            </button>
          </div>
          <ChessBoard
            pos={pos}
            flip={g.me === "b"}
            label={tr("chess.boardAria")}
            squareLabel={squareName(tr)}
            last={last ? { from: last.from, to: last.to } : null}
            {...input}
          />
        </div>
        <div className="chess-problem-side">
          {n > 0 && (
            <p className="chess-rail" dir="ltr">
              {g.sans.slice(-40).map((s, k) => {
                const i = Math.max(0, n - 40) + k;
                return (
                  <button
                    key={i}
                    type="button"
                    aria-current={!san && i + 1 === shown ? "step" : undefined}
                    onClick={() => {
                      setTried(null);
                      setCursor(i + 1 === n ? null : i + 1);
                    }}
                  >
                    {i % 2 === 0 && moveNumber(START, i)}
                    {sanFor(s, locale)}
                  </button>
                );
              })}
            </p>
          )}
          {cursor !== null ? (
            <button type="button" className="chess-btn chess-wide" onClick={() => setCursor(null)}>
              {tr("chess.backToGame")}
            </button>
          ) : g.over ? (
            <>
              <div>
                <h2 className="chess-xl2">{tr(score === 1 ? "chess.endWin" : score === 0 ? "chess.endLoss" : "chess.endDraw")}</h2>
                <p className="chess-idea">{tr(`chessFriend.${g.over.how}`)}</p>
              </div>
              {n > 0 && (
                <>
                  <a className="chess-btn chess-btn--pri chess-wide" href={`#partie=${g.id}`}>
                    <ChessIcon name="eye" />
                    {tr("chess.review")}
                  </a>
                  <p className="chess-quiet">{tr("chessMail.kept")}</p>
                </>
              )}
              <a className="chess-btn chess-wide" href="#ami=differe">
                <ChessIcon name="link" />
                {tr("chessMail.new")}
              </a>
            </>
          ) : san ? (
            <>
              <div role="status">
                <h2 className="chess-xl2">
                  <bdi dir="ltr">
                    {moveNumber(START, n)}
                    {sanFor(san, locale)}
                  </bdi>
                  {locale === "fr" ? "\u202f?" : locale === "ar" ? "؟" : "?"}
                </h2>
                <p className="chess-idea">{tr("chessMail.tried")}</p>
              </div>
              <div className="chess-duo">
                <button type="button" className="chess-btn chess-btn--pri" disabled={busy} onClick={() => void send()}>
                  <ChessIcon name="next" />
                  {tr("chessMail.send")}
                </button>
                <button type="button" className="chess-btn" disabled={busy} onClick={() => setTried(null)}>
                  <ChessIcon name="undo" />
                  {tr("chessMail.undo")}
                </button>
              </div>
            </>
          ) : (
            <div role="status">
              <h2 className="chess-xl2">{myTurn ? tr("chessMail.yourTurn") : tr("chessMail.waitFor", { name })}</h2>
              {myTurn && (
                <p className="chess-quiet">
                  {n ? tr("chessMail.played", { name, san: lastMove(g.sans, locale), ago: ago(g.at, tr, locale) }) : tr("chessMail.begins", { name })}
                </p>
              )}
            </div>
          )}
          {err && <Trouble e={err === "signin" ? "gone" : err} tr={tr} />}
          {said && !said.mine && (
            <button type="button" className="chess-told chess-mail-said" onClick={() => setSheet("talk")}>
              {said.x}
            </button>
          )}
          {g.offer === them && (
            <div className="chess-card chess-offer">
              <b>{tr("chessMail.offersDraw", { name })}</b>
              <span className="chess-pair">
                <button type="button" className="chess-btn chess-btn--pri" disabled={busy} onClick={() => void run({ act: "accept" })}>
                  {tr("chessFriend.accept")}
                </button>
                <button type="button" className="chess-btn" disabled={busy} onClick={() => void run({ act: "decline" })}>
                  {tr("chessFriend.refuse")}
                </button>
              </span>
            </div>
          )}
          {!g.over && (
            <div className="chess-row chess-mail-foot">
              <span className="chess-quiet">{tr(myTurn ? "chessMail.leftMe" : "chessMail.leftThem", { t: timeWord(g.left, tr) })}</span>
              <span>
                <button type="button" className="chess-link" disabled={busy || g.offer !== null || n < 2} onClick={() => void run({ act: "offer" })}>
                  {tr(g.offer === g.me ? "chessFriend.offered" : "chessFriend.drawBtn")}
                </button>
                <button type="button" className="chess-link is-danger" onClick={() => setSheet("resign")}>
                  {tr("chess.resign")}
                </button>
              </span>
            </div>
          )}
        </div>
      </div>
      {sheet === "resign" && (
        <Sheet title={tr("chessFriend.resignTitle")} closeLabel={tr("chess.endClose")} onClose={() => setSheet(null)}>
          <p className="chess-idea">{tr("chessMail.resignText", { name })}</p>
          <button
            type="button"
            className="chess-btn chess-btn--danger chess-wide"
            onClick={() => {
              setSheet(null);
              void run({ act: "concede" });
            }}
          >
            <ChessIcon name="flag" />
            {tr("chess.resign")}
          </button>
          <button type="button" className="chess-btn chess-wide" onClick={() => setSheet(null)}>
            {tr("chessFriend.keepOn")}
          </button>
        </Sheet>
      )}
      {sheet === "talk" && <TalkSheet talk={g.talk} ready={!busy} quick={["chessFriend.say1", "chessFriend.say2"]} onSay={(x) => run({ act: "tell", x })} onClose={() => setSheet(null)} tr={tr} />}
    </div>
  );
}
