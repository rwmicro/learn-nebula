"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import { bookMove, onTrack, outcome, type Position, type PositionState } from "@/lib/chess-positions";
import type { BoardProps } from "./ChessBoard";
import { Engine, type EngineResult } from "./chess-engine";

// A position played out against Stockfish (ChessPosition.tsx). One search
// after each move of the reader's does two things: its score says whether the
// goal is still there, its best move is the reply. When the goal seems gone, a
// longer search confirms it before saying so; then the reader takes the move
// back, or plays on.

const SEARCH = { depth: 18, movetime: 1000 };
const CONFIRM = { depth: 30, movetime: 2500 };
/** A reply that comes at once is hard to follow. */
const REPLY_MS = 450;

const parts = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The move that let the goal go. */
export interface Slip {
  uci: string;
  san: string;
  /** Scores in centipawns for the reader, after it and with the better move. */
  score: number;
  best: { uci: string; san: string; score: number | null } | null;
  /** What Stockfish answers. */
  reply: string | null;
}

export interface PositionGame {
  board: BoardProps;
  state: PositionState;
  /** Reached, missed for good, or still being played. */
  result: "won" | "failed" | null;
  /** All the moves so far, UCI. */
  played: string[];
  turn: "you" | "bot";
  slip: Slip | null;
  hint: 0 | 1 | 2;
  hintBusy: boolean;
  engine: "loading" | "ok" | "error";
  /** From the reader's first move to the end, in ms. */
  ms: number;
  askHint: () => void;
  takeBack: () => void;
  canTakeBack: boolean;
  /** Play on after a slip. */
  carryOn: () => void;
}

