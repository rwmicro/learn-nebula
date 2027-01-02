/**
 * The openings to learn on /echecs/#ouvertures: eleven of them, a few lines
 * each, played on the board until they are known and brought back at longer
 * and longer intervals (lib/chess-records.ts LINE_STEPS). Data and pure
 * rules; the one-sentence idea of each line is a message
 * (`chessOpen.l_<id>`). lib/chess-openings.test.ts plays every line.
 */
import { Chess } from "chess.js";
import { START } from "./chess-play";
import { uciOf } from "./chess-review";
import { LINE_STEPS, lineStatus, type GameRecord, type Lines, type LineStatus } from "./chess-records";

export interface OpeningLine {
  id: string;
  /** French and English names, as in OPENINGS. */
  name: [string, string];
  /** The moves after the opening's own. */
  sans: string;
}
export interface Opening {
  id: string;
  side: "w" | "b";
  name: [string, string];
  /** The moves that define it. */
  sans: string;
  /** Where the board is most telling, for the small pictures. */
  sq: string[];
  lines: OpeningLine[];
}

export const OPENING_SET: Opening[] = [
  {
    id: "italian",
    side: "w",
    name: ["Partie italienne", "Italian Game"],
    sans: "e4 e5 Nf3 Nc6 Bc4",
    sq: ["c4", "f3"],
    lines: [
      { id: "it-pianissimo", name: ["Giuoco pianissimo", "Giuoco Pianissimo"], sans: "Bc5 c3 Nf6 d3 d6 O-O O-O Re1" },
      { id: "it-evans", name: ["Gambit Evans", "Evans Gambit"], sans: "Bc5 b4 Bxb4 c3 Ba5 d4" },
      { id: "it-two", name: ["Deux cavaliers, 4.d3", "Two Knights, 4.d3"], sans: "Nf6 d3 Bc5 c3 d6 O-O" },
      { id: "it-knight", name: ["Deux cavaliers, 4.Cg5", "Two Knights, 4.Ng5"], sans: "Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6" },
      { id: "it-h6", name: ["Coup d’attente 3…h6", "Waiting move 3…h6"], sans: "h6 d4 exd4 Nxd4" },
    ],
  },
  {
    id: "spanish",
    side: "w",
    name: ["Partie espagnole", "Ruy Lopez"],
    sans: "e4 e5 Nf3 Nc6 Bb5",
    sq: ["b5", "c6"],
    lines: [
      { id: "sp-closed", name: ["Espagnole fermée", "Closed Ruy Lopez"], sans: "a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3" },
      { id: "sp-exchange", name: ["Variante d’échange", "Exchange Variation"], sans: "a6 Bxc6 dxc6 O-O f6 d4" },
      { id: "sp-berlin", name: ["Berlinoise", "Berlin Defense"], sans: "Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5" },
      { id: "sp-steinitz", name: ["Défense Steinitz", "Steinitz Defense"], sans: "d6 d4 Bd7 Nc3 Nf6 O-O" },
    ],
  },
  {
    id: "gambit",
    side: "w",
    name: ["Gambit dame", "Queen’s Gambit"],
    sans: "d4 d5 c4",
    sq: ["c4", "d5"],
    lines: [
      { id: "qg-declined", name: ["Refusé", "Declined"], sans: "e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3" },
      { id: "qg-accepted", name: ["Accepté", "Accepted"], sans: "dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O" },
      { id: "qg-slav", name: ["Défense slave", "Slav Defense"], sans: "c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3" },
      { id: "qg-marshall", name: ["Défense Marshall", "Marshall Defense"], sans: "Nf6 cxd5 Nxd5 Nf3 g6 e4" },
    ],
  },
  {
    id: "london",
    side: "w",
    name: ["Système de Londres", "London System"],
    sans: "d4 d5 Bf4",
    sq: ["f4", "d4"],
    lines: [
      { id: "lo-main", name: ["Avec 2…Cf6", "With 2…Nf6"], sans: "Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3" },
      { id: "lo-c5", name: ["Avec 2…c5", "With 2…c5"], sans: "c5 e3 Nc6 Nf3 Nf6 c3 Qb6 Qb3" },
      { id: "lo-bf5", name: ["Fou contre fou", "Bishop against bishop"], sans: "Bf5 e3 e6 c4 Nf6 Nc3" },
    ],
  },
  {
    id: "scotch",
    side: "w",
    name: ["Partie écossaise", "Scotch Game"],
    sans: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4",
    sq: ["d4", "e4"],
    lines: [
      { id: "sc-classical", name: ["Classique, 4…Fc5", "Classical, 4…Bc5"], sans: "Bc5 Be3 Qf6 c3 Nge7 Bc4" },
      { id: "sc-mieses", name: ["Variante Mieses", "Mieses Variation"], sans: "Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4" },
      { id: "sc-steinitz", name: ["Steinitz, 4…Dh4", "Steinitz, 4…Qh4"], sans: "Qh4 Nc3 Bb4 Be2 Qxe4 Nb5" },
      { id: "sc-trade", name: ["Échange en d4", "Trade on d4"], sans: "Nxd4 Qxd4 d6 Nc3 Nf6 Bg5" },
      { id: "sc-check", name: ["Échec en b4", "Check on b4"], sans: "Bb4+ c3 Bc5 Be3" },
    ],
  },
  {
    id: "vienna",
    side: "w",
    name: ["Partie viennoise", "Vienna Game"],
    sans: "e4 e5 Nc3 Nf6 f4",
    sq: ["f4", "c3"],
    lines: [
      { id: "vi-main", name: ["Avec 3…d5", "With 3…d5"], sans: "d5 fxe5 Nxe4 Nf3 Be7 d4 O-O Bd3" },
      { id: "vi-accepted", name: ["Gambit accepté", "Gambit accepted"], sans: "exf4 e5 Qe7 Qe2 Ng8 Nf3 d6 d4" },
      { id: "vi-d6", name: ["Avec 3…d6", "With 3…d6"], sans: "d6 Nf3 Nbd7 d4" },
      { id: "vi-nc6", name: ["Avec 3…Cc6", "With 3…Nc6"], sans: "Nc6 fxe5 Nxe5 d4 Ng6 e5 Ng8 Nf3" },
    ],
  },
  {
    id: "french",
    side: "b",
    name: ["Défense française", "French Defense"],
    sans: "e4 e6 d4 d5",
    sq: ["d5", "e6"],
    lines: [
      { id: "fr-advance", name: ["Variante d’avance", "Advance Variation"], sans: "e5 c5 c3 Nc6 Nf3 Qb6" },
      { id: "fr-exchange", name: ["Variante d’échange", "Exchange Variation"], sans: "exd5 exd5 Nf3 Nf6 Bd3 Bd6 O-O O-O" },
      { id: "fr-classical", name: ["Classique", "Classical"], sans: "Nc3 Nf6 Bg5 Be7 e5 Nfd7" },
      { id: "fr-tarrasch", name: ["Tarrasch", "Tarrasch"], sans: "Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6" },
    ],
  },
  {
    id: "caro",
    side: "b",
    name: ["Caro-Kann", "Caro-Kann"],
    sans: "e4 c6 d4 d5",
    sq: ["d5", "c6"],
    lines: [
      { id: "ca-advance", name: ["Variante d’avance", "Advance Variation"], sans: "e5 Bf5 Nf3 e6 Be2 c5" },
      { id: "ca-exchange", name: ["Variante d’échange", "Exchange Variation"], sans: "exd5 cxd5 Bd3 Nc6 c3 Nf6" },
      { id: "ca-classical", name: ["Classique", "Classical"], sans: "Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6" },
      { id: "ca-panov", name: ["Attaque Panov", "Panov Attack"], sans: "exd5 cxd5 c4 Nf6 Nc3 e6" },
    ],
  },
  {
    id: "sicilian",
    side: "b",
    name: ["Sicilienne", "Sicilian"],
    sans: "e4 c5",
    sq: ["c5", "e4"],
    lines: [
      { id: "si-najdorf", name: ["Najdorf", "Najdorf"], sans: "Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6" },
      { id: "si-alapin", name: ["Alapine, 2.c3", "Alapin, 2.c3"], sans: "c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6" },
      { id: "si-closed", name: ["Fermée, 2.Cc3", "Closed, 2.Nc3"], sans: "Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6" },
      { id: "si-morra", name: ["Gambit Morra", "Smith-Morra Gambit"], sans: "d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 d6" },
    ],
  },
  {
    id: "scandinavian",
    side: "b",
    name: ["Défense scandinave", "Scandinavian Defense"],
    sans: "e4 d5 exd5 Qxd5 Nc3 Qa5",
    sq: ["a5", "c3"],
    lines: [
      { id: "sd-main", name: ["Ligne principale", "Main line"], sans: "d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6" },
      { id: "sd-bc4", name: ["Avec 4.Fc4", "With 4.Bc4"], sans: "Bc4 Nf6 d3 c6 Bd2 Qc7" },
      { id: "sd-nf3", name: ["Avec 4.Cf3", "With 4.Nf3"], sans: "Nf3 Nf6 Be2 Bg4 O-O c6" },
      { id: "sd-b4", name: ["Gambit 4.b4", "Gambit 4.b4"], sans: "b4 Qxb4 Rb1 Qd6 Nf3 Nf6" },
    ],
  },
  {
    id: "pirc",
    side: "b",
    name: ["Défense Pirc", "Pirc Defense"],
    sans: "e4 d6 d4 Nf6 Nc3 g6",
    sq: ["f6", "g6"],
    lines: [
      { id: "pi-classical", name: ["Classique", "Classical"], sans: "Nf3 Bg7 Be2 O-O O-O c6" },
      { id: "pi-austrian", name: ["Attaque autrichienne", "Austrian Attack"], sans: "f4 Bg7 Nf3 O-O Bd3 Nc6" },
      { id: "pi-be3", name: ["Avec 4.Fe3", "With 4.Be3"], sans: "Be3 c6 Qd2 Nbd7 f3 b5" },
      { id: "pi-bg5", name: ["Avec 4.Fg5", "With 4.Bg5"], sans: "Bg5 Bg7 Qd2 h6 Bh4 g5 Bg3 Nh5" },
    ],
  },
];

