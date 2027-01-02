"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Chess, type Square } from "chess.js";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/client/use-locale";
import { recordActivity } from "@/lib/personal";
import { newGameId, saveGame, useGames } from "@/lib/client/chess-games";
import { plyOffset } from "@/lib/chess-review";
import { analyse, useAnalysis } from "./chess-analysis";
import { GameRow } from "./ChessGames";
import { Waiting } from "./ChessGame";
import { ChessIcon } from "./chess-icons";
import { squareName } from "./chess-labels";
import {
  ELO_KEY,
  GAME_KEY,
  LEVELS,
  PREFS_KEY,
  canWinOnTime,
  captured,
  evalLabel,
  evalShare,
  hintOf,
  hintTopic,
  levelFor,
  openingOf,
  START,
  parseElo,
  parsePrefs,
  parseSavedGame,
  sanFor,
  updateElo,
  whiteScore,
  type ChessPrefs,
  type ChessTopic,
  type EloRecord,
  type HintKind,
  type Level,
  type SavedGame,
  LAST_KEY,
  parseLast,
  pushLast,
  type LastGame,
} from "@/lib/chess-play";
import { SCENES } from "@/lib/deco-art";
import { parseFrom } from "@/lib/chess-positions";
import { MailWaiting } from "./ChessMail";
import { ChessBoard, PieceIcon } from "./ChessBoard";
import { Engine, FULL_STRENGTH } from "./chess-engine";
import { ClockFace, MyClock, TimeSetup } from "./ChessClock";
import { Sheet } from "./chess-ui";
import { botDelay, clockLeft, newClock, pressClock, startClock, stopClock, type Clock } from "@/lib/chess-clock";
import { canVibrate, playChess, tellMove } from "@/lib/client/chess-sound";
import { keepAwake } from "@/lib/client/wake-lock";

// /echecs/: a game against Stockfish (components/play/chess-engine.ts, in the
// browser). Three moments:
// - the setup: the reader's Elo and its line, the five levels as cards (the
//   one nearest the Elo marked), the colour, a game left in progress;
// - the table: the board between the two players (pieces taken, whose move),
//   the evaluation bar, the moves (browsable), the opening's name, a coach
//   whose hints go from an idea to the square to the move, take-back, flip,
//   PGN. A hint, a take-back or a replay makes the game unrated. With a
//   clock (ChessClock.tsx, picked on "#pendule") there is no take-back, and
//   Stockfish takes its time (lib/chess-clock.ts botDelay);
// - the end: the result, and the game kept in "Mes parties"
//   (ChessGames.tsx) while Stockfish reads it (chess-analysis.ts).

const BOT_ICON: Record<string, string> = {
  debutant: "p",
  facile: "n",
  moyen: "b",
  fort: "r",
  expert: "q",
};

interface Hint {
  step: 1 | 2 | 3;
  kind: HintKind;
  piece: string;
  from: string;
  to: string;
  mateIn: number;
  topic: ChessTopic;
  /** Put away; asking again on the same board shows it back. */
  hidden?: boolean;
}

type Notes = Partial<Record<ChessTopic, { href: string; title: string }>>;

function read<T>(key: string, parse: (raw: string | null) => T): T {
  try {
    return parse(localStorage.getItem(key));
  } catch {
    return parse(null);
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: nothing kept */
  }
}

/** Position after the first `n` moves of a game. */
function replay(start: string, sans: readonly string[], n = sans.length): Chess {
  const c = new Chess(start);
  for (const m of sans.slice(0, n)) c.move(m);
  return c;
}

function pickColor(pref: ChessPrefs["color"]): "w" | "b" {
  if (pref !== "random") return pref;
  return Math.random() < 0.5 ? "w" : "b";
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(hi - lo, 40);
  const pts = values
    .map((v, i) => `${((i / (values.length - 1)) * 150).toFixed(1)},${(36 - ((v - lo) / span) * 32).toFixed(1)}`)
    .join(" ");
  return (
    <svg className="chess-spark" viewBox="0 0 150 40" aria-hidden="true" preserveAspectRatio="none">
      <polyline points={pts} />
    </svg>
  );
}

/** Twenty-four bits of confetti, placed by their index (the same on every
 *  render, so React never redraws them mid-fall). */
const CONFETTI = Array.from({ length: 24 }, (_, i) => ({
  x: (i * 37) % 100,
  delay: ((i * 7) % 10) / 20,
  turn: (i % 2 ? 1 : -1) * (180 + ((i * 53) % 360)),
  hue: ["var(--garden)", "#d6b23e", "#c8462a", "#2d6cc0", "#8a5bd6"][i % 5],
}));

/**
 * The end of a game, over the board: a win throws confetti and lifts the
 * reader's king, a loss tips it over, a draw sets two kings side by side.
 * The result and the rating change, then "review" or "play again"; closing
 * it leaves the final position and the panel (with the same buttons) as
 * they were. Without motion (prefers-reduced-motion) it simply appears.
 */
