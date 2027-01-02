/**
 * The positions to play out against Stockfish on /echecs/ ("Positions à
 * jouer", components/play/ChessPosition.tsx): mostly the boards of the vault's
 * endgame notes, and a few middlegames, each with a goal, win or hold. Data and rules only, without
 * chess.js: the notes' chess widget (public/js/data/histoire.js) imports it to
 * link a board to its position. Names and explanations are `chessPos.*` in
 * messages/.
 */

export type PositionGoal = "win" | "hold";
export type PositionGroup = "middle" | "pawns" | "rooks" | "mates";
/** What there is to do, ticked off as the game goes. */
export type PositionTask = "take" | "queen" | "mate" | "within" | "catch" | "hold" | "keep" | "alone";

export interface Position {
  id: string;
  group: PositionGroup;
  fen: string;
  /** The reader's side. When the other one is to move, Stockfish starts. */
  side: "w" | "b";
  goal: PositionGoal;
  /** Difficulty, 1 to 3. */
  stars: 1 | 2 | 3;
  tasks: PositionTask[];
  /** Task "within" (mates), "hold", or "keep" (a middlegame is won once the
   *  advantage has lasted): a number of the reader's moves. */
  moves?: number;
  /** What counts as won here, in centipawns, when less than usual. */
  clear?: number;
  /** The right move (UCI) on some boards (the FEN's first field), where a
   *  short search misses the sacrifice: Stockfish needs seconds to see it. */
  book?: Record<string, string>;
  /** The note (a key of CHESS_NOTES in lib/chess-play.ts) and its section. */
  topic: "tactics" | "kingAttack" | "pawnEndgames" | "rookEndgames" | "endgames";
  section: string;
}

export const POSITION_GROUPS: PositionGroup[] = ["middle", "pawns", "rooks", "mates"];

export const POSITIONS: Position[] = [
  {
    id: "clouage",
    group: "middle",
    fen: "rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5",
    side: "w",
    goal: "win",
    stars: 1,
    tasks: ["keep", "alone"],
    moves: 4,
    // A piece for a pawn given back at most: Stockfish counts it 2.2.
    clear: 150,
    topic: "tactics",
    section: "motifs-tactiques-fondamentaux",
  },
  {
    id: "centre",
    group: "middle",
    // Morphy's game at the Paris Opera, before 13.Rxd7.
    fen: "3rkb1r/p2nqppp/5n2/1B2p1B1/4P3/1Q6/PPP2PPP/2KR3R w k - 3 13",
    side: "w",
    goal: "win",
    stars: 2,
    tasks: ["keep", "alone"],
    moves: 5,
    topic: "kingAttack",
    section: "conditions-pour-attaquer",
  },
  {
    id: "grec",
    group: "middle",
    fen: "r1bq1rk1/pppn1ppp/2n1p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 1",
    side: "w",
    goal: "win",
    stars: 3,
    tasks: ["keep", "alone"],
    moves: 6,
    topic: "kingAttack",
    section: "techniques-douverture-de-lignes",
  },
  {
    id: "opposition",
    group: "pawns",
    fen: "8/8/4k3/8/4K3/4P3/8/8 b - - 0 1",
    side: "w",
    goal: "win",
    stars: 1,
    tasks: ["queen", "alone"],
    topic: "pawnEndgames",
    section: "lopposition",
  },
  {
    id: "carre",
    group: "pawns",
    // The note shows both sides to move; the lesson is Black's.
    fen: "8/8/4k3/P7/8/8/8/7K b - - 0 1",
    side: "b",
    goal: "hold",
    stars: 1,
    tasks: ["catch", "alone"],
    topic: "pawnEndgames",
    section: "règle-du-carré",
  },
  {
    id: "passe",
    group: "pawns",
    fen: "8/8/4k3/1p2P3/3P4/3K4/8/8 w - - 0 1",
    side: "w",
    goal: "win",
    stars: 2,
    tasks: ["take", "queen", "alone"],
    topic: "pawnEndgames",
    section: "pion-passé-protégé",
  },
  {
    id: "zugzwang",
    group: "pawns",
    fen: "8/8/8/2Kp4/3Pk3/8/8/8 b - - 0 1",
    side: "w",
    goal: "win",
    stars: 2,
    tasks: ["take", "queen", "alone"],
    topic: "pawnEndgames",
    section: "le-zugzwang",
  },
  {
    id: "percee",
    group: "pawns",
    fen: "8/5ppp/8/5PPP/8/k7/8/K7 w - - 0 1",
    side: "w",
    goal: "win",
    stars: 2,
    tasks: ["queen", "alone"],
    book: {
      "8/5ppp/8/5PPP/8/k7/8/K7": "g5g6",
      // 1…fxg6, then 2…gxh6
      "8/6pp/6p1/5P1P/8/k7/8/K7": "h5h6",
      "8/7p/6pp/5P2/8/k7/8/K7": "f5f6",
      // 1…hxg6, then 2…gxf6
      "8/5pp1/6p1/5P1P/8/k7/8/K7": "f5f6",
      "8/5p2/5pp1/7P/8/k7/8/K7": "h5h6",
      // 1…f6 and 1…h6
      "8/6pp/5pP1/5P1P/8/k7/8/K7": "g6h7",
      "8/5pp1/6Pp/5P1P/8/k7/8/K7": "g6f7",
    },
    topic: "pawnEndgames",
    section: "la-percée-breakthrough",
  },
  {
    id: "lucena",
    group: "rooks",
    fen: "3K4/3P1k2/8/8/8/8/2r5/4R3 w - - 0 1",
    side: "w",
    goal: "win",
    stars: 3,
    tasks: ["queen", "alone"],
    topic: "rookEndgames",
    section: "position-de-lucena-gain",
  },
  {
    id: "philidor",
    group: "rooks",
    fen: "4k3/1R6/r7/4PK2/8/8/8/8 w - - 0 1",
    side: "b",
    goal: "hold",
    stars: 3,
    tasks: ["hold", "alone"],
    moves: 12,
    topic: "rookEndgames",
    section: "position-de-philidor-nulle",
  },
  {
    id: "dame",
    group: "mates",
    fen: "8/8/8/4k3/8/8/8/3QK3 w - - 0 1",
    side: "w",
    goal: "win",
    stars: 1,
    tasks: ["mate", "within", "alone"],
    moves: 15,
    topic: "endgames",
    section: "mats-élémentaires",
  },
  {
    id: "tour",
    group: "mates",
    fen: "8/8/8/4k3/8/8/8/3RK3 w - - 0 1",
    side: "w",
    goal: "win",
    stars: 2,
    tasks: ["mate", "within", "alone"],
    moves: 25,
    topic: "endgames",
    section: "mats-élémentaires",
  },
];