export const openingById = (id: string): Opening | null => OPENING_SET.find((o) => o.id === id) ?? null;
export const openingOfLine = (lineId: string): Opening | null => OPENING_SET.find((o) => o.lines.some((l) => l.id === lineId)) ?? null;
export const lineById = (id: string): OpeningLine | null => openingOfLine(id)?.lines.find((l) => l.id === id) ?? null;
/** The other locales read the English names, as openingOf does. */
export const nameIn = (n: readonly [string, string], locale: string): string => n[locale === "fr" ? 0 : 1];

export const isOn = (l: Lines, id: string): boolean => l.on[id]?.on === true;

export interface Drill {
  /** Where the reader makes the first move. */
  fen: string;
  /** The opponent's move just before, if any. */
  last?: string;
  /** UCI, from the reader's first move to their last. */
  line: string[];
  sans: string[];
}

/** A line as something to play: from the start position (after the first
 *  move of the opponent, for Black), ending on a move of the reader. */
export function drillOf(o: Opening, l: OpeningLine): Drill {
  const c = new Chess();
  const all = `${o.sans} ${l.sans}`.split(" ").map((s) => c.move(s));
  const skip = o.side === "b" ? 1 : 0;
  let end = all.length;
  while (end > 0 && all[end - 1].color !== o.side) end--;
  const mine = all.slice(skip, end);
  return {
    fen: skip ? all[0].after : START,
    ...(skip ? { last: uciOf(all[0]) } : {}),
    line: mine.map(uciOf),
    sans: mine.map((m) => m.san),
  };
}