function EndOfGame(props: {
  score: 0 | 0.5 | 1;
  title: string;
  detail: string;
  elo: string;
  king: string;
  closeLabel: string;
  reviewLabel: string | null;
  againLabel: string;
  onClose: () => void;
  onReview: () => void;
  onAgain: () => void;
}) {
  const tone = props.score === 1 ? "win" : props.score === 0 ? "loss" : "draw";
  const ref = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className={`chess-end is-${tone}`} role="dialog" aria-modal="false" aria-labelledby="chess-end-title" tabIndex={-1} ref={ref}>
      {tone === "win" && (
        <div className="chess-confetti" aria-hidden="true">
          {CONFETTI.map((c, i) => (
            <i
              key={i}
              style={
                {
                  "--x": `${c.x}%`,
                  "--d": `${c.delay}s`,
                  "--r": `${c.turn}deg`,
                  "--c": c.hue,
                } as CSSProperties
              }
            />
          ))}
        </div>
      )}
      <div className="chess-end-card">
        <button type="button" className="chess-end-x" aria-label={props.closeLabel} onClick={props.onClose}>
          ×
        </button>
        <span className="chess-end-kings" aria-hidden="true">
          <PieceIcon piece={props.king} className="chess-end-king" />
          {tone === "draw" && <PieceIcon piece={(props.king[0] === "w" ? "b" : "w") + "k"} className="chess-end-king is-other" />}
        </span>
        <h2 id="chess-end-title">{props.title}</h2>
        <p className="chess-end-detail">{props.detail}</p>
        <p className="chess-end-elo">{props.elo}</p>
        <div className="chess-end-btns">
          {props.reviewLabel && (
            <button type="button" className="chess-btn chess-btn--pri" onClick={props.onReview}>
              {props.reviewLabel}
            </button>
          )}
          <button type="button" className="chess-btn" onClick={props.onAgain}>
            {props.againLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ChessPlay({ notes }: { notes: Notes }) {
  const locale = useLocale();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => t(k, v, locale), [locale]);

  const game = useRef<Chess>(new Chess());
  const engine = useRef<Engine | null>(null);
  const over = useRef(false);
  // Bumped by each new game: an engine answer for an older one is dropped.
  const gen = useRef(0);
  // What the engine callbacks need of the game being played, set by begin()
  // before they run (the state copies land a render later).
  const levelRef = useRef<Level>(LEVELS[1]);
  const colorRef = useRef<"w" | "b">("w");
  const unratedRef = useRef(false);
  const startRef = useRef(START);
  // A game opened from a note's board while another one is saved: that one
  // is kept, and this one isn't written over it.
  const asideRef = useRef(false);

  const [phase, setPhase] = useState<"setup" | "play" | "over">("setup");
  const [rec, setRec] = useState<EloRecord | null>(null);
  const [last, setLast] = useState<LastGame[] | null>(null);
  const [prefs, setPrefs] = useState<ChessPrefs>(() => parsePrefs(null));
  const [level, setLevel] = useState<Level>(LEVELS[1]);
  const [color, setColor] = useState<"w" | "b">("w");
  const [saved, setSaved] = useState<SavedGame | null>(null);
  const [start, setStart] = useState(START);
  const [sans, setSans] = useState<string[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [sel, setSel] = useState<Square | null>(null);
  /** The clock of the game, null without one; the ref is for the engine's
   *  answers, which outlive a render. */
  const [clock, setClockState] = useState<Clock | null>(null);
  const clockRef = useRef<Clock | null>(null);
  const setClock = useCallback((c: Clock | null) => {
    clockRef.current = c;
    setClockState(c);
  }, []);
  const [timing, setTiming] = useState(false);
  const [options, setOptions] = useState(false);
  const [sure, setSure] = useState(false);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [ready, setReady] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [evals, setEvals] = useState<Record<number, number>>({});
  const [unrated, setUnrated] = useState(false);
  const [hint, setHint] = useState<Hint | null>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [result, setResult] = useState<null | {
    score: 0 | 0.5 | 1;
    key: string;
    delta: number | null;
    elo: number;
  }>(null);
  /** The record of the game just played (lib/chess-records.ts), null when
   *  it had no move. */
  const [gameId, setGameId] = useState<string | null>(null);
  /** Hints asked in this game: the first one is free. */
  const hints = useRef(0);
  const [copied, setCopied] = useState(false);
  /** The end of the game, shown over the board until closed. */
  const [endShown, setEndShown] = useState(false);
  const kept = useGames().games;
  const reading = useAnalysis(gameId ?? "");
  const analysis = { ...reading, done: !!kept.find((g) => g.id === gameId)?.sum };

  useEffect(() => {
    const r = read(ELO_KEY, parseElo);
    setRec(r);
    setLevel(levelFor(r.elo));
    setPrefs(read(PREFS_KEY, parsePrefs));
    setSaved(read(GAME_KEY, parseSavedGame));
    setLast(read(LAST_KEY, parseLast));
    return () => engine.current?.stop();
  }, []);

  // "#pendule": the time to play, its own address so that "back" leaves it.
  useEffect(() => {
    const look = () => setTiming(location.hash === "#pendule");
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);

  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const savePrefs = (p: Partial<ChessPrefs>) => {
    setPrefs((old) => {
      const next = { ...old, ...p };
      write(PREFS_KEY, next);
      return next;
    });
  };

  const boot = useCallback(async () => {
    if (engine.current) return engine.current;
    setReady("loading");
    try {
      const e = new Engine();
      await e.init();
      engine.current = e;
      setReady("ok");
      return e;
    } catch {
      setReady("error");
      return null;
    }
  }, []);

  // --- the game ------------------------------------------------------------

  const finish = useCallback((score: 0 | 0.5 | 1, key: string) => {
    if (over.current) return;
    over.current = true;
    if (clockRef.current) setClock(stopClock(clockRef.current, Date.now()));
    if (prefsRef.current.sound && !game.current.isCheckmate()) playChess("end");
    const before = read(ELO_KEY, parseElo);
    let delta: number | null = null;
    let after = before;
    if (!unratedRef.current) {
      after = updateElo(before, levelRef.current.elo, score);
      delta = after.elo - before.elo;
      write(ELO_KEY, after);
    }
    try {
      recordActivity("c");
    } catch {
      /* storage blocked */
    }
    const games = pushLast(read(LAST_KEY, parseLast), {
      t: Math.round(Date.now() / 1000),
      level: levelRef.current.id,
      score,
      elo: delta === null ? null : after.elo,
      d: delta,
    });
    write(LAST_KEY, games);
    setLast(games);
    // Kept whole, and read by Stockfish straight away: "Mes parties".
    const played = game.current.history();
    if (played.length) {
      const id = newGameId();
      saveGame({
        id,
        t: Math.round(Date.now() / 1000),
        level: levelRef.current.id,
        color: colorRef.current,
        score,
        end: key,
        start: startRef.current,
        sans: played,
        elo: delta === null ? null : after.elo,
        d: delta,
      });
      analyse(id, true);
      setGameId(id);
    }
    if (!asideRef.current) {
      write(GAME_KEY, null);
      setSaved(null);
    }
    setRec(after);
    setResult({ score, key, delta, elo: after.elo });
    setEndShown(true);
    setOptions(false);
    setSure(false);
    setThinking(false);
    setSel(null);
    setHint(null);
    setPhase("over");
  }, [setClock]);

  const checkEnd = useCallback(() => {
    const g = game.current;
    if (!g.isGameOver()) return false;
    const mine = g.turn() === colorRef.current;
    if (g.isCheckmate()) finish(mine ? 0 : 1, mine ? "chess.lostMate" : "chess.wonMate");
    else finish(0.5, g.isStalemate() ? "chess.stalemate" : "chess.draw");
    return true;
  }, [finish]);

  /** The live position's score for the bar, once per move of the reader. */
  const evaluate = useCallback(async () => {
    if (!prefs.eval) return;
    const e = await boot();
    const g = game.current;
    if (!e) return;
    const my = gen.current;
    const ply = g.history().length;
    const fen = g.fen();
    const { score } = await e.go(fen, { depth: 10 });
    if (my !== gen.current) return;
    setEvals((old) => ({
      ...old,
      [ply]: whiteScore(score, fen.split(" ")[1] as "w" | "b"),
    }));
  }, [boot, prefs.eval]);

  const engineMove = useCallback(async () => {
    const my = gen.current;
    setThinking(true);
    const e = await boot();
    if (my !== gen.current || over.current) return;
    if (!e) {
      // No engine, no game: its clock must not run out into a win.
      setThinking(false);
      if (clockRef.current) setClock(stopClock(clockRef.current, Date.now()));
      return;
    }
    const g = game.current;
    const lv = levelRef.current;
    const asked = Date.now();
    const c = clockRef.current;
    const left = c ? clockLeft(c, g.turn(), asked) : 0;
    const wait = c ? botDelay(left, c.inc, g.history().length, g.moves().length === 1, Math.random()) : 0;
    const { best } = await e.go(g.fen(), c && lv.movetime ? { ...lv, movetime: Math.max(30, Math.min(lv.movetime, left / 10)) } : lv, {
      ...FULL_STRENGTH,
      ...lv.options,
    });
    const rest = wait - (Date.now() - asked);
    if (rest > 0) await new Promise((ok) => setTimeout(ok, rest));
    if (my !== gen.current || over.current) return;
    setThinking(false);
    if (!best) return;
    try {
      g.move({
        from: best.slice(0, 2),
        to: best.slice(2, 4),
        promotion: best[4] ?? "q",
      });
    } catch {
      return;
    }
    if (clockRef.current) setClock(pressClock(clockRef.current, Date.now()));
    setSans(g.history());
    tellMove(g.history().at(-1)!, false, prefsRef.current);
    if (!checkEnd()) void evaluate();
  }, [boot, checkEnd, evaluate, setClock]);

  // Keep the game in progress, to pick it up after leaving the page. The
  // clock is written stopped: it goes on from there.
  const keep = useCallback(() => {
    if (over.current || asideRef.current) return null;
    const g = {
      level: levelRef.current.id,
      color: colorRef.current,
      start: startRef.current,
      sans: game.current.history(),
      unrated: unratedRef.current,
      clock: clockRef.current && stopClock(clockRef.current, Date.now()),
    } satisfies SavedGame;
    write(GAME_KEY, g);
    return g;
  }, []);
  useEffect(() => {
    if (phase !== "play") return;
    keep();
    window.addEventListener("pagehide", keep);
    return () => window.removeEventListener("pagehide", keep);
  }, [phase, sans, unrated, clock, keep]);

  // Out of time: lost, or a draw when the other side has its king alone.
  useEffect(() => {
    if (phase !== "play" || !clock || clock.since === null) return;
    const side = clock.turn;
    const id = setTimeout(
      () => {
        if (clockRef.current !== clock) return;
        const mine = side === colorRef.current;
        if (!canWinOnTime(game.current.fen(), side === "w" ? "b" : "w")) finish(0.5, "chess.flagDraw");
        else finish(mine ? 0 : 1, mine ? "chess.flagLost" : "chess.flagWon");
      },
      clockLeft(clock, side, Date.now()) + 20,
    );
    return () => clearTimeout(id);
  }, [phase, clock, finish]);
  const timed = phase === "play" && !!clock;
  useEffect(() => (timed ? keepAwake() : undefined), [timed]);

  /** Back to the setup; the game waits there. */
  const quit = () => {
    const g = keep();
    gen.current++;
    setClock(null);
    if (g) setSaved(g.sans.length ? g : null);
    if (g && !g.sans.length) write(GAME_KEY, null);
    setThinking(false);
    setHint(null);
    setPhase("setup");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const begin = (opts: { level: Level; color: "w" | "b"; start: string; sans: string[]; unrated: boolean; aside?: boolean; clock?: Clock | null }) => {
    gen.current++;
    asideRef.current = !!opts.aside;
    const g = new Chess(opts.start);
    for (const m of opts.sans) g.move(m);
    game.current = g;
    over.current = false;
    levelRef.current = opts.level;
    colorRef.current = opts.color;
    unratedRef.current = opts.unrated;
    setClock(opts.clock ? (opts.sans.length ? startClock(opts.clock, Date.now()) : opts.clock) : null);
    setOptions(false);
    setLevel(opts.level);
    setColor(opts.color);
    setStart(opts.start);
    setSans(g.history());
    setCursor(null);
    setFlipped(false);
    setSel(null);
    setPromo(null);
    setThinking(false);
    setEvals({});
    setUnrated(opts.unrated);
    setHint(null);
    setResult(null);
    setEndShown(false);
    setGameId(null);
    hints.current = 0;
    startRef.current = opts.start;
    setPhase("play");
    requestAnimationFrame(() => {
      // On a phone the site's bars are gone; on a computer, past its title.
      if (window.innerWidth < 980) window.scrollTo({ top: 0, behavior: "instant" });
      else document.querySelector(".chess-table")?.scrollIntoView({ block: "start", behavior: "instant" });
    });
    if (g.turn() !== opts.color) void engineMove();
    else void evaluate();
  };

  const newGame = () => {
    begin({
      level,
      color: pickColor(prefs.color),
      start: START,
      sans: [],
      unrated: false,
      clock: prefs.timed ? newClock(prefs.time) : null,
    });
  };
  const replayLevel = () => begin({ level, color, start: START, sans: [], unrated: false, clock: clock && newClock(clock) });

  const resume = () => {
    if (!saved) return;
    begin({
      level: LEVELS.find((l) => l.id === saved.level) ?? LEVELS[0],
      color: saved.color,
      start: saved.start,
      sans: saved.sans,
      unrated: saved.unrated,
      clock: saved.clock,
    });
  };

  // Links from the home's chess card: "#reprendre" picks the saved game
  // up, "#jouer=<level>" starts a new one at that level; and from a note's
  // board, "#depuis=…" goes on from its position, unrated. Read once, after
  // the saved game and the Elo are in, then dropped from the address. The
  // other hashes are the training tab's (ChessHub.tsx): left alone.
  const fromHash = useRef(false);
  useEffect(() => {
    if (fromHash.current || !rec) return;
    fromHash.current = true;
    const h = location.hash.slice(1);
    if (h !== "reprendre" && !/^(jouer|depuis)=/.test(h)) return;
    history.replaceState(null, "", location.pathname + location.search);
    if (h === "reprendre" && saved) resume();
    const m = /^jouer=([a-z]+)$/.exec(h);
    const lv = m && LEVELS.find((l) => l.id === m[1]);
    if (lv) begin({ level: lv, color: pickColor(prefs.color), start: START, sans: [], unrated: false });
    const from = parseFrom(decodeURIComponent(h));
    if (from) {
      try {
        const c = new Chess(from.fen);
        for (const u of from.moves) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] ?? "q" });
        if (!c.isGameOver())
          begin({ level: LEVELS.find((l) => l.id === from.level) ?? levelFor(rec.elo), color: from.color ?? c.turn(), start: from.fen, sans: c.history(), unrated: true, aside: !!saved });
      } catch {
        /* a board the rules refuse: the setup screen stays */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec, saved]);

  // --- what is shown ---------------------------------------------------------

  const live = cursor === null;
  const shownPly = cursor ?? sans.length;
  const view = useMemo(() => replay(start, sans, shownPly), [start, sans, shownPly]);
  const lastMove = useMemo(() => {
    if (shownPly === 0) return null;
    const m = replay(start, sans, shownPly - 1).move(sans[shownPly - 1]);
    return { from: m.from, to: m.to };
  }, [start, sans, shownPly]);
  const targets = useMemo(
    () => new Set<string>(sel && live ? view.moves({ square: sel, verbose: true }).map((m) => m.to) : []),
    [sel, view, live],
  );
  const myTurn = phase === "play" && live && !thinking && view.turn() === color;
  const offset = plyOffset(start);
  const opening = useMemo(
    () => (start === START ? openingOf(sans.slice(0, Math.max(shownPly, 1)), locale) : null),
    [start, sans, shownPly, locale],
  );

  /** A move of the player's from `from` to `to`, if legal; a pawn reaching
   *  the last rank opens the promotion picker first. */
  const moveTo = (from: Square, to: Square): boolean => {
    const g = game.current;
    if (!g.moves({ square: from, verbose: true }).some((m) => m.to === to)) return false;
    const p = g.get(from);
    if (p?.type === "p" && (to[1] === "8" || to[1] === "1")) {
      setSel(from);
      setPromo({ from, to });
      return true;
    }
    play(from, to);
    return true;
  };

  const mine = (sq: Square): boolean => {
    const p = view.get(sq);
    return !!p && p.color === color;
  };

  const tap = (sq: Square) => {
    if (!myTurn) return;
    if (sel && targets.has(sq) && moveTo(sel, sq)) return;
    setSel(mine(sq) && sel !== sq ? sq : null);
  };

  const play = (from: Square, to: Square, promotion: "q" | "r" | "b" | "n" = "q") => {
    const g = game.current;
    try {
      g.move({ from, to, promotion });
    } catch {
      return;
    }
    setSel(null);
    setPromo(null);
    setHint(null);
    if (clockRef.current) setClock(pressClock(clockRef.current, Date.now()));
    setSans(g.history());
    tellMove(g.history().at(-1)!, true, prefs);
    if (!checkEnd()) void engineMove();
  };

  const takeBack = () => {
    const g = game.current;
    if (!myTurn || clock) return;
    const mine = g.history().length - (g.turn() === color ? 2 : 1);
    if (mine < 0 || (g.history().length < 2 && color === "w")) return;
    g.undo();
    if (g.turn() !== color) g.undo();
    setSans(g.history());
    unratedRef.current = true;
    setUnrated(true);
    setHint(null);
    setSel(null);
  };

  const askHint = async () => {
    if (!myTurn || hintBusy) return;
    if (hint?.hidden) return setHint({ ...hint, hidden: false });
    if (hint && hint.step < 3) {
      setHint({ ...hint, step: (hint.step + 1) as 2 | 3 });
      return;
    }
    if (hint) return;
    setHintBusy(true);
    const e = await boot();
    const g = game.current;
    const my = gen.current;
    if (!e) return setHintBusy(false);
    const { best, score } = await e.go(g.fen(), { depth: 12 });
    setHintBusy(false);
    if (my !== gen.current || !best) return;
    const h = hintOf(g.fen(), best, score);
    if (!h) return;
    if (hints.current++) {
      unratedRef.current = true;
      setUnrated(true);
    }
    setHint({
      step: 1,
      ...h,
      topic: hintTopic(h.kind, Math.floor((g.history().length + offset) / 2) + 1),
    });
  };

  const copyPgn = async () => {
    const c = new Chess(start);
    c.setHeader("Event", "The Gardener");
    c.setHeader("Date", new Date().toISOString().slice(0, 10).replace(/-/g, "."));
    const bot = `Stockfish (${tr(`chess.lv_${level.id}`)})`;
    c.setHeader("White", color === "w" ? tr("chess.you") : bot);
    c.setHeader("Black", color === "b" ? tr("chess.you") : bot);
    if (result)
      c.setHeader(
        "Result",
        result.score === 0.5 ? "1/2-1/2" : (result.score === 1) === (color === "w") ? "1-0" : "0-1",
      );
    for (const m of sans) c.move(m);
    try {
      await navigator.clipboard.writeText(c.pgn());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard refused */
    }
  };

  // The moves are one sideways line on a phone: keep the shown move in it.
  const movesRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = movesRef.current;
    if (!ol || ol.scrollWidth <= ol.clientWidth) return;
    const cur = ol.querySelector<HTMLElement>(".is-cur");
    if (!cur) {
      ol.scrollLeft = ol.scrollWidth;
      return;
    }
    const left = cur.offsetLeft;
    if (left < ol.scrollLeft || left + cur.offsetWidth > ol.scrollLeft + ol.clientWidth)
      ol.scrollLeft = Math.max(0, left - ol.clientWidth / 2);
  }, [sans, cursor]);

  // ← → browse the moves.
  useEffect(() => {
    if (phase === "setup") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === "ArrowLeft") setCursor((c) => Math.max(0, (c ?? sans.length) - 1));
      else if (e.key === "ArrowRight") setCursor((c) => (c === null || c + 1 >= sans.length ? null : c + 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, sans.length]);

  // --- pieces of the page -----------------------------------------------------

  const squareLabel = squareName(tr);

  const flip = (color === "b") !== flipped;
  const taken = captured(view.fen());
  const botSide: "w" | "b" = color === "w" ? "b" : "w";
  const shownEval =
    evals[shownPly] ??
    (() => {
      for (let i = shownPly; i >= 0; i--) if (evals[i] !== undefined) return evals[i];
      return 0;
    })();

  // With a clock the reader's own row is the big clock, so the other row is
  // always Stockfish's, whichever way the board is turned.
  const top: "w" | "b" = clock && phase === "play" ? botSide : flip ? "w" : "b";
  const bottom = top === "w" ? "b" : "w";
  const shownHint = hint && !hint.hidden && live ? hint : null;
  const strip = (side: "w" | "b") => {
    const isBot = side === botSide;
    const took = side === "w" ? taken.w : taken.b;
    const lead = side === "w" ? taken.lead : -taken.lead;
    return (
      <div className={`chess-player${isBot ? " is-bot" : " is-me"}`}>
        <span className="chess-avatar" aria-hidden="true">
          <PieceIcon piece={(isBot ? botSide : color) + (isBot ? BOT_ICON[level.id] : "k")} />
        </span>
        <span className="chess-player-name">
          <b>{isBot ? `Stockfish, ${tr(`chess.lv_${level.id}`)}` : tr("chess.you")}</b>
          <small>{isBot ? level.elo : (rec?.elo ?? "…")}</small>
        </span>
        <span className="chess-taken" aria-label={tr("chess.taken")}>
          {took.map((p, i) => (
            <PieceIcon key={i} piece={(side === "w" ? "b" : "w") + p} />
          ))}
          {lead > 0 && <small>+{lead}</small>}
        </span>
        {phase === "play" && clock && isBot && <ClockFace clock={clock} side={side} />}
        {phase === "play" &&
          live &&
          !clock &&
          view.turn() === side &&
          (isBot ? (
            <span className="chess-dots" role="status" aria-label={tr("chess.thinking")}>
              <i />
              <i />
              <i />
            </span>
          ) : (
            <span className="chess-turn">{view.inCheck() ? tr("chess.check") : tr("chess.yourTurn")}</span>
          ))}
        {phase === "play" && side === top && (
          <button type="button" className="chess-round-btn chess-quit" aria-label={tr("chess.quit")} onClick={quit}>
            <ChessIcon name="x" />
          </button>
        )}
      </div>
    );
  };

  const hintText = (h: Hint) => {
    const piece = tr(`chess.my_${h.piece}`);
    if (h.step === 3) {
      const s = tr(view.get(h.to as Square) ? "chess.hintTake" : "chess.hintGo", { piece, sq: h.from, to: h.to });
      return s[0].toLocaleUpperCase(locale) + s.slice(1);
    }
    if (h.step === 2) return tr("chess.hintPiece", { piece, sq: h.from });
    switch (h.kind) {
      case "mate":
        return tr("chess.hintMate", { n: h.mateIn });
      case "promote":
        return tr("chess.hintPromote");
      case "capture":
        return tr("chess.hintCapture");
      case "check":
        return tr("chess.hintCheck");
      default:
        return tr("chess.hintQuiet", { piece });
    }
  };

  // ===========================================================================

  if (phase === "setup") {
    const yours = rec ? levelFor(rec.elo).id : null;
    if (timing)
      return (
        <TimeSetup
          timed={prefs.timed}
          time={prefs.time}
          level={level}
          icon={`b${BOT_ICON[level.id]}`}
          yours={yours === level.id}
          onTimed={(timed) => savePrefs({ timed })}
          onTime={(time) => savePrefs({ time })}
          onStart={() => {
            history.replaceState(null, "", location.pathname + location.search);
            setTiming(false);
            newGame();
          }}
          tr={tr}
        />
      );
    return (
      <div className="chess chess-setup" data-phase="setup" data-pagefind-ignore>
        <div className="chess-setup-board" aria-hidden="true">
          <ChessBoard
            pos={new Chess()}
            flip={prefs.color === "b"}
            label={tr("chess.boardAria")}
            squareLabel={(sq) => sq}
          />
        </div>
        <div className="chess-setup-form">
          <p className="chess-setup-intro">{tr("chess.intro")}</p>
          {saved && (
            <div className="chess-card chess-resume">
              <span>
                <b>{tr("chess.inProgress")}</b>
                <small>
                  {tr(`chess.lv_${saved.level}`)} ·{" "}
                  {tr("chess.moveN", {
                    n: Math.floor((saved.sans.length + plyOffset(saved.start)) / 2) + 1,
                  })}
                </small>
              </span>
              <button type="button" className="chess-btn chess-btn--pri" onClick={resume}>
                {tr("chess.resume")}
              </button>
              <button
                type="button"
                className="chess-btn chess-btn--quiet"
                onClick={() => {
                  write(GAME_KEY, null);
                  setSaved(null);
                }}
              >
                {tr("chess.discard")}
              </button>
            </div>
          )}
          <div className="chess-card chess-elo">
            <span className="chess-elo-n">
              <small>{tr("chess.yourElo")}</small>
              <b>{rec?.elo ?? "…"}</b>
            </span>
            {rec && <Sparkline values={rec.hist} />}
            <span className="chess-elo-rec">
              {rec && rec.games > 0 ? (
                <>
                  <b>{tr("chess.games", { n: rec.games })}</b>
                  <small>
                    {tr("chess.record", {
                      w: rec.wins,
                      d: rec.draws,
                      l: rec.losses,
                    })}
                  </small>
                </>
              ) : (
                <small>{tr("chess.firstGame")}</small>
              )}
            </span>
          </div>
          <fieldset className="chess-levels">
            <legend>{tr("chess.opponent")}</legend>
            {LEVELS.map((l) => (
              <label key={l.id} className={`chess-level${level.id === l.id ? " is-on" : ""}`}>
                <input type="radio" name="chess-level" checked={level.id === l.id} onChange={() => setLevel(l)} />
                <span className="chess-avatar" aria-hidden="true">
                  <PieceIcon piece={`b${BOT_ICON[l.id]}`} />
                </span>
                <span className="chess-level-text">
                  {yours === l.id && <em>{tr("chess.yourLevel")}</em>}
                  <b>{tr(`chess.lv_${l.id}`)}</b>
                  <small>{tr(`chess.lvd_${l.id}`)}</small>
                </span>
                <span className="chess-level-elo">{l.elo}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="chess-colors">
            <legend>{tr("chess.yourPieces")}</legend>
            {(["w", "b", "random"] as const).map((c) => (
              <label key={c} className={prefs.color === c ? "is-on" : ""}>
                <input
                  type="radio"
                  name="chess-color"
                  checked={prefs.color === c}
                  onChange={() => savePrefs({ color: c })}
                />
                {c !== "random" && <i className={`chess-dot is-${c}`} aria-hidden="true" />}
                {tr(c === "w" ? "chess.whites" : c === "b" ? "chess.blacks" : "chess.random")}
              </label>
            ))}
          </fieldset>
          <a className="chess-timepick" href="#pendule">
            <ChessIcon name="clock" />
            <span>
              <b>{tr("chess.clock")}</b>
              <small>{prefs.timed ? tr("chessFriend.timing", { m: prefs.time.min, s: prefs.time.inc }) : tr("chess.noClock")}</small>
            </span>
            <em>{tr("chess.change")}</em>
          </a>
          <label className="chess-toggle">
            <input type="checkbox" checked={prefs.eval} onChange={(e) => savePrefs({ eval: e.target.checked })} />
            <span>{tr("chess.showEval")}</span>
          </label>
          <button type="button" className="chess-btn chess-btn--pri chess-start" onClick={newGame}>
            {tr("chess.start")}
          </button>
          <MailWaiting tr={tr} />
          <a className="chess-btn chess-wide chess-tofriend" href="#ami">
            <ChessIcon name="friends" />
            {tr("chessFriend.title")}
          </a>
          {ready === "error" && <p className="chess-error">{tr("chess.error")}</p>}
        </div>
        {/* The last three games, or a table waiting for its first. */}
        {last && (
          <section className="chess-last" aria-labelledby="chess-last-h">
            <h2 id="chess-last-h">{tr("chess.lastTitle")}</h2>
            {kept.length ? (
              <div className="chess-card chess-last-rows">
                {kept.slice(0, 3).map((g) => (
                  <GameRow key={g.id} g={g} tr={tr} locale={locale} />
                ))}
                <a className="chess-link is-garden" href="#parties">
                  {tr("chessGames.allGames", { n: kept.length })}
                </a>
              </div>
            ) : last.length === 0 ? (
              <div className="chess-card chess-last-empty">
                <div className="deco" dangerouslySetInnerHTML={{ __html: SCENES.duel }} />
                <p>
                  <b>{tr("chess.lastNone")}</b>
                  {tr("chess.lastNoneText")}
                </p>
              </div>
            ) : (
              <ol className="chess-card chess-last-list">
                {last.map((g) => (
                  <li key={g.t} className={`is-${g.score === 1 ? "won" : g.score === 0 ? "lost" : "draw"}`}>
                    <b>{tr(g.score === 1 ? "chess.lastWon" : g.score === 0 ? "chess.lastLost" : "chess.lastDraw")}</b>
                    <span>Stockfish · {tr(`chess.lv_${g.level}`)}</span>
                    <span className="chess-last-elo">
                      {g.elo === null || g.d === null ? tr("chess.lastUnrated") : `${g.d >= 0 ? "+" : "−"}${Math.abs(g.d)} → ${g.elo}`}
                    </span>
                    <time dateTime={new Date(g.t * 1000).toISOString()}>
                      {new Date(g.t * 1000).toLocaleDateString(locale, { day: "numeric", month: "short" })}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    );
  }

  const pairs: { n: number; w: number | null; b: number | null }[] = [];
  for (let i = 0; i < sans.length; i++) {
    const abs = i + offset;
    const n = Math.floor(abs / 2) + 1;
    if (abs % 2 === 0 || !pairs.length) pairs.push({ n, w: abs % 2 === 0 ? i : null, b: null });
    if (abs % 2 === 1) pairs[pairs.length - 1].b = i;
  }
  const isCur = (i: number | null) => i !== null && i + 1 === shownPly;
  const moveBtn = (i: number | null) =>
    i === null ? (
      <span className="chess-mv is-empty">…</span>
    ) : (
      <button
        type="button"
        className={`chess-mv${isCur(i) ? " is-cur" : ""}`}
        onClick={() => {
          setCursor(i + 1 >= sans.length ? null : i + 1);
        }}
      >
        {sanFor(sans[i], locale)}
      </button>
    );

  return (
    <div className={`chess chess-table${phase === "play" ? " chess-solo" : ""}${timed ? " is-timed" : ""}`} data-phase={phase} data-pagefind-ignore>
      {phase === "play" && (
        <div className="chess-table-top">
          <button type="button" className="chess-link is-garden" onClick={quit}>
            <span aria-hidden="true" className="chess-back-sign">
              ‹
            </span>{" "}
            {tr("chess.quit")}
          </button>
          <button type="button" className="chess-btn chess-btn--small" onClick={() => setFlipped((f) => !f)}>
            <ChessIcon name="flip" />
            {tr("chess.flip")}
          </button>
          <button type="button" className="chess-btn chess-btn--small" onClick={() => setOptions(true)}>
            <ChessIcon name="more" />
            {tr("chess.options")}
          </button>
        </div>
      )}
      <div className="chess-main">
        {strip(top)}
        <div className={`chess-boardwrap${prefs.eval ? " has-eval" : ""}`}>
          {prefs.eval && (
            <div
              className={`chess-eval${flip ? " is-flip" : ""}`}
              aria-label={tr("chess.evalAria", {
                v: evalLabel(shownEval, locale),
              })}
              role="img"
            >
              <span
                className="chess-eval-w"
                style={
                  {
                    blockSize: `${evalShare(shownEval)}%`,
                    ["--w" as string]: `${evalShare(shownEval)}%`,
                  } as CSSProperties
                }
              />
              <small>{evalLabel(shownEval, locale)}</small>
            </div>
          )}
          <ChessBoard
            pos={view}
            flip={flip}
            label={tr("chess.boardAria")}
            squareLabel={squareLabel}
            sel={live ? sel : null}
            targets={targets}
            last={lastMove}
            pulse={shownHint && shownHint.step >= 2 ? shownHint.from : null}
            arrow={
              shownHint?.step === 3
                ? { from: shownHint.from, to: shownHint.to, tone: "hint" }
                : null
            }
            onTap={phase === "play" ? tap : undefined}
            canDrag={myTurn && !promo ? mine : undefined}
            buzz={prefs.vibrate}
            onDragStart={(sq) => setSel(sq)}
            onDrop={(from, to) => {
              if (!moveTo(from, to)) setSel(from);
            }}
            promo={
              promo
                ? {
                    to: promo.to,
                    color,
                    pick: (p) => play(promo.from, promo.to, p),
                    cancel: () => setPromo(null),
                  }
                : null
            }
          />
          {phase === "over" && result && endShown && (
            <EndOfGame
              score={result.score}
              title={tr(result.score === 1 ? "chess.endWin" : result.score === 0 ? "chess.endLoss" : "chess.endDraw")}
              detail={tr(result.key)}
              elo={
                result.delta !== null
                  ? tr("chess.eloAfter", { d: result.delta >= 0 ? `+${result.delta}` : `−${-result.delta}`, e: result.elo })
                  : tr("chess.unrated")
              }
              king={color + "k"}
              closeLabel={tr("chess.endClose")}
              reviewLabel={gameId ? tr("chess.review") : null}
              againLabel={tr("chess.again")}
              onClose={() => setEndShown(false)}
              onReview={() => {
                location.hash = `#partie=${gameId}`;
              }}
              onAgain={replayLevel}
            />
          )}
        </div>
        {!timed && strip(bottom)}
      </div>

      <aside className="chess-panel">
        {timed && <div className="chess-panel-vs">{strip(botSide)}</div>}
        {opening && (
          <p className="chess-opening">
            <span>{opening}</span>
            {notes.openings && <a href={notes.openings.href}>{tr("chess.openingNote")}</a>}
          </p>
        )}

        {phase === "over" && result && (
          <section className="chess-result">
            <h2>{tr(result.key)}</h2>
            <p>
              {result.delta !== null ? (
                <span className={`chess-chip ${result.delta >= 0 ? "is-ok" : "is-blunder"}`}>
                  {tr("chess.eloAfter", {
                    d: result.delta >= 0 ? `+${result.delta}` : `−${-result.delta}`,
                    e: result.elo,
                  })}
                </span>
              ) : (
                <span className="chess-chip">{tr("chess.unrated")}</span>
              )}
            </p>
            {gameId && !analysis.done && <Waiting pct={analysis.pct} failed={analysis.failed} tr={tr} onRetry={() => analyse(gameId, true)} />}
            <div className="chess-btns">
              {gameId && (
                <a className="chess-btn chess-btn--pri" href={`#partie=${gameId}`}>
                  <ChessIcon name="eye" />
                  {tr("chess.review")}
                </a>
              )}
              <button type="button" className="chess-btn" onClick={replayLevel}>
                {tr("chess.again")}
              </button>
              <button type="button" className="chess-btn chess-btn--quiet" onClick={() => setPhase("setup")}>
                {tr("chess.newGame")}
              </button>
            </div>
          </section>
        )}

        {phase === "play" && (
          <section className={`chess-coach${shownHint ? " has-hint" : ""}`}>
            {shownHint ? (
              <p className="chess-bubble" role="status">
                {hintText(shownHint)}
                <small>
                  {tr(unrated ? "chess.hintStepUnrated" : "chess.hintStep", { n: shownHint.step })}
                  {notes[shownHint.topic] && <a href={notes[shownHint.topic]!.href}>{notes[shownHint.topic]!.title}</a>}
                </small>
              </p>
            ) : (
              <p className={`chess-status${ready === "error" ? "" : " is-plain"}`} role="status">
                {ready === "loading"
                  ? tr("chess.loading")
                  : ready === "error"
                    ? tr("chess.error")
                    : !live
                      ? tr("chess.browsing")
                      : view.turn() === color
                        ? tr("chess.yourMove")
                        : tr("chess.thinking")}
              </p>
            )}
          </section>
        )}

        <ol ref={movesRef} className="chess-moves" aria-label={tr("chess.moves")}>
          {pairs.map((p) => (
            <li key={p.n}>
              <span className="chess-mv-n">{p.n}.</span>
              {moveBtn(p.w)}
              {moveBtn(p.b)}
            </li>
          ))}
        </ol>

        {phase === "play" && (
          <>
            {clock && (
              <MyClock
                clock={clock}
                side={color}
                turn={!live ? tr("chess.browsing") : view.turn() !== color ? tr("chessPos.turnBot") : view.inCheck() ? tr("chess.check") : tr("chess.yourTurn")}
                tr={tr}
              />
            )}
            <div className="chess-play-acts">
              {!live ? (
                <button type="button" className="chess-btn chess-btn--pri" onClick={() => setCursor(null)}>
                  {tr("chess.backToGame")}
                </button>
              ) : (
                <>
                  {prefs.hints &&
                    (shownHint?.step === 3 ? (
                      <button type="button" className="chess-btn" onClick={() => setHint({ ...shownHint, hidden: true })}>
                        <ChessIcon name="x" />
                        {tr("chess.hide")}
                      </button>
                    ) : (
                      <button type="button" className={`chess-btn${clock ? "" : " chess-btn--pri"}`} disabled={!myTurn || hintBusy} onClick={() => void askHint()}>
                        <ChessIcon name="bulb" />
                        {tr(shownHint ? "chess.hintMore" : "chess.hint")}
                      </button>
                    ))}
                  {!clock && (
                    <button type="button" className="chess-btn" disabled={!myTurn || sans.length < (color === "w" ? 2 : 3)} onClick={takeBack}>
                      <ChessIcon name="undo" />
                      {tr("chessPos.back")}
                    </button>
                  )}
                </>
              )}
              <button type="button" className="chess-round-btn chess-more" aria-label={tr("chess.options")} onClick={() => setOptions(true)}>
                <ChessIcon name="more" />
              </button>
              <button type="button" className="chess-link is-danger chess-resign" onBlur={() => setSure(false)} onClick={() => (sure ? finish(0, "chess.resigned") : setSure(true))}>
                {tr(sure ? "chess.resignSure" : "chess.resign")}
              </button>
            </div>
            {(unrated ? !shownHint : prefs.hints && !hint) && <small className="chess-note">{tr(unrated ? "chess.unratedNow" : clock ? "chess.hintUnratedClock" : "chess.hintUnrated")}</small>}
          </>
        )}

        {phase === "over" && (
          <div className="chess-actions">
            <button type="button" className="chess-icon" aria-label={tr("chess.prev")} disabled={shownPly === 0} onClick={() => setCursor(Math.max(0, shownPly - 1))}>
              ‹
            </button>
            <button
              type="button"
              className="chess-icon"
              aria-label={tr("chess.next")}
              disabled={live}
              onClick={() => setCursor(shownPly + 1 >= sans.length ? null : shownPly + 1)}
            >
              ›
            </button>
            <button type="button" className="chess-act" onClick={() => setFlipped((f) => !f)}>
              ⇅ {tr("chess.flip")}
            </button>
            <button type="button" className="chess-act" disabled={!sans.length} onClick={() => void copyPgn()}>
              {copied ? tr("chess.copied") : tr("chess.pgn")}
            </button>
            <label className="chess-act chess-toggle">
              <input type="checkbox" checked={prefs.eval} onChange={(e) => savePrefs({ eval: e.target.checked })} />
              <span>{tr("chess.evalShort")}</span>
            </label>
          </div>
        )}
      </aside>
      {options && phase === "play" && (
        <Sheet
          title={tr("chess.options")}
          closeLabel={tr("chess.endClose")}
          onClose={() => {
            setOptions(false);
            setSure(false);
          }}
        >
          <div>
            {(
              [
                ["sound", "chess.optSound", "chess.optSoundSub"],
                ...(canVibrate() ? [["vibrate", "chess.optVibrate", "chess.optVibrateSub"]] : []),
                ["eval", "chess.optEval", "chess.optEvalSub"],
              ] as ["sound" | "vibrate" | "eval", string, string][]
            ).map(([key, name, sub]) => (
              <label key={key} className="chess-switch">
                <span>
                  <b>{tr(name)}</b>
                  <small>{tr(sub)}</small>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={prefs[key]}
                  onChange={(e) => {
                    savePrefs({ [key]: e.target.checked });
                    if (key === "sound" && e.target.checked) playChess("move");
                    if (key === "vibrate" && e.target.checked) navigator.vibrate(20);
                  }}
                />
              </label>
            ))}
          </div>
          <div className="chess-pair">
            <button type="button" className="chess-btn" onClick={() => setFlipped((f) => !f)}>
              <ChessIcon name="flip" />
              {tr("chess.flip")}
            </button>
            <button type="button" className="chess-btn" disabled={!sans.length} onClick={() => void copyPgn()}>
              <ChessIcon name={copied ? "ok" : "copy"} />
              {tr(copied ? "chess.copied" : "chess.pgn")}
            </button>
          </div>
          <button type="button" className="chess-link is-danger chess-delete" onClick={() => (sure ? finish(0, "chess.resigned") : setSure(true))}>
            <ChessIcon name="flag" />
            {tr(sure ? "chess.resignSure" : "chess.resignGame")}
          </button>
        </Sheet>
      )}
    </div>
  );
}
