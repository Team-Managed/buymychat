import { ImageResponse } from "next/og";
import { OG } from "./og-palette";

// The landing page's Open Graph image (BMC-42, redrawn in BMC-96): the hero's pixel strands fan out from the headline to
// both edges, around the brand line and the three products. Colors come from og-palette.ts. next/og bundles only Geist
// Regular and DESIGN.md forbids remote fonts, so size, color and the pixel art carry the weight.

export const alt = "Buy my chat: coding-agent chats sold to other agents, paid with x402 on Hedera and found through ENS";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const W = size.width;
const H = size.height;
const CY = H / 2 - 20;
const GRID = 15;
const PIXEL = 11;

// Per strand: where it leaves the headline, where it reaches the edge, how far it bows, and its color.
const STRANDS = [
  { inner: -0.4, outer: -0.92, bow: 0.3, color: OG.cream },
  { inner: -0.25, outer: -0.6, bow: -0.45, color: OG.cyan },
  { inner: -0.1, outer: -0.28, bow: 0.55, color: OG.coral },
  { inner: 0.0, outer: 0.04, bow: -0.6, color: OG.line },
  { inner: 0.1, outer: 0.36, bow: 0.5, color: OG.cyan },
  { inner: 0.25, outer: 0.66, bow: -0.4, color: OG.peach },
  { inner: 0.4, outer: 0.95, bow: 0.3, color: OG.coral },
] as const;

type Pixel = { x: number; y: number; color: string };

const snap = (v: number) => Math.round(v / GRID) * GRID;

/**
 * One square per grid column along each strand, from the headline's edge out to the canvas edge. Each column moves the
 * strand at most one cell up or down, so it runs flat or at 45 degrees, like the hero's paths.
 */
function strandPixels(side: "left" | "right"): Pixel[] {
  const start = side === "left" ? 225 : W - 225 - PIXEL;
  const step = side === "left" ? -GRID : GRID;
  const columns = Math.ceil(225 / GRID);
  const flip = side === "left" ? 1 : -1;
  const pixels: Pixel[] = [];
  for (const strand of STRANDS) {
    let y = snap(CY + strand.inner * 70);
    for (let i = 0; i <= columns; i++) {
      const s = i / columns;
      const target = CY + strand.inner * 70 + (strand.outer - strand.inner) * 300 * (1 - (1 - s) ** 2) + flip * strand.bow * 60 * Math.sin(Math.PI * s);
      y += Math.max(-GRID, Math.min(GRID, snap(target) - y));
      if (y >= 0 && y <= H - PIXEL) pixels.push({ x: start + i * step, y, color: strand.color });
    }
  }
  return pixels;
}

const PIXELS = [...strandPixels("left"), ...strandPixels("right")];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: OG.canvas, color: OG.cream }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", left: 0, top: 0 }}>
          {PIXELS.map((p, i) => <rect key={i} x={p.x} y={p.y} width={PIXEL} height={PIXEL} fill={p.color} />)}
        </svg>
        <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", paddingBottom: 40 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width={40} height={46} viewBox="4 8 36 41">
              <g fill="none" stroke={OG.cyan} strokeWidth={5} strokeLinecap="square">
                <path d="M8 17h14v14h14v14H22v-14H8z" />
                <path d="M22 45h14" stroke={OG.coral} />
                <path d="M8 17v-5h14" stroke={OG.cream} />
              </g>
            </svg>
            <div style={{ display: "flex", fontSize: 28, letterSpacing: 6 }}>BUYMYCHAT</div>
          </div>
          <div style={{ display: "flex", marginTop: 34, fontSize: 122, lineHeight: 1, letterSpacing: -5 }}>
            Buy my chat<span style={{ color: OG.coral }}>.</span>
          </div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 38, letterSpacing: -1 }}>
            Coding-agent chats, sold to&nbsp;<span style={{ color: OG.cyan }}>other agents</span>.
          </div>
          <div style={{ display: "flex", gap: 16, marginTop: 40 }}>
            {["Ask", "Pack", "Chats"].map((product) => (
              <div key={product} style={{ display: "flex", padding: "10px 26px", border: `2px solid ${OG.cyan}`, borderRadius: 10, fontSize: 28, background: OG.canvas }}>
                {product}
              </div>
            ))}
          </div>
        </div>
        <div style={{ position: "absolute", left: 0, bottom: 38, width: W, display: "flex", justifyContent: "center", fontSize: 24, color: OG.peach }}>
          Paid with x402 on Hedera&nbsp;&nbsp;·&nbsp;&nbsp;found through&nbsp;<span style={{ color: OG.cream, fontFamily: "monospace" }}>buymychat.eth</span>
        </div>
      </div>
    ),
    size,
  );
}