/** The line of the same opening that plays `san` after these moves: not a
 *  mistake, only another variation. */
export function siblingLine(o: Opening, l: OpeningLine, sans: readonly string[], san: string): OpeningLine | null {
  const path = [...sans, san];
  return o.lines.find((x) => x.id !== l.id && path.every((m, i) => drillOf(o, x).sans[i] === m)) ?? null;
}

export interface OpeningCount {
  known: number;
  due: number;
  all: number;
}
export function countLines(o: Opening, l: Lines, today: string): OpeningCount {
  const s = o.lines.map((x) => lineStatus(l, x.id, today));
  return { known: s.filter((x) => x !== "new").length, due: s.filter((x) => x === "due").length, all: o.lines.length };
}

/** The day's lines: those due, then new ones up to `fresh`, in the openings
 *  of the repertoire. */
export function dayLines(l: Lines, today: string, fresh = 2): string[] {
  const mine = OPENING_SET.filter((o) => isOn(l, o.id)).flatMap((o) => o.lines.map((x) => x.id));
  const by = (s: LineStatus) => mine.filter((id) => lineStatus(l, id, today) === s);
  // One missed today is learnt again once its day comes, not at once.
  const waiting = (id: string) => l.lines[id] && l.lines[id].due > today;
  const due = by("due");
  return [...due, ...by("new").filter((id) => !waiting(id)).slice(0, Math.max(0, fresh - Math.max(0, due.length - 6)))];
}

