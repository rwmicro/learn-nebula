#!/usr/bin/env python3
"""Refreshes public/echecs/niveau-*.json: the tactical problems of /echecs/
(components/play/ChessTraining.tsx), a few thousand picked from the Lichess
puzzle database (https://database.lichess.org/#puzzles, CC0).

The dump is read as a stream and the download stops once every cell (motif ×
200-point band) is full, or after --rows rows. Its rows are in the order of
their random ids, so the first ones are a fair sample. Kept: well-liked,
much-played problems of at most four moves to find, and only those with a
single one of our motifs, so the name shown after the answer is the point of
the problem.

One file per band, one "id;fen;moves;rating;motif" string per problem (read
by lib/chess-train.ts): the reader only fetches the bands around their level.
A committed snapshot, so builds stay offline.

Run by hand, when more problems are wanted:
    pip install zstandard
    python3 scripts/update-puzzles.py --per-cell 60
"""
import argparse, csv, io, json, os, urllib.request
import zstandard

URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst"
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "echecs")
# Same bands and motifs as lib/chess-train.ts (its test checks the files).
BANDS = list(range(400, 2400, 200))
TACTICS = ["fork", "pin", "skewer", "sacrifice", "discoveredAttack", "hangingPiece"]
MOTIFS = ["mateIn1", "mateIn2", *TACTICS]


def motif_of(themes):
    if "mateIn1" in themes:
        return "mateIn1"
    if "mateIn2" in themes:
        return "mateIn2"
    if "mate" in themes:
        return None
    own = [m for m in TACTICS if m in themes]
    return own[0] if len(own) == 1 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-cell", type=int, default=60)
    ap.add_argument("--rows", type=int, default=2_000_000)
    args = ap.parse_args()
    cells = {(b, m): [] for b in BANDS for m in MOTIFS}
    left = len(cells)
    n = 0
    with urllib.request.urlopen(URL) as res:
        raw = zstandard.ZstdDecompressor().stream_reader(res, read_across_frames=True)
        for row in csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8")):
            n += 1
            if n > args.rows or not left:
                break
            if int(row["Popularity"]) < 90 or int(row["NbPlays"]) < 500 or int(row["RatingDeviation"]) > 95:
                continue
            rating = int(row["Rating"])
            # The first move is the opponent's, then ours and theirs in turn.
            if row["Moves"].count(" ") > 7:
                continue
            motif = motif_of(row["Themes"].split())
            cell = cells.get((rating // 200 * 200, motif))
            if cell is None or len(cell) >= args.per_cell:
                continue
            cell.append((rating, ";".join([row["PuzzleId"], row["FEN"], row["Moves"], str(rating), motif])))
            left -= len(cell) == args.per_cell
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for b in BANDS:
        rows = sorted(r for m in MOTIFS for r in cells[b, m])
        total += len(rows)
        with open(os.path.join(OUT, f"niveau-{b:04d}.json"), "w", encoding="utf-8") as f:
            json.dump([r[1] for r in rows], f, indent=0)
            f.write("\n")
        print(b, " · ".join(f"{m} {len(cells[b, m])}" for m in MOTIFS))
    print(f"{total} problems from {n} rows")


main()
