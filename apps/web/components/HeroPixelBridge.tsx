"use client";

import { useEffect, useRef } from "react";

interface Strand {
  color: string;
  ampScale: number;
  phase: number;
  speed: number;
}

const STRANDS: Strand[] = [
  { color: "#FDFCDC", ampScale: 0.62, phase: 0.0, speed: 1.0 },
  { color: "#00AFB9", ampScale: 0.42, phase: 0.7, speed: 1.12 },
  { color: "#0081A7", ampScale: 0.21, phase: 1.4, speed: 0.94 },
  { color: "#FED9B7", ampScale: 0.0, phase: 2.1, speed: 1.05 },
  { color: "#F07167", ampScale: -0.21, phase: 2.8, speed: 0.98 },
  { color: "#00AFB9", ampScale: -0.42, phase: 3.5, speed: 1.08 },
  { color: "#FDFCDC", ampScale: -0.62, phase: 4.2, speed: 0.92 },
];

interface HeroPixelBridgeProps {
  side: "left" | "right";
}

export function HeroPixelBridge({ side }: HeroPixelBridgeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let animId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const cellSize = 11;
    const gap = 3;
    const step = cellSize + gap;

    const drawFrame = (timeMs: number) => {
      const t = timeMs * 0.001;
      ctx.clearRect(0, 0, width, height);

      const cols = Math.ceil(width / step);
      const rows = Math.ceil(height / step);
      const centerY = rows / 2;

      for (let s = 0; s < STRANDS.length; s++) {
        const strand = STRANDS[s];
        const revolution = t * 1.4 * strand.speed;

        for (let c = 0; c < cols; c++) {
          // 0 at the text-attachment knot, 1 at the outer edge
          const distNorm =
            side === "left"
              ? (cols - 1 - c) / Math.max(1, cols - 1)
              : c / Math.max(1, cols - 1);

          // Branching envelope: converges to a tight point at the text knot, then fans out wide
          const branchSpread = Math.pow(distNorm, 0.85);
          const wave = Math.sin(distNorm * Math.PI * 2.2 + strand.phase + revolution);
          const yFloat = centerY + (strand.ampScale * 0.82 + wave * 0.22 * (strand.ampScale || 0.2)) * branchSpread * rows;
          const r = Math.round(yFloat);

          if (r < 0 || r >= rows) continue;

          const x = c * step;
          const y = r * step;

          ctx.globalAlpha = 0.85;
          ctx.fillStyle = strand.color;
          ctx.fillRect(x, y, cellSize, cellSize);

          const pulse = (c - Math.floor(t * 12 * strand.speed) + s * 2) % 4 === 0;
          if (pulse) {
            ctx.fillStyle = "#040d11";
            ctx.font = `700 ${Math.floor(cellSize * 0.72)}px ui-monospace, SFMono-Regular, Consolas, monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(">", x + cellSize / 2, y + cellSize / 2 + 0.5);
          }
        }
      }

      ctx.globalAlpha = 1;
    };

    if (reducedMotion) {
      drawFrame(0);
    } else {
      const loop = (now: number) => {
        drawFrame(now);
        animId = requestAnimationFrame(loop);
      };
      animId = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(animId);
      observer.disconnect();
    };
  }, [side]);

  return <canvas ref={canvasRef} className={`hero-bridge-canvas hero-bridge-${side}`} aria-hidden="true" />;
}
