import { sanFor } from "@/lib/chess-play";
import { gainOf, lineSans } from "@/lib/chess-train";

/** A line in notation as chips, the reader's moves in green, and what it
 *  wins in material: under a solved problem and a playable card. */
export function LineMoves({
  fen,
  line,
  locale,
  tr,
}: {
  fen: string;
  line: readonly string[];
  locale: string;
  tr: (k: string, v?: Record<string, string | number>) => string;
}) {
  const gain = gainOf(fen, line);
  return (
    <p className="chess-line" dir="ltr">
      {lineSans(fen, line).map((m, i) => (
        <span key={i} className={m.mine ? "is-mine" : undefined}>
          {m.n && `${m.n} `}
          {sanFor(m.san, locale)}
        </span>
      ))}
      {gain > 0 && <span className="is-gain">{tr("chessTrain.gain", { n: gain })}</span>}
    </p>
  );
}