export function usePosition({
  p,
  label,
  squareLabel,
  onStart,
  onWon,
}: {
  p: Position;
  label: string;
  squareLabel: BoardProps["squareLabel"];
  /** The reader's first move. */
  onStart: () => void;
  onWon: (moves: number, alone: boolean) => void;
}): PositionGame {
  const engine = useRef<Engine | null>(null);
  // Bumped by each move and take-back: an answer for an older board is dropped.
  const gen = useRef(0);
  const started = useRef(0);

  const [status, setStatus] = useState<PositionGame["engine"]>("loading");
  const [played, setPlayed] = useState<string[]>([]);
  /** Moves played before the one that let the goal go; null while it is there. */
  const [lostAt, setLostAt] = useState<number | null>(null);
  const good = lostAt === null;
  const [helped, setHelped] = useState(false);
  /** The engine is judging the reader's move or looking for its own. */
  const [busy, setBusy] = useState(false);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [result, setResult] = useState<PositionGame["result"]>(null);
  const [ms, setMs] = useState(0);
  const [hint, setHint] = useState<{ step: 1 | 2; uci: string } | null>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [sel, setSel] = useState<Square | null>(null);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);

  const pos = useMemo(() => {
    const c = new Chess(p.fen);
    for (const m of played) c.move(parts(m));
    return c;
  }, [p, played]);

  /** The state after `moves`, by the rules and the last verdict. */
  const stateOf = useCallback(
    (moves: readonly string[], ok: boolean, help: boolean): PositionState => {
      const c = new Chess(p.fen);
      let mine = 0;
      let promoted = false;
      for (const m of moves) {
        const v = c.move(parts(m));
        if (v.color !== p.side) continue;
        mine++;
        promoted ||= !!v.promotion;
      }
      const end = c.isCheckmate() ? (c.turn() === p.side ? "lost" : "won") : c.isDraw() ? "draw" : null;
      return { fen: c.fen(), mine, promoted, end, good: ok, helped: help };
    },
    [p],
  );
  const state = useMemo(() => stateOf(played, good, helped), [stateOf, played, good, helped]);

  const settle = (moves: readonly string[], ok: boolean, help: boolean): boolean => {
    const s = stateOf(moves, ok, help);
    const r = outcome(p, s);
    if (!r) return false;
    setBusy(false);
    setHint(null);
    setMs(started.current ? Date.now() - started.current : 0);
    setResult(r);
    if (r === "won") onWon(s.mine, !help);
    return true;
  };

  /** Stockfish plays `uci` on the board after `moves`. */
  const reply = (moves: readonly string[], uci: string | null, ok: boolean, help: boolean) => {
    setBusy(false);
    if (!uci) return;
    const next = [...moves, uci];
    setPlayed(next);
    settle(next, ok, help);
  };

  const search = async (fen: string, how: { depth: number; movetime: number }): Promise<EngineResult | null> => {
    try {
      return (await engine.current?.go(fen, how)) ?? null;
    } catch {
      setStatus("error");
      return null;
    }
  };

  /** A move for the reader that keeps the goal: the book's, or the engine's,
   *  which looks longer when its first answer doesn't. Null when none does;
   *  once the goal is gone, its best move all the same. */
  const advice = async (fen: string): Promise<{ uci: string; score: number | null } | null> => {
    const book = bookMove(p, fen);
    if (book) return { uci: book, score: null };
    let r = await search(fen, SEARCH);
    if (r && good && !onTrack(p.goal, r.score, p.clear)) r = await search(fen, CONFIRM);
    return r?.best && (!good || onTrack(p.goal, r.score, p.clear)) ? { uci: r.best, score: r.score } : null;
  };

  // The engine, then its move if the position is its to start.
  useEffect(() => {
    const e = new Engine();
    let gone = false;
    const my = gen.current;
    e.init().then(
      async () => {
        if (gone) return;
        engine.current = e;
        setStatus("ok");
        if (p.fen.split(" ")[1] === p.side) return;
        setBusy(true);
        const [r] = await Promise.all([e.go(p.fen, SEARCH), wait(REPLY_MS)]);
        if (!gone && my === gen.current) reply([], r.best, true, false);
      },
      () => !gone && setStatus("error"),
    );
    return () => {
      gone = true;
      engine.current = null;
      e.stop();
    };
    // Once per position: the component is keyed by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const play = async (uci: string) => {
    if (!started.current) {
      started.current = Date.now();
      onStart();
    }
    const my = ++gen.current;
    const before = pos.fen();
    const next = [...played, uci];
    setSel(null);
    setPromo(null);
    setHint(null);
    setPlayed(next);
    const after = stateOf(next, good, helped);
    if (after.end) {
      settle(next, good, helped);
      return;
    }
    setBusy(true);
    const [first] = await Promise.all([search(after.fen, SEARCH), wait(REPLY_MS)]);
    if (my !== gen.current || !first) return;
    let r = first;
    let ok = bookMove(p, before) === uci || onTrack(p.goal, -r.score, p.clear);
    if (!ok && good) {
      r = (await search(after.fen, CONFIRM)) ?? r;
      if (my !== gen.current) return;
      ok = onTrack(p.goal, -r.score, p.clear);
    }
    setLostAt(ok ? null : (lostAt ?? played.length));
    if (!ok && good) {
      const b = await advice(before);
      if (my !== gen.current) return;
      const san = (fen: string, m: string) => new Chess(fen).move(parts(m)).san;
      setBusy(false);
      setSlip({
        uci,
        san: san(before, uci),
        score: -r.score,
        best: b && b.uci !== uci ? { ...b, san: san(before, b.uci) } : null,
        reply: r.best,
      });
      return;
    }
    if (!settle(next, ok, helped)) reply(next, r.best, ok, helped);
  };

  const yourTurn = status === "ok" && !busy && !slip && !result && pos.turn() === p.side;

  /** Back to the reader's previous turn. */
  const takeBack = () => {
    const mineLast = pos.turn() !== p.side;
    const n = played.length - (mineLast ? 1 : 2);
    if (n < 0 || result === "won") return;
    gen.current++;
    setPlayed(played.slice(0, n));
    // The goal comes back once the move that lost it is taken back.
    if (lostAt !== null && n <= lostAt) setLostAt(null);
    setHelped(true);
    setSlip(null);
    setResult(null);
    setBusy(false);
    setHint(null);
    setSel(null);
    setPromo(null);
  };

  const carryOn = () => {
    if (!slip) return;
    const { reply: uci } = slip;
    setSlip(null);
    reply(played, uci, false, helped);
  };

  const askHint = async () => {
    if (!yourTurn || hintBusy) return;
    if (hint) {
      setHint({ ...hint, step: 2 });
      return;
    }
    const my = gen.current;
    setHintBusy(true);
    const uci = (await advice(pos.fen()))?.uci;
    setHintBusy(false);
    if (my !== gen.current) return;
    if (!uci) return;
    setHelped(true);
    setHint({ step: 1, uci });
  };

  const own = (sq: Square) => pos.get(sq)?.color === p.side;
  const targets = useMemo(
    () => new Set<string>(sel && yourTurn ? pos.moves({ square: sel, verbose: true }).map((m) => m.to) : []),
    [sel, pos, yourTurn],
  );
  const moveTo = (from: Square, to: Square): boolean => {
    const m = pos.moves({ square: from, verbose: true }).find((x) => x.to === to);
    if (!m) return false;
    if (m.promotion) {
      setSel(from);
      setPromo({ from, to });
    } else void play(from + to);
    return true;
  };

  const lastUci = played.at(-1);
  const board: BoardProps = {
    pos,
    flip: p.side === "b",
    label,
    squareLabel,
    sel: yourTurn ? sel : null,
    targets,
    last: lastUci && !slip ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : null,
    bad: slip ? [slip.uci.slice(0, 2), slip.uci.slice(2, 4)] : undefined,
    pulse: hint?.step === 1 ? hint.uci.slice(0, 2) : null,
    arrow: slip?.best
      ? { from: slip.best.uci.slice(0, 2), to: slip.best.uci.slice(2, 4), tone: "good" }
      : hint?.step === 2
        ? { from: hint.uci.slice(0, 2), to: hint.uci.slice(2, 4), tone: "hint" }
        : null,
    badge: slip ? { sq: slip.uci.slice(2, 4), ok: false } : result === "won" && lastUci ? { sq: lastUci.slice(2, 4), ok: true } : null,
    onTap: yourTurn
      ? (sq) => {
          if (sel && targets.has(sq) && moveTo(sel, sq)) return;
          setSel(own(sq) && sel !== sq ? sq : null);
        }
      : undefined,
    canDrag: yourTurn && !promo ? own : undefined,
    onDragStart: setSel,
    onDrop: (from, to) => {
      if (!moveTo(from, to)) setSel(from);
    },
    promo: promo
      ? {
          to: promo.to,
          color: p.side,
          pick: (x) => void play(promo.from + promo.to + x),
          cancel: () => setPromo(null),
        }
      : null,
  };

  return {
    board,
    state,
    result,
    played,
    turn: pos.turn() === p.side && !busy ? "you" : "bot",
    slip,
    hint: hint?.step ?? 0,
    hintBusy,
    engine: status,
    ms,
    askHint: () => void askHint(),
    takeBack,
    canTakeBack: state.mine > 0 && result !== "won" && (!busy || pos.turn() !== p.side),
    carryOn,
  };
}
