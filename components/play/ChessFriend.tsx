"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ADDED,
  FRIEND_KEY,
  MINUTES,
  SAY_MAX,
  again,
  boardOf,
  clockText,
  finish,
  flagged,
  hello,
  move,
  newFriend,
  parseFriend,
  parseSaved,
  parseTime,
  pause,
  receive,
  resigned,
  timeLeft,
  timeRef,
  turnOf,
  type Friend,
  type FriendMsg,
  type Over,
  type SavedFriend,
  type TimeControl,
} from "@/lib/chess-friend";
import { START, captured, openingOf, sanFor } from "@/lib/chess-play";
import { moveNumber } from "@/lib/chess-review";
import { DuoLink, duoSupported, fetchIce, openRoom, type DuoError, type DuoRoom, type IceInfo } from "@/lib/client/duo-rtc";
import { newGameId, saveGame } from "@/lib/client/chess-games";
import { keepAwake } from "@/lib/client/wake-lock";
import { recordActivity } from "@/lib/personal";
import { encodeQr, qrPath } from "@/lib/qr";
import { analyse } from "./chess-analysis";
import { ChessBoard, PieceIcon } from "./ChessBoard";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import { BackLink, Crop, Sheet, useTop, type Tr } from "./chess-ui";
import { useMoves } from "./use-moves";

// "#ami": a game with a friend. One picks the time and the colour and sends
// a link ("#ami=<code>"); the other opens it. The browsers then talk
// directly (lib/client/duo-rtc.ts), the server only introduces them. The
// rules of the evening are lib/chess-friend.ts. When one loses the network
// the clocks stop and both go back to the same room, which is how the game
// picks up; a reload does the same from what this browser kept.

const AWAY_S = 60;
const RETRY_MS = 3000;

function load(): SavedFriend | null {
  try {
    return parseSaved(localStorage.getItem(FRIEND_KEY), Date.now());
  } catch {
    return null;
  }
}
function save(s: SavedFriend | null) {
  try {
    if (s) localStorage.setItem(FRIEND_KEY, JSON.stringify(s));
    else localStorage.removeItem(FRIEND_KEY);
  } catch {
    /* storage blocked: a reload loses the game */
  }
}

function Qr({ text, label }: { text: string; label: string }) {
  const qr = useMemo(() => {
    try {
      return encodeQr(text, "M");
    } catch {
      return null;
    }
  }, [text]);
  if (!qr) return null;
  const n = qr.size + 8;
  return (
    <svg className="chess-qr" viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      <path d={qrPath(qr, 4)} fill="#000" />
    </svg>
  );
}

/** The network's side of it: shown before connecting, on both ends. */
function Privacy({ ice, relay, onRelay, tr }: { ice: IceInfo | null; relay: boolean; onRelay: (on: boolean) => void; tr: Tr }) {
  return (
    <>
      <p className="chess-quiet">{tr("chessFriend.direct")}</p>
      {ice?.relay && (
        <label className="chess-switch">
          <span>
            <b>{tr("duo.relay")}</b>
            <small>{tr("duo.relayHint")}</small>
          </span>
          <input type="checkbox" role="switch" checked={relay} onChange={(e) => onRelay(e.target.checked)} />
        </label>
      )}
    </>
  );
}

export function ChessFriend({ code, tr, locale }: { code: string | null; tr: Tr; locale: string }) {
  return code ? <Room key={code} code={code} tr={tr} locale={locale} /> : <Invite tr={tr} />;
}