export const positionById = (id: string): Position | null => POSITIONS.find((p) => p.id === id) ?? null;

/** The position whose board is `fen`'s, whoever is to move. */
export function positionOf(fen: string): Position | null {
  const board = fen.trim().split(" ")[0];
  return POSITIONS.find((p) => p.fen.split(" ")[0] === board) ?? null;
}

// ---------------------------------------------------------------------------
// How a game of it is going
// ---------------------------------------------------------------------------

/** Two pawns' worth: in these endgames the engine puts a won position well
 *  above (from 3) and a drawn one close to 0 (up to 0.6). */
const CLEAR = 200;

/** Is the goal still there? `score` in centipawns for the reader. */
export const onTrack = (goal: PositionGoal, score: number, clear = CLEAR): boolean => (goal === "win" ? score >= clear : score > -clear);

/** The move the position's notes give on this board, if any. */
export const bookMove = (p: Position, fen: string): string | null => p.book?.[fen.split(" ")[0]] ?? null;

export interface PositionState {
  /** The board now. */
  fen: string;
  /** The reader's moves so far, and whether one of them promoted a pawn. */
  mine: number;
  promoted: boolean;
  /** How the game ended by the rules, for the reader; null while it goes on. */
  end: "won" | "lost" | "draw" | null;
  /** The goal is still there after the reader's last move. */
  good: boolean;
  /** A hint or a take-back was used. */
  helped: boolean;
}

/**
 * Has the goal been reached, or missed for good? A mate always wins. In a
 * pawn or rook ending, a promotion that keeps the win is enough: the rest is
 * the elementary mates; in a middlegame, `moves` moves with the win kept.
 * Holding is a draw by the rules, or `moves` moves held.
 */
export function outcome(p: Position, s: PositionState): "won" | "failed" | null {
  if (s.end === "won") return "won";
  if (s.end === "lost") return "failed";
  if (p.goal === "hold") return s.end === "draw" || (s.good && !!p.moves && s.mine >= p.moves) ? "won" : null;
  if (s.end === "draw") return "failed";
  if (p.group === "middle") return s.good && !!p.moves && s.mine >= p.moves ? "won" : null;
  return s.good && s.promoted && p.group !== "mates" ? "won" : null;
}

/** Which tasks are ticked. "within" and "alone" only at the end: until then
 *  they can still be lost. */
export function tasksDone(p: Position, s: PositionState): Record<PositionTask, boolean> {
  const won = outcome(p, s) === "won";
  const theirs = p.side === "w" ? /p/ : /P/;
  const cleared = !theirs.test(s.fen.split(" ")[0]);
  return {
    take: cleared,
    queen: s.promoted,
    mate: s.end === "won",
    within: s.end === "won" && s.mine <= (p.moves ?? Infinity),
    catch: cleared && s.end === "draw",
    hold: won,
    keep: won,
    alone: won && !s.helped,
  };
}

/** The next position to play: the first not yet won after this one, going
 *  round; null when all the others are won. */
export function nextPosition(id: string, won: ReadonlySet<string>): Position | null {
  const i = POSITIONS.findIndex((p) => p.id === id);
  for (let k = 1; k < POSITIONS.length; k++) {
    const p = POSITIONS[(i + k) % POSITIONS.length];
    if (!won.has(p.id)) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Links from a note's board
// ---------------------------------------------------------------------------

/** "/echecs/#depuis=<fen>|<moves>": a game from the position reached after
 *  these moves (UCI), as the side to move, or as `as.color` against
 *  `as.level` ("…|b|facile"). Spaces are "_", so the link stays readable. */
export const fromLink = (fen: string, moves: readonly string[], as?: { color: "w" | "b"; level?: string | null }): string =>
  `/echecs/#depuis=${fen.trim().replace(/ /g, "_")}|${moves.join(",")}${as ? `|${as.color}${as.level ? `|${as.level}` : ""}` : ""}`;

export interface FromLink {
  fen: string;
  moves: string[];
  color?: "w" | "b";
  level?: string;
}
export function parseFrom(hash: string): FromLink | null {
  const m = /^depuis=([^|]+)\|([a-h1-8qrbn,]*)(?:\|([wb])(?:\|([a-z]+))?)?$/.exec(hash);
  if (!m) return null;
  return {
    fen: m[1].replace(/_/g, " "),
    moves: m[2].split(",").filter(Boolean),
    ...(m[3] ? { color: m[3] as "w" | "b" } : {}),
    ...(m[4] ? { level: m[4] } : {}),
  };
}
