import { t, type Locale } from "@/lib/i18n";

// /graph/ while /graph-data.json loads (GraphLoader.tsx): a tree that grows
// from the middle, drawn where the wheel will be, with its own title and
// intro and the silhouettes of the search box and the panel. Decorative: the
// branches mean nothing, and are the same at every build.

const TRUNKS = 15;
const TWIGS = 5;
const FAMILIES = ["sciences", "informatique", "vivant", "pensee", "societe", "arts", "langues"];

/** A small fixed-seed generator: the server and the browser draw the same. */
function seeded(seed: number) {
  let s = seed;
  return (a: number, b: number) => {
    s = (s * 48271) % 2147483647;
    return a + ((b - a) * s) / 2147483647;
  };
}

interface Sketch {
  branches: { d: string; c: string }[];
  dots: { x: number; y: number; r: number; c: string; f: string }[];
}

const SKETCH: Sketch = (() => {
  const rnd = seeded(7);
  const at = (r: number, a: number): [number, number] => [Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))];
  const out: Sketch = { branches: [], dots: [] };
  for (let i = 0; i < TRUNKS; i++) {
    const a = (2 * Math.PI * i) / TRUNKS + rnd(-0.06, 0.06);
    const r = 150 + rnd(-22, 30);
    const f = FAMILIES[i % FAMILIES.length];
    const [x, y] = at(r, a);
    out.branches.push({ d: `M0 0Q${at(r * 0.55, a - 0.35).join(" ")} ${x} ${y}`, c: `is-t${i % 3}` });
    out.dots.push({ x, y, r: 4.5, c: `is-t${i % 3}`, f });
    for (let k = 0; k < TWIGS; k++) {
      const [X, Y] = at(284 + rnd(-12, 12), a + (k - (TWIGS - 1) / 2) * 0.078);
      const c = `is-u${(i + k) % 3}`;
      out.branches.push({ d: `M${x} ${y}Q${at(r + 60, a).join(" ")} ${X} ${Y}`, c });
      out.dots.push({ x: X, y: Y, r: 3.6, c, f });
    }
  }
  return out;
})();

export function GraphSketch({ locale }: { locale: Locale }) {
  return (
    <div className="graph-page graph-loading" aria-busy="true">
      <svg className="graph-sketch" viewBox="-379 -379 758 758" aria-hidden="true">
        {SKETCH.branches.map((b, i) => (
          <path key={i} className={b.c} d={b.d} pathLength={1} />
        ))}
        {SKETCH.dots.map((d, i) => (
          <circle key={i} className={d.c} data-family={d.f} cx={d.x} cy={d.y} r={d.r} />
        ))}
        <circle className="graph-sketch-seed" r="6" />
      </svg>
      <div className="cg-intro">
        <p className="cg-intro-t">{t("graph.title", undefined, locale)}</p>
        <p className="cg-intro-p">{t("graph.intro", undefined, locale)}</p>
      </div>
      <i className="cg-locate graph-wait-search sk" aria-hidden="true" />
      <div className="cg-panel graph-wait-panel" aria-hidden="true">
        <i className="sk" />
        <i className="sk" />
        <i className="sk" />
        <i className="sk" />
      </div>
      <p className="graph-wait-text" role="status">
        {t("graph.loading", undefined, locale)}
      </p>
    </div>
  );
}
