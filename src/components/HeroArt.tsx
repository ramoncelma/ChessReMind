// A corner of an enamelled board, for the panel that opens the home screen. Drawn here so
// that it's there offline and in both themes. Decorative.

const N = 4; // squares a side
const W = 23; // half a square, across and down
const H = 13;
const TOP = 14;
const EDGE = 13; // how thick the board is
const RIM = 5;

const LEFT = 100 - N * W - RIM * 1.77;
const RIGHT = 200 - LEFT;
const MID = TOP + N * H;
const BOTTOM = TOP + 2 * N * H + RIM;
const surface = `M100 ${TOP - RIM}L${RIGHT} ${MID}L100 ${BOTTOM}L${LEFT} ${MID}z`;

const squares = Array.from({ length: N * N }, (_, i) => {
  const [r, c] = [Math.floor(i / N), i % N];
  // Each square is a drop of enamel, a little apart from the next.
  const [x, y] = [100 + (c - r) * W, TOP + (c + r) * H + 0.6];
  const [w, h] = [W - 1, H - 0.6];
  return {
    dark: (r + c) % 2 === 1,
    d: `M${x} ${y}l${w} ${h}l${-w} ${h}l${-w} ${-h}z`,
    shine: `M${x - w + 3} ${y + h - 0.3}L${x} ${y + 1.6}L${x + w - 3} ${y + h - 0.3}`,
  };
});

export function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 200 150" aria-hidden="true">
      <defs>
        <linearGradient id="ha-black" x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#6a6e80" />
          <stop offset="0.35" stopColor="#23252f" />
          <stop offset="1" stopColor="#07080c" />
        </linearGradient>
        <linearGradient id="ha-white" x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#f3f4f9" />
          <stop offset="1" stopColor="#cfd3e0" />
        </linearGradient>
        <linearGradient id="ha-left">
          <stop offset="0" stopColor="#4a4d5c" />
          <stop offset="0.3" stopColor="#1a1b23" />
          <stop offset="0.62" stopColor="#7d8194" />
          <stop offset="0.74" stopColor="#1d1e27" />
          <stop offset="1" stopColor="#0b0c11" />
        </linearGradient>
        <linearGradient id="ha-right">
          <stop offset="0" stopColor="#0b0c11" />
          <stop offset="0.6" stopColor="#20222b" />
          <stop offset="1" stopColor="#4a4d5c" />
        </linearGradient>
        <linearGradient id="ha-gloss" gradientUnits="userSpaceOnUse" x1="40" y1="20" x2="140" y2="110">
          <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.04" />
        </linearGradient>
        <radialGradient id="ha-shadow">
          <stop offset="0" stopColor="#0c0d18" stopOpacity="0.4" />
          <stop offset="1" stopColor="#0c0d18" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ha-glint">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.25" stopColor="#fff" stopOpacity="0.7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <clipPath id="ha-top">
          <path d={surface} />
        </clipPath>
      </defs>
      <ellipse cx="100" cy="108" rx="98" ry="40" fill="url(#ha-shadow)" />
      <path d={`M${LEFT} ${MID}v${EDGE}L100 ${BOTTOM + EDGE}V${BOTTOM}z`} fill="url(#ha-left)" />
      <path d={`M${RIGHT} ${MID}v${EDGE}L100 ${BOTTOM + EDGE}V${BOTTOM}z`} fill="url(#ha-right)" />
      <path d={surface} fill="#15161d" />
      {squares.map((s) => (
        <g key={s.d}>
          <path d={s.d} fill={s.dark ? "url(#ha-black)" : "url(#ha-white)"} strokeLinejoin="round" />
          <path d={s.shine} fill="none" stroke="#fff" strokeWidth="0.9" opacity={s.dark ? 0.55 : 1} />
        </g>
      ))}
      {/* A window reflected across the whole surface. */}
      <g clipPath="url(#ha-top)" fill="url(#ha-gloss)">
        <path d="M58 0h44L70 150H26z" />
        <path d="M112 0h12L92 150H80z" />
      </g>
      <path
        d={`M${LEFT} ${MID}L100 ${BOTTOM}L${RIGHT} ${MID}`}
        fill="none"
        stroke="#fff"
        strokeWidth="1.2"
        strokeLinejoin="round"
        opacity="0.75"
      />
      <ellipse cx="62" cy="43" rx="13" ry="7" fill="url(#ha-glint)" transform="rotate(-29 62 43)" />
      <circle cx="100" cy={BOTTOM} r="6" fill="url(#ha-glint)" />
    </svg>
  );
}
