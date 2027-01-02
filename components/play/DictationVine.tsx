import { BIRD } from "@/lib/dictation-art";

// The plant of a dictation: one leaf per sound (green with a flower when
// right, yellow when missed), the bird perched on the one being written. It
// climbs on a computer and lies down on a phone; both are drawn and
// dictee.css shows one.

type P = [number, number];
const climb = (t: number): P => [180 + 62 * Math.sin(t * 7.2), 590 - t * 430];
const lie = (t: number): P => [6 + t * 332, 96 - 10 * Math.sin(t * 5.5)];
const pathOf = (f: (t: number) => P) =>
  "M" + Array.from({ length: 41 }, (_, k) => f(k / 40).map((x) => x.toFixed(1)).join(" ")).join("L");
const PATHS = { climb: pathOf(climb), lie: pathOf(lie) };

function Stem({
  f,
  d,
  box,
  total,
  done,
  at,
  turn,
  scale,
  children,
}: {
  f: (t: number) => P;
  d: string;
  box: string;
  total: number;
  done: boolean[];
  at: number;
  turn: (odd: boolean) => string;
  scale: number;
  children?: React.ReactNode;
}) {
  return (
    <svg className="dc-vine" viewBox={box} preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      {children}
      <path d={d} fill="none" stroke="var(--dc-stem)" strokeWidth="6" strokeLinecap="round" />
      {Array.from({ length: total }, (_, k) => {
        const [x, y] = f((k + 1) / (total + 0.6));
        const odd = k % 2 === 1;
        return (
          <g key={k} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) ${turn(odd)} scale(${scale})`}>
            {k >= done.length ? (
              <circle className={`dc-bud${k === at ? " dc-now" : ""}`} r="6" cx="5" cy="-2" />
            ) : (
              <path className={`dc-leaf${odd ? " dc-b" : ""}${done[k] ? "" : " dc-dry"}`} d="M0 0C4-15 24-24 46-17 38 3 18 12 0 0z" />
            )}
            {done[k] && (
              <g transform="translate(44 -16)">
                <g className="dc-flo">
                  <g fill="var(--dc-blossom)">
                    <circle cx="0" cy="-7" r="5.6" />
                    <circle cx="6.6" cy="-2" r="5.6" />
                    <circle cx="4" cy="5.6" r="5.6" />
                    <circle cx="-4" cy="5.6" r="5.6" />
                    <circle cx="-6.6" cy="-2" r="5.6" />
                  </g>
                  <circle r="4" fill="var(--dc-sun)" />
                </g>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const pct = (x: number, of: number) => `${((100 * x) / of).toFixed(2)}%`;
const Bird = ({ at: [x, y], of: [w, h] }: { at: P; of: P }) => (
  <div className="dc-perch" style={{ left: pct(x, w), top: pct(y, h) }} dangerouslySetInnerHTML={{ __html: BIRD }} />
);

export function DictationVine({
  total,
  done,
  at,
  end,
  caption,
  sub,
}: {
  total: number;
  /** Right or wrong, one per sound answered. */
  done: boolean[];
  /** The sound being written. */
  at: number;
  end: boolean;
  caption: string;
  sub: string;
}) {
  const t = end ? 1 : (Math.min(at, total - 1) + 1) / (total + 0.6);
  const shared = { total, done, at: end ? -1 : at };
  return (
    <div className="dc-scene" dir="ltr">
      <svg className="dc-sky" viewBox="0 0 360 200" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
        <circle cx="292" cy="62" r="25" fill="var(--dc-sun)" opacity=".75" />
        <g fill="var(--dc-cloud)" opacity=".75">
          <path className="dc-fl" d="M40 104a13 13 0 0 1 3-25 20 20 0 0 1 37-4 15 15 0 0 1 20 29z" />
          <path className="dc-fl dc-fl2" d="M218 92a11 11 0 0 1 3-21 17 17 0 0 1 32-3 13 13 0 0 1 17 24z" />
        </g>
      </svg>
      <div className="dc-vert">
        <Stem
          {...shared}
          f={climb}
          d={PATHS.climb}
          box="0 0 360 700"
          turn={(odd) => (odd ? "rotate(-14)" : "scale(-1 1) rotate(-14)")}
          scale={1.35}
        >
          <path d="M-60 676c90-34 390-34 480 0v60H-60z" fill="var(--dc-sol)" />
        </Stem>
        <svg className="dc-vine" viewBox="0 0 360 700" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
          <path d="M128 598h104l-13 74h-78z" fill="var(--dc-pot)" />
          <rect x="118" y="582" width="124" height="24" rx="5" fill="var(--dc-rim)" />
        </svg>
        <div className="dc-box">
          <Bird at={climb(t)} of={[360, 700]} />
        </div>
      </div>
      <div className="dc-hori">
        <div className="dc-hbox">
          <Stem
            {...shared}
            f={lie}
            d={PATHS.lie}
            box="0 0 360 136"
            turn={(odd) => (odd ? "rotate(70)" : "rotate(-58)")}
            scale={0.68}
          />
          <Bird at={lie(end ? 0.9 : Math.max(0.13, Math.min(0.86, t)))} of={[360, 136]} />
        </div>
      </div>
      <p className="dc-cap" dir="auto">
        {caption}
        <small>{sub}</small>
      </p>
    </div>
  );
}