/** How many lines come back on each of the next `n` days, today first (the
 *  overdue ones count today). */
export function agenda(l: Lines, days: readonly string[]): number[] {
  const mine = OPENING_SET.filter((o) => isOn(l, o.id)).flatMap((o) => o.lines.map((x) => l.lines[x.id]).filter(Boolean));
  return days.map((d, i) => mine.filter((e) => (i === 0 ? e.due <= d : e.due === d)).length);
}

/** Days until a line comes back once found `s` times in a row. */
export const stepDays = (s: number): number => LINE_STEPS[Math.max(0, Math.min(LINE_STEPS.length, s) - 1)];

/** The reader's games in an opening, played from its side. */
export function gamesIn(o: Opening, games: readonly GameRecord[]): { won: number; all: number } {
  const seq = o.sans.split(" ");
  const mine = games.filter((g) => g.color === o.side && g.start === START && seq.every((m, i) => g.sans[i] === m));
  return { won: mine.filter((g) => g.score === 1).length, all: mine.length };
}

/** What the opponent answers after the opening's moves: the share of each
 *  move on Lichess (percent), when the vault's count has the position. */
export type OpeningShares = Record<string, { share: Record<string, number>; games: number }>;

export interface Branch {
  san: string;
  pct: number | null;
  lines: OpeningLine[];
}
/** The replies, most played first, with the lines learnt against each; the
 *  ones no line answers come last. */
export function branchesOf(o: Opening, shares: OpeningShares): Branch[] {
  const share = shares[o.id]?.share ?? {};
  const by = new Map<string, OpeningLine[]>();
  for (const l of o.lines) {
    const san = l.sans.split(" ")[0];
    by.set(san, [...(by.get(san) ?? []), l]);
  }
  const sans = [...new Set([...by.keys(), ...Object.keys(share)])];
  return sans
    .map((san) => ({ san, pct: share[san] ?? null, lines: by.get(san) ?? [] }))
    .sort((a, b) => Number(!a.lines.length) - Number(!b.lines.length) || (b.pct ?? 0) - (a.pct ?? 0));
}