function Invite({ tr }: { tr: Tr }) {
  const [min, setMin] = useState<number>(10);
  const [inc, setInc] = useState<number>(5);
  const [color, setColor] = useState<"w" | "b" | "random">("w");
  const [ice, setIce] = useState<IceInfo | null>(null);
  const [relay, setRelay] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [saved, setSaved] = useState<SavedFriend | null>(null);
  const top = useTop("invite");
  useEffect(() => {
    // Client-only: what this browser can do, and an evening under way.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaved(load());
    let live = true;
    void fetchIce().then((i) => live && setIce(i));
    return () => {
      live = false;
    };
  }, []);
  const create = async () => {
    setState("busy");
    const time: TimeControl = { min, inc, host: color === "random" ? (Math.random() < 0.5 ? "w" : "b") : color };
    const r = await openRoom("chess", timeRef(time));
    if (!r) return setState("error");
    save({ code: r.code, key: r.key, at: Date.now(), game: null, relay });
    location.hash = `#ami=${r.code}`;
  };
  const i = (MINUTES as readonly number[]).indexOf(min);
  const off = ice !== null && (!ice.ok || !duoSupported());
  return (
    <div className="chess chess-run chess-page chess-narrow" ref={top} data-pagefind-ignore>
      <div className="chess-page-top">
        <BackLink href="#jouer">{tr("chessTrain.tabPlay")}</BackLink>
      </div>
      {saved && (
        <p className="chess-card chess-resume">
          <span>
            <b>{tr("chessFriend.under")}</b>
          </span>
          <a className="chess-btn chess-btn--pri" href={`#ami=${saved.code}`}>
            {tr("chess.resume")}
          </a>
          <button
            type="button"
            className="chess-btn chess-btn--quiet"
            onClick={() => {
              save(null);
              setSaved(null);
            }}
          >
            {tr("chess.discard")}
          </button>
        </p>
      )}
      <h2 className="chess-xl2">{tr("chessFriend.howLong")}</h2>
      <fieldset className="chess-dial">
        <legend className="sr-only">{tr("chessFriend.each")}</legend>
        {MINUTES.map((m, k) => (
          <label key={m} data-far={Math.min(2, Math.abs(k - i))}>
            <input type="radio" name="chess-min" checked={min === m} onChange={() => setMin(m)} />
            {m}
          </label>
        ))}
      </fieldset>
      <p className="chess-dial-sub">
        <b>{tr("chessFriend.each")}</b>
        <small>{tr("chessFriend.atMost", { n: min * 2 })}</small>
      </p>
      <fieldset className="chess-choice is-row">
        <legend>{tr("chessFriend.added")}</legend>
        {ADDED.map((s) => (
          <button key={s} type="button" aria-pressed={inc === s} onClick={() => setInc(s)}>
            {tr("chessFriend.sec", { n: s })}
          </button>
        ))}
      </fieldset>
      <fieldset className="chess-side-pick">
        <legend>{tr("chessFriend.yourColor")}</legend>
        {(["w", "random", "b"] as const).map((c) => (
          <label key={c} className={`is-${c}`}>
            <input type="radio" name="chess-side" checked={color === c} onChange={() => setColor(c)} />
            <span aria-hidden="true">
              {c !== "b" && <PieceIcon piece="wk" />}
              {c !== "w" && <PieceIcon piece="bk" />}
            </span>
            {tr(c === "w" ? "chess.whites" : c === "b" ? "chess.blacks" : "chess.random")}
          </label>
        ))}
      </fieldset>
      <button type="button" className="chess-btn chess-btn--pri chess-wide" disabled={state === "busy" || off} onClick={() => void create()}>
        <ChessIcon name="link" />
        {tr("chessFriend.create")}
      </button>
      {(state === "error" || off) && (
        <p className="chess-error" role="alert">
          {tr(off ? "chessFriend.unavailable" : "chessFriend.noRoom")}
        </p>
      )}
      <p className="chess-quiet">{tr("chessFriend.unrated")}</p>
      <Privacy ice={ice} relay={relay} onRelay={setRelay} tr={tr} />
    </div>
  );
}

const ERRORS: Record<DuoError, string> = { gone: "gone", expired: "gone", full: "full", rate: "noRoom", network: "lost", failed: "failed" };

