import styles from "./pixel-margin-art.module.css";

type PixelSide = "left" | "right";
type PageLayout = "buy" | "listing" | "sell";

const strands = [
  { color: "#FDFCDC", amplitude: 0.62, phase: 0.0 },
  { color: "#00AFB9", amplitude: 0.42, phase: 0.7 },
  { color: "#0081A7", amplitude: 0.21, phase: 1.4 },
  { color: "#FED9B7", amplitude: 0.0, phase: 2.1 },
  { color: "#F07167", amplitude: -0.21, phase: 2.8 },
  { color: "#00AFB9", amplitude: -0.42, phase: 3.5 },
  { color: "#FDFCDC", amplitude: -0.62, phase: 4.2 },
] as const;

const columns = 9;
const rows = 18;
const step = 14;
const pixel = 10;

function pixelsFor(side: PixelSide) {
  return strands.flatMap((strand, strandIndex) =>
    Array.from({ length: columns }, (_, column) => {
      const distance = side === "left"
        ? (columns - 1 - column) / (columns - 1)
        : column / (columns - 1);
      const spread = Math.pow(distance, 0.85);
      const wave = Math.sin(distance * Math.PI * 2.2 + strand.phase);
      const row = Math.round(rows / 2 + (strand.amplitude * 0.82 + wave * 0.22 * (strand.amplitude || 0.2)) * spread * rows);
      if (row < 0 || row >= rows) return null;
      return { key: strandIndex + "-" + column, x: column * step, y: row * step, color: strand.color };
    }),
  ).filter((dot): dot is NonNullable<typeof dot> => dot !== null);
}

export function PixelMarginArt({ side, layout }: { side: PixelSide; layout: PageLayout }) {
  return (
    <div className={[styles.art, styles[side], styles[layout]].join(" ")} aria-hidden="true">
      <svg viewBox="0 0 126 252" focusable="false">
        {pixelsFor(side).map((dot) => <rect key={dot.key} x={dot.x} y={dot.y} width={pixel} height={pixel} fill={dot.color} />)}
      </svg>
    </div>
  );
}
