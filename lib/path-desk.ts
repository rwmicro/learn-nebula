// The desktop /parcours/ (components/paths/ParcoursDesk.tsx): what is worked
// out at build from the reading paths, pure so it can be tested. The lines
// (paths that follow one another through `suite:`), the paths by the time
// they take, and the greeting each language tile shows.

import type { PathFamily } from "./path-family";

export interface DeskLinePath {
  slug: string;
  /** "Réseau : des modèles OSI aux attaques". */
  name: string;
  discipline: string;
  family: PathFamily | null;
  minutes: number;
  prev?: string;
  next?: string;
}

export interface DeskLine {
  family: PathFamily | null;
  discipline: string;
  /** In order, each station a path. `label` is the short name, or the part
   *  after " : " when the whole line shares one ("Philosophie : …"). */
  stations: { slug: string; label: string; sub: boolean }[];
  minutes: number;
  /** Its paths come from more than one discipline (it is named after the
   *  family then). */
  mixed: boolean;
}

const title = (name: string) => {
  const i = name.indexOf(" : ");
  return i > 0 ? name.slice(0, i) : name;
};
const after = (name: string) => {
  const i = name.indexOf(" : ");
  return i > 0 ? name.slice(i + 3) : name;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The chains of two paths or more, longest first. A family can be left out
 *  (the languages, which have their tiles). */
export function deskLines(paths: DeskLinePath[], skip: (PathFamily | null)[] = []): DeskLine[] {
  const by = new Map(paths.map((p) => [p.slug, p]));
  const lines: DeskLine[] = [];
  for (const head of paths) {
    if (!head.next || (head.prev && by.has(head.prev))) continue;
    const chain: DeskLinePath[] = [];
    const seen = new Set<string>();
    for (let p: DeskLinePath | undefined = head; p && !seen.has(p.slug); p = p.next ? by.get(p.next) : undefined) {
      seen.add(p.slug);
      chain.push(p);
    }
    if (chain.length < 2 || skip.includes(head.family)) continue;
    const titles = chain.map((p) => title(p.name));
    // "Philosophie en culture générale", "Philosophie : de l'Antiquité aux
    // modernes"…: a line whose stations share a first word drops it.
    const word = titles[0].split(" ")[0];
    const shared = new Set(titles).size < titles.length && titles.every((x) => x.split(" ")[0] === word);
    const strip = (s: string) => cap(s.replace(/^(de l['’]|de la |du |des |de |les |le |la |l['’]|en )/i, ""));
    lines.push({
      family: head.family,
      discipline: head.discipline,
      mixed: new Set(chain.map((p) => p.discipline)).size > 1,
      stations: chain.map((p) => {
        if (!shared) return { slug: p.slug, label: title(p.name), sub: false };
        const rest = title(p.name).slice(word.length).trim();
        return { slug: p.slug, label: strip(rest || after(p.name)), sub: !rest };
      }),
      minutes: chain.reduce((s, p) => s + p.minutes, 0),
    });
  }
  return lines.sort((a, b) => b.stations.length - a.stations.length);
}

export interface PlacedLine extends DeskLine {
  /** Left and right ends of the line and its height in the 1070-wide SVG. */
  x0: number;
  x1: number;
  y: number;
  /** Where its name sits. */
  tx: number;
  ty: number;
}

/** Rows of lines: a long one alone, short ones side by side, each as wide as
 *  its stations need. Returns the lines placed and the SVG's height. */
export function placeLines(lines: DeskLine[], width = 1070, perRow = 10): { lines: PlacedLine[]; height: number } {
  const rows: DeskLine[][] = [];
  for (const l of lines) {
    const row = rows.find((r) => r.reduce((n, x) => n + x.stations.length, 0) + l.stations.length <= perRow && r[0].stations.length < 6);
    if (row && l.stations.length < 6) row.push(l);
    else rows.push([l]);
  }
  const out: PlacedLine[] = [];
  const ROW = 150;
  const GAP = 80;
  rows.forEach((row, r) => {
    const y0 = r * ROW + (r ? 6 : 0);
    if (row.length === 1) {
      out.push({ ...row[0], x0: 40, x1: width - 40, y: y0 + 92, tx: 0, ty: y0 + 22 });
      return;
    }
    // Each line's share: its gaps between stations, plus room for a label at
    // each end.
    const units = row.map((l) => l.stations.length - 1 + 0.6);
    const total = units.reduce((a, b) => a + b, 0);
    const free = width - GAP * (row.length - 1);
    let x = 0;
    row.forEach((l, i) => {
      const w = (free * units[i]) / total;
      const pad = Math.min(40, w * 0.15);
      out.push({ ...l, x0: x + pad, x1: x + w - pad, y: y0 + 92, tx: x, ty: y0 + 22 });
      x += w + GAP;
    });
  });
  return { lines: out, height: rows.length * ROW + 6 };
}

export interface TimedPath {
  slug: string;
  minutes: number;
}

/** Four quick ones, four of about an hour, the four longest. */
export function timeBuckets<T extends TimedPath>(paths: T[], n = 4): [T[], T[], T[]] {
  const asc = [...paths].sort((a, b) => a.minutes - b.minutes || a.slug.localeCompare(b.slug));
  const quick = asc.slice(0, n);
  const long = [...asc].reverse().slice(0, n);
  const used = new Set([...quick, ...long].map((p) => p.slug));
  const hour = asc
    .filter((p) => !used.has(p.slug))
    .sort((a, b) => Math.abs(a.minutes - 60) - Math.abs(b.minutes - 60))
    .slice(0, n)
    .sort((a, b) => a.minutes - b.minutes);
  return [quick, hour, long];
}

/** "Bonjour" in each language a path teaches, and the script class its tile
 *  sets it in (assets/css/parcours-desk.css). Keyed by the path's short name
 *  as the vault writes it. */
export const LANG_HELLO: Record<string, [string, string?]> = {
  Allemand: ["Guten Tag"],
  Anglais: ["Hello"],
  "Arabe libanais": ["مرحبا", "ar"],
  "Arabe standard": ["السلام عليكم", "ar"],
  Azéri: ["Salam"],
  Espagnol: ["¡Hola!"],
  Hakka: ["你好", "zh"],
  Hindi: ["नमस्ते", "hi"],
  Indonésien: ["Halo"],
  Italien: ["Ciao"],
  Kabyle: ["Azul"],
  Malais: ["Selamat"],
  Mandarin: ["你好", "zh"],
  Ouïghour: ["ياخشىمۇسىز", "ar"],
  Roumain: ["Bună ziua"],
  Sambas: ["Kalimantan", "x"],
  Tamoul: ["வணக்கம்", "ta"],
  "Tok Pisin": ["Gude"],
  Turc: ["Merhaba"],
};

export interface ShelfBook {
  slug: string;
  family: PathFamily | null;
  notes: number;
}

/** A book's share of its shelf (the CSS flex-grow of its spine): its notes,
 *  plus a little so a three-note path still has a spine one can point at. */
export const shelfWeight = (notes: number) => notes + 8;

/**
 * The first-visit shelf (components/paths/ParcoursShelf.tsx): the books in
 * family order; inside a family, the stations of its lines first (longest
 * line first, in line order), then the other paths, most notes first. A line
 * is drawn over its books only when it placed every one of them itself (a
 * line sharing stations with a longer one is left to the "Lignes" section)
 * and they stand on one shelf: the shelves are cut near equal weight, never
 * inside a drawn line.
 */
export function shelfLayout(
  books: ShelfBook[],
  lines: DeskLine[],
  families: (PathFamily | null)[],
  shelves = 2,
): { rows: string[][]; lines: number[] } {
  const by = new Map(books.map((b) => [b.slug, b]));
  const order: string[] = [];
  const placed = new Set<string>();
  const runs: { line: number; from: number; to: number }[] = [];
  for (const fam of families) {
    lines.forEach((l, i) => {
      if (l.family !== fam) return;
      const own = l.stations.map((s) => s.slug).filter((s) => by.has(s) && by.get(s)!.family === fam);
      const fresh = own.filter((s) => !placed.has(s));
      if (fresh.length === own.length && own.length === l.stations.length) runs.push({ line: i, from: order.length, to: order.length + own.length });
      for (const s of fresh) {
        placed.add(s);
        order.push(s);
      }
    });
    books
      .filter((b) => b.family === fam && !placed.has(b.slug))
      .sort((a, b) => b.notes - a.notes || a.slug.localeCompare(b.slug))
      .forEach((b) => {
        placed.add(b.slug);
        order.push(b.slug);
      });
  }
  const w = order.map((s) => shelfWeight(by.get(s)!.notes));
  const total = w.reduce((a, b) => a + b, 0);
  const inside = (cut: number) => runs.some((r) => cut > r.from && cut < r.to);
  const cuts: number[] = [];
  for (let k = 1; k < shelves; k++) {
    const goal = (total * k) / shelves;
    let best = -1;
    let acc = 0;
    let bestGap = Infinity;
    for (let c = 1; c < order.length; c++) {
      acc += w[c - 1];
      if (inside(c) || cuts.includes(c)) continue;
      if (Math.abs(acc - goal) < bestGap) {
        bestGap = Math.abs(acc - goal);
        best = c;
      }
    }
    if (best > 0) cuts.push(best);
  }
  cuts.sort((a, b) => a - b);
  const bounds = [0, ...cuts, order.length];
  const rows = bounds.slice(1).map((end, i) => order.slice(bounds[i], end));
  return { rows, lines: runs.map((r) => r.line) };
}

/** What a line drawn over the shelf covers, label included, and the height
 *  (px from the top of the shelves) its books ask for. */
export interface ShelfSpan {
  from: number;
  to: number;
  y: number;
}

/** A line and the label above it. */
const SPAN_STEP = 36;

/**
 * The lines' heights once none runs through another's label: from the right,
 * each goes above those it would touch. The one on the left is the one
 * raised, so the ties down to its books cross nothing.
 */
export function stackSpans(spans: ShelfSpan[]): number[] {
  const ys = spans.map((s) => s.y);
  const order = spans.map((_, i) => i).sort((a, b) => spans[b].from - spans[a].from);
  order.forEach((i, k) => {
    const before = order.slice(0, k).filter((j) => spans[j].from < spans[i].to && spans[j].to > spans[i].from);
    // Lowest first: clearing one may bring the line into the next.
    before.sort((a, b) => ys[b] - ys[a]);
    for (const j of before) if (Math.abs(ys[j] - ys[i]) < SPAN_STEP) ys[i] = ys[j] - SPAN_STEP;
  });
  return ys;
}