function Room({ code, tr, locale }: { code: string; tr: Tr; locale: string }) {
  const [room, setRoom] = useState<DuoRoom | null>(null);
  const [ice, setIce] = useState<IceInfo | null>(null);
  const [relay, setRelay] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [linked, setLinked] = useState(false);
  const [err, setErr] = useState<DuoError | "offline" | null>(null);
  const [game, setGameState] = useState<Friend | null>(null);
  const [now, setNow] = useState(0);
  const [awayAt, setAwayAt] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [talk, setTalk] = useState<{ mine: boolean; x: string }[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sheet, setSheet] = useState<"talk" | "resign" | null>(null);
  const [copied, setCopied] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  const top = useTop(`${linked || !!game} ${!!game?.over}`);

  // The connection's callbacks outlive a render: they read these.
  const g = useRef<Friend | null>(null);
  const link = useRef<DuoLink<FriendMsg> | null>(null);
  const role = useRef<"host" | "guest">("guest");
  const mine = useRef<SavedFriend>({ code, key: null, at: 0, game: null, relay: false });
  const go = useRef({ agreed: false, relay: false, ice: null as IceInfo | null, stop: false });
  const kept = useRef(new Set<number>());

  const setGame = useCallback((next: Friend) => {
    const before = g.current;
    g.current = next;
    setGameState(next);
    setNow(Date.now());
    if (next.sans.length !== before?.sans.length) setCursor(null);
    mine.current = { ...mine.current, at: Date.now(), game: pause(next, Date.now()) };
    save(mine.current);
    // Over: into "Mes parties", once, and read by Stockfish.
    if (next.over && next.sans.length && !kept.current.has(next.n)) {
      kept.current.add(next.n);
      if (before?.over) return;
      const id = newGameId();
      saveGame({
        id,
        t: Math.round(Date.now() / 1000),
        level: null,
        opp: tr("chessFriend.friend"),
        color: next.me,
        score: (next.me === "w" ? next.over.white : 1 - next.over.white) as 0 | 0.5 | 1,
        end: `chessFriend.${next.over.how}`,
        start: START,
        sans: next.sans,
        elo: null,
        d: null,
      });
      setLastId(id);
      analyse(id);
      try {
        recordActivity("c");
      } catch {
        /* storage blocked */
      }
    }
  }, [tr]);
  // The latest `connect`, for the retries it plans itself.
  const retry = useRef<() => void>(() => {});

  const connect = useCallback(() => {
    if (go.current.stop) return;
    link.current?.close();
    const ln = new DuoLink<FriendMsg>(
      code,
      mine.current.key,
      {
        room(r) {
          role.current = r.role;
          setRoom(r);
          setErr(null);
          const time = parseTime(r.ref);
          if (!time || r.kind !== "chess") return setErr("gone");
          if (!g.current && mine.current.game) setGame(mine.current.game);
          else if (!g.current && r.role === "host") setGame(newFriend(time, "host"));
          if (go.current.agreed && go.current.ice) ln.start(go.current.ice, go.current.relay);
        },
        peer() {},
        linking() {},
        open() {
          setLinked(true);
          setAwayAt(null);
          setErr(null);
          const time = g.current?.time;
          if (time) ln.send(hello(g.current!, Date.now()));
        },
        closed() {
          setLinked(false);
          setAwayAt(Date.now());
          if (g.current) setGame(pause(g.current, Date.now()));
          setTimeout(() => retry.current(), 400);
        },
        error(e) {
          setLinked(false);
          setErr(e);
          // Gone for good, or somebody else's seat: no use trying again.
          if (e === "gone" || e === "expired" || (e === "full" && !g.current?.sans.length)) return;
          if (g.current || go.current.agreed) setTimeout(() => retry.current(), RETRY_MS);
        },
        message(m) {
          const cur = g.current;
          if (!cur) return;
          if (m.t === "say") {
            setTalk((s) => [...s, { mine: false, x: m.x }]);
            setSaid(m.x);
            return;
          }
          const next = receive(cur, m, role.current, Date.now());
          if (next !== cur) setGame(next);
        },
      },
      parseFriend,
    );
    link.current = ln;
    ln.join();
  }, [code, setGame]);
  useEffect(() => {
    retry.current = connect;
  }, [connect]);

  useEffect(() => {
    const s = load();
    if (s?.code === code) mine.current = s;
    else mine.current = { code, key: null, at: Date.now(), game: null, relay: false };
    if (mine.current.game?.over) kept.current.add(mine.current.game.n);
    // The creator agreed by making the link, a player back from a reload
    // when the game began.
    const known = !!mine.current.key || !!mine.current.game;
    const state = go.current;
    state.stop = false;
    state.agreed = known;
    state.relay = mine.current.relay;
     
    setAgreed(known);
    setRelay(mine.current.relay);
    let live = true;
    void fetchIce().then((i) => {
      if (!live) return;
      setIce(i);
      state.ice = i;
      if (!i.ok || !duoSupported()) return setErr("offline");
      connect();
    });
    const bye = () => link.current?.close();
    // Back from the browser's page cache: the link was closed on the way out.
    const back = (e: PageTransitionEvent) => e.persisted && connect();
    window.addEventListener("pagehide", bye);
    window.addEventListener("pageshow", back);
    return () => {
      live = false;
      state.stop = true;
      window.removeEventListener("pagehide", bye);
      window.removeEventListener("pageshow", back);
      link.current?.close();
    };
  }, [code, connect]);

  const over = !!game?.over;
  const playing = !!game && !over;
  useEffect(() => {
    if (!linked || !playing) return;
    return keepAwake();
  }, [linked, playing]);

  const end = useCallback(
    (o: Over) => {
      const cur = g.current;
      if (!cur || cur.over) return;
      link.current?.send({ t: "over", n: cur.n, over: o });
      setGame(finish(cur, o));
    },
    [setGame],
  );

  // The clocks: this side's own time-out is announced; the other one's is
  // claimed when they said nothing for three seconds.
  useEffect(() => {
    if (!playing && awayAt === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const cur = g.current;
      if (!cur || cur.over || cur.since === null) return;
      const side = turnOf(cur);
      if (timeLeft(cur, side, t) > 0) return;
      if (side === cur.me || t - cur.since > cur.left[side] + 3000) end(flagged(cur, side));
    }, 200);
    return () => clearInterval(id);
  }, [playing, awayAt, end]);

  useEffect(() => {
    if (!said) return;
    const id = setTimeout(() => setSaid(null), 6000);
    return () => clearTimeout(id);
  }, [said]);

  const pos = useMemo(() => boardOf((game?.sans ?? []).slice(0, cursor ?? undefined)), [game?.sans, cursor]);
  const myTurn = playing && linked && cursor === null && turnOf(game!) === game!.me;
  const input = useMoves(pos, game?.me ?? "w", myTurn, (uci) => {
    const cur = g.current!;
    const t = Date.now();
    const san = pos.moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion ?? "") === uci)?.san;
    if (!san) return;
    const ms = Math.round(timeLeft(cur, cur.me, t));
    const next = move(cur, san, ms, t);
    if (next === cur) return;
    link.current?.send({ t: "mv", n: cur.n, i: cur.sans.length, san, ms });
    setGame(next);
  });

  const url = typeof location === "undefined" ? "" : `${location.origin}/echecs/#ami=${code}`;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ url, title: tr("chessFriend.shareTitle") });
      else await copy();
    } catch {
      /* closed without sharing */
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link stays selectable */
    }
  };
  const accept = () => {
    const time = parseTime(room?.ref);
    if (!time || !go.current.ice) return;
    go.current.agreed = true;
    go.current.relay = relay;
    mine.current = { ...mine.current, relay };
    setAgreed(true);
    setGame(newFriend(time, role.current));
    link.current?.start(go.current.ice, relay);
  };
  const quit = () => {
    go.current.stop = true;
    link.current?.close();
    save(null);
    location.hash = "#jouer";
  };

  // --- before the game -------------------------------------------------------
  const time = game?.time ?? parseTime(room?.ref);
  const dead = err === "gone" || err === "expired" || err === "offline" || (err === "full" && !game?.sans.length);
  if (dead && !over)
    return (
      <div className="chess chess-run chess-page chess-narrow" ref={top} data-pagefind-ignore>
        <div className="chess-page-top">
          <BackLink href="#jouer">{tr("chessTrain.tabPlay")}</BackLink>
        </div>
        <h2 className="chess-xl2">{tr("chessFriend.noGame")}</h2>
        <p className="chess-idea" role="alert">
          {tr(err === "offline" ? "chessFriend.unavailable" : `chessFriend.e_${ERRORS[err as DuoError]}`)}
        </p>
        <button
          type="button"
          className="chess-btn chess-btn--pri chess-wide"
          onClick={() => {
            save(null);
            location.hash = "#ami";
          }}
        >
          {tr("chessFriend.newLink")}
        </button>
      </div>
    );
  if (!room || !time) return <p className="chess chess-run chess-quiet">{tr("chessFriend.joining")}</p>;

  if (!agreed) {
    const me = time.host === "w" ? "b" : "w";
    return (
      <div className="chess chess-run chess-page chess-narrow chess-invited" ref={top} data-pagefind-ignore>
        <div className="chess-invited-king" aria-hidden="true">
          <PieceIcon piece={`${me}k`} />
        </div>
        <h2 className="chess-xl2">{tr("chessFriend.invited")}</h2>
        <p className="chess-idea">{tr(me === "w" ? "chessFriend.youWhite" : "chessFriend.youBlack")}</p>
        <p className="chess-plan-figures">
          <span>
            <b>{time.min}</b>
            <small>{tr("chessFriend.each")}</small>
          </span>
          <span>
            <b dir="ltr">+{time.inc}</b>
            <small>{tr("chessFriend.perMove")}</small>
          </span>
          <span>
            <b>0</b>
            <small>{tr("chessFriend.accounts")}</small>
          </span>
        </p>
        <button type="button" className="chess-btn chess-btn--pri chess-wide" onClick={accept}>
          {tr("chessFriend.join")}
        </button>
        <a className="chess-btn chess-btn--quiet chess-wide" href="#jouer">
          {tr("chessFriend.notNow")}
        </a>
        <Privacy ice={ice} relay={relay} onRelay={setRelay} tr={tr} />
      </div>
    );
  }

  if (!game || (!game.sans.length && !linked && !game.n && !over))
    return (
      <div className="chess chess-run chess-page chess-narrow" ref={top} data-pagefind-ignore>
        <div className="chess-page-top">
          <button type="button" className="chess-round-btn" aria-label={tr("chessFriend.cancel")} onClick={quit}>
            <ChessIcon name="x" />
          </button>
        </div>
        {room.role === "host" ? (
          <>
            <h2 className="chess-xl2">{tr("chessFriend.sendLink")}</h2>
            <Qr text={url} label={tr("chessFriend.qr")} />
            <p className="chess-url" dir="ltr">
              {url.replace(/^https?:\/\//, "")}
            </p>
            <div className="chess-duo">
              <button type="button" className="chess-btn chess-btn--pri" onClick={() => void share()}>
                <ChessIcon name="next" />
                {tr("chessFriend.share")}
              </button>
              <button type="button" className="chess-btn" onClick={() => void copy()}>
                <ChessIcon name={copied ? "ok" : "copy"} />
                {tr(copied ? "chess.copied" : "chessFriend.copy")}
              </button>
            </div>
          </>
        ) : (
          <h2 className="chess-xl2">{tr("chessFriend.joining")}</h2>
        )}
        <div className="chess-seats">
          <span>
            <i>
              <PieceIcon piece={`${game?.me ?? "w"}k`} />
            </i>
            <b>{tr("chess.you")}</b>
          </span>
          <span className="is-empty">
            <i>
              <PieceIcon piece={`${game?.me === "b" ? "w" : "b"}k`} />
            </i>
            <small role="status">{tr("chessFriend.waiting")}</small>
          </span>
        </div>
        {err && (
          <p className="chess-error" role="alert">
            {tr(`chessFriend.e_${ERRORS[err as DuoError]}`)}
          </p>
        )}
        <p className="chess-row chess-quiet">
          <span>
            <ChessIcon name="clock" /> {tr("chessFriend.timing", { m: time.min, s: time.inc })}
          </span>
          <span>{tr("chessFriend.lasts")}</span>
        </p>
      </div>
    );

  // --- the table ---------------------------------------------------------------
  const them = game.me === "w" ? "b" : "w";
  const at = now || game.since || 0;
  const taken = captured(pos.fen());
  const shown = cursor ?? game.sans.length;
  const last = shown ? pos.history({ verbose: true }).at(-1) : null;
  const flip = game.me === "b";
  const name = tr("chessFriend.friend");
  const color = (c: "w" | "b") => tr(c === "w" ? "chess.whites" : "chess.blacks");
  const away = !linked && awayAt !== null && !over;
  const wait = away ? Math.max(0, AWAY_S - Math.floor((at - awayAt) / 1000)) : 0;
  const lost = (side: "w" | "b") => {
    const took = side === "w" ? taken.w : taken.b;
    return (
      <span className="chess-taken" aria-label={tr("chess.taken")}>
        {took.map((p, i) => (
          <PieceIcon key={i} piece={(side === "w" ? "b" : "w") + p} />
        ))}
      </span>
    );
  };

  function say(x: string) {
    const v = x.trim().slice(0, SAY_MAX);
    if (!v || !linked) return;
    link.current?.send({ t: "say", x: v });
    setTalk((s) => [...s, { mine: true, x: v }]);
    setText("");
  }
  const talkSheet = sheet === "talk" && (
    <Sheet title={tr("chessFriend.message")} closeLabel={tr("chess.endClose")} onClose={() => setSheet(null)}>
      <div className="chess-talk" role="log">
        {talk.map((x, i) => (
          <p key={i} className={x.mine ? "chess-asked" : "chess-told"}>
            {x.x}
          </p>
        ))}
      </div>
      <p className="chess-suggest">
        {(["say1", "say2", "say3", "say4"] as const).map((k) => (
          <button key={k} type="button" className="chess-chip-btn" disabled={!linked} onClick={() => say(tr(`chessFriend.${k}`))}>
            {tr(`chessFriend.${k}`)}
          </button>
        ))}
      </p>
      <form
        className="chess-ask"
        onSubmit={(e) => {
          e.preventDefault();
          say(text);
        }}
      >
        <input value={text} maxLength={SAY_MAX} placeholder={tr("chessFriend.yourMessage")} aria-label={tr("chessFriend.yourMessage")} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="chess-round-btn is-pri" aria-label={tr("chessCoach.send")} disabled={!linked || !text.trim()}>
          <ChessIcon name="next" />
        </button>
      </form>
    </Sheet>
  );

  if (over) {
    const score = game.me === "w" ? game.over!.white : 1 - game.over!.white;
    const how = game.over!.how;
    return (
      <div className="chess chess-run chess-page chess-narrow chess-evening" ref={top} data-pagefind-ignore>
        <div className="chess-page-top">
          <button type="button" className="chess-round-btn" aria-label={tr("chessFriend.leave")} onClick={quit}>
            <ChessIcon name="x" />
          </button>
          <span className={`chess-chip${linked ? " is-ok" : ""}`}>
            <ChessIcon name="link" />
            {tr(linked ? "chessFriend.still" : "chessFriend.awayShort")}
          </span>
        </div>
        <p className="chess-score">
          <span className={score >= 0.5 ? "is-up" : undefined}>
            <b>{game.tally[0].toLocaleString(locale)}</b>
            <small>{tr("chess.you")}</small>
          </span>
          <span>
            <b>{game.tally[1].toLocaleString(locale)}</b>
            <small>{name}</small>
          </span>
        </p>
        <div className="chess-evening-last">
          <Crop fen={pos.fen()} flip={flip} rows={[0, 8]} mark={last ? [last.from, last.to] : undefined} />
          <span>
            <h2 className="chess-big">{tr(score === 1 ? "chess.endWin" : score === 0 ? "chess.endLoss" : "chess.endDraw")}</h2>
            <p>{tr(`chessFriend.${how}`)}</p>
          </span>
        </div>
        <button
          type="button"
          className="chess-btn chess-btn--pri chess-wide"
          disabled={!linked || game.again.mine}
          onClick={() => {
            link.current?.send({ t: "again", n: game.n });
            setGame(again(game, "mine", role.current));
          }}
        >
          <ChessIcon name="rep" />
          {tr(game.again.mine ? "chessFriend.waitAgain" : them === "w" ? "chessFriend.againWhite" : "chessFriend.againBlack")}
        </button>
        {game.again.theirs && !game.again.mine && <p role="status">{tr("chessFriend.theyWant")}</p>}
        <div className="chess-pair">
          <a className="chess-btn" href={lastId ? `#partie=${lastId}` : "#parties"}>
            <ChessIcon name="eye" />
            {tr("chess.review")}
          </a>
          <button type="button" className="chess-btn" onClick={() => setSheet("talk")}>
            <ChessIcon name="chat" />
            {tr("chessFriend.message")}
          </button>
        </div>
        <h3 className="chess-kicker">{tr("chessFriend.evening")}</h3>
        <ol className="chess-evening-log">
          {[...game.log].reverse().map((x) => {
            const s = x.me === "w" ? x.over.white : 1 - x.over.white;
            return (
              <li key={x.n}>
                <b className={s === 1 ? "is-up" : s === 0 ? "is-down" : undefined}>{s === 0.5 ? "½" : s}</b>
                <i className={`chess-dot is-${x.me}`} aria-hidden="true" />
                <span>
                  <b>{tr(`chessFriend.${x.over.how}`)}</b>
                  <small>
                    {color(x.me)}, {tr("chessFriend.movesN", { n: Math.ceil(x.plies / 2) })}
                  </small>
                </span>
              </li>
            );
          })}
        </ol>
        <p className="chess-quiet">{tr("chessFriend.kept")}</p>
        {talkSheet}
      </div>
    );
  }

  const opening = openingOf(game.sans, locale);
  const myTime = timeLeft(game, game.me, at);
  return (
    <div className="chess chess-run chess-friend" ref={top} data-pagefind-ignore>
      <div className="chess-problem">
        <div className="chess-main">
          <div className="chess-friend-row">
            <span className="chess-avatar" aria-hidden="true">
              <PieceIcon piece={`${them}k`} />
            </span>
            <span className="chess-player-name">
              <b>
                {name} <small>{color(them)}</small>
              </b>
              {lost(them)}
            </span>
            <time className={turnOf(game) === them && !away ? "is-on" : undefined}>{clockText(timeLeft(game, them, at))}</time>
          </div>
          <div className={`chess-friend-board${away ? " is-away" : ""}`}>
            <ChessBoard
              pos={pos}
              flip={flip}
              label={tr("chess.boardAria")}
              squareLabel={squareName(tr)}
              last={last ? { from: last.from, to: last.to } : null}
              {...input}
            />
            {away && (
              <div className="chess-away" role="status">
                <b>{wait || ""}</b>
                <span>{tr(wait ? "chessFriend.toReturn" : "chessFriend.notBack")}</span>
              </div>
            )}
            {said && !away && (
              <p className="chess-said" role="status">
                {said}
              </p>
            )}
          </div>
        </div>
        <div className="chess-problem-side">
          <p className="chess-rail" dir="ltr">
            {game.sans.slice(-40).map((s, k) => {
              const i = Math.max(0, game.sans.length - 40) + k;
              return (
                <button key={i} type="button" aria-current={i + 1 === shown ? "step" : undefined} onClick={() => setCursor(i + 1 === game.sans.length ? null : i + 1)}>
                  {i % 2 === 0 && moveNumber(START, i)}
                  {sanFor(s, locale)}
                </button>
              );
            })}
          </p>
          {away ? (
            <>
              <h2 className="chess-xl2">{tr("chessFriend.awayTitle")}</h2>
              <p className="chess-idea">{tr("chessFriend.awayText")}</p>
              <div className="chess-pair">
                <button type="button" className="chess-btn" onClick={() => void share()}>
                  <ChessIcon name="link" />
                  {tr(copied ? "chess.copied" : "chessFriend.resend")}
                </button>
                <button type="button" className="chess-btn" disabled={wait > 0} onClick={() => setGame(finish(game, { white: 0.5, how: "left" }))}>
                  <ChessIcon name="half" />
                  {tr("chessFriend.callDraw")}
                </button>
              </div>
              {wait === 0 && (
                <button type="button" className="chess-link" onClick={() => setGame(finish(game, { white: game.me === "w" ? 1 : 0, how: "left" }))}>
                  {tr("chessFriend.callWin")}
                </button>
              )}
            </>
          ) : (
            <>
              <div className="chess-friend-me">
                <time className={turnOf(game) === game.me ? "is-on" : undefined}>{clockText(myTime)}</time>
                <span>
                  <strong role="status">
                    {tr(cursor !== null ? "chess.browsing" : !linked ? "chessFriend.joining" : myTurn ? (pos.inCheck() ? "chess.check" : "chess.yourTurn") : "chessFriend.theirTurn")}
                  </strong>
                  {lost(game.me)}
                </span>
              </div>
              <span className="chess-bar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, (100 * myTime) / (game.time.min * 60_000))}%` }} />
              </span>
              {opening && <p className="chess-quiet">{opening}</p>}
              {cursor !== null && (
                <button type="button" className="chess-btn chess-wide" onClick={() => setCursor(null)}>
                  {tr("chess.backToGame")}
                </button>
              )}
              {game.offer === "theirs" && (
                <div className="chess-card chess-offer" role="alert">
                  <b>{tr("chessFriend.offersDraw")}</b>
                  <span className="chess-pair">
                    <button type="button" className="chess-btn chess-btn--pri" onClick={() => end({ white: 0.5, how: "agreed" })}>
                      {tr("chessFriend.accept")}
                    </button>
                    <button
                      type="button"
                      className="chess-btn"
                      onClick={() => {
                        link.current?.send({ t: "draw", n: game.n, what: "no" });
                        setGame({ ...game, offer: null });
                      }}
                    >
                      {tr("chessFriend.refuse")}
                    </button>
                  </span>
                </div>
              )}
              <div className="chess-friend-acts">
                <button type="button" className="chess-btn" onClick={() => setSheet("talk")}>
                  <ChessIcon name="chat" />
                  {tr("chessFriend.message")}
                </button>
                <button
                  type="button"
                  className="chess-btn"
                  disabled={!linked || game.offer !== null || game.sans.length < 2}
                  onClick={() => {
                    link.current?.send({ t: "draw", n: game.n, what: "offer" });
                    setGame({ ...game, offer: "mine" });
                  }}
                >
                  <ChessIcon name="half" />
                  {tr(game.offer === "mine" ? "chessFriend.offered" : "chessFriend.drawBtn")}
                </button>
                <button type="button" className="chess-link is-danger" disabled={!linked} onClick={() => setSheet("resign")}>
                  {tr("chess.resign")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {sheet === "resign" && (
        <Sheet title={tr("chessFriend.resignTitle")} closeLabel={tr("chess.endClose")} onClose={() => setSheet(null)}>
          <p className="chess-idea">{tr("chessFriend.resignText")}</p>
          <button
            type="button"
            className="chess-btn chess-btn--danger chess-wide"
            onClick={() => {
              setSheet(null);
              end(resigned(game.me));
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
      {talkSheet}
    </div>
  );
}
