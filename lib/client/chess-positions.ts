import { POSITIONS_KEY, parsePositions, type PositionRecords } from "../chess-records";

/** The reader's record of the positions played out (/echecs/#positions). */
export function loadPositions(): PositionRecords {
  try {
    return parsePositions(localStorage.getItem(POSITIONS_KEY));
  } catch {
    return {};
  }
}

/** Applied to what is stored now: another tab may have written since. */
export function updatePositions(f: (r: PositionRecords) => PositionRecords): PositionRecords {
  const next = f(loadPositions());
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: kept for this visit */
  }
  return next;
}
