"use client";

import { useEffect, useRef } from "react";

const COLORS = ["#FDFCDC", "#00AFB9", "#0081A7", "#FED9B7", "#F07167"];

export function HowItWorksBridge() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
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

    const draw = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = false;
      const cell = 8;
      const deckY = Math.round(height * 0.52 / cell) * cell;
      const left = cell;
      const right = width - cell;
      const forkX = Math.round(width * 0.84 / cell) * cell;

      // Pixel suspension bridge spans the full landscape.
      for (let x = left; x <= right; x += cell) {
        const t = (x - left) / Math.max(1, right - left);
        const archY = deckY - Math.sin(t * Math.PI) * Math.min(height * 0.27, 88);
        ctx.fillStyle = COLORS[Math.floor(x / cell) % COLORS.length];
        ctx.fillRect(x, Math.round(archY / cell) * cell, 6, 6);
        if (x % (cell * 3) === 0) {
          ctx.fillStyle = "#FED9B7";
          for (let y = Math.round(archY / cell) * cell + cell; y < deckY; y += cell) ctx.fillRect(x, y, 5, 5);
        }
      }

      for (let x = left - cell; x <= right; x += cell) {
        ctx.fillStyle = COLORS[Math.floor(x / cell + 1) % COLORS.length];
        ctx.fillRect(x, deckY, 8, 8);
      }

      // Four block piers carry the long span.
      for (const ratio of [0.2, 0.4, 0.6, 0.8]) {
        const pierX = Math.round(width * ratio / cell) * cell;
        for (let y = deckY + cell; y < height - cell; y += cell) {
          ctx.fillStyle = y % (cell * 2) ? "#0081A7" : "#FED9B7";
          ctx.fillRect(pierX, y, 7, 7);
          ctx.fillRect(pierX + cell, y, 7, 7);
        }
      }

      // At the far end, a purchased session can continue into agent use or a royalty-bearing fork.
      const branchStart = deckY + 4;
      const branchEndX = width - cell * 2;
      const endpoints = [height * 0.12, height * 0.88];
      endpoints.forEach((endY, branch) => {
        const count = Math.ceil(Math.max(branchEndX - forkX, Math.abs(endY - branchStart)) / cell);
        for (let i = 0; i <= count; i++) {
          const t = i / count;
          const x = Math.round((forkX + (branchEndX - forkX) * t) / cell) * cell;
          const y = Math.round((branchStart + (endY - branchStart) * t) / cell) * cell;
          ctx.fillStyle = i === count ? "#FDFCDC" : branch === 0 ? "#00AFB9" : "#FED9B7";
          ctx.fillRect(x, y, 6, 6);
        }
      });

      const progress = (now * 0.001 * 0.14) % 1;
      const packetX = left + progress * (forkX - left);
      const packetT = (packetX - left) / Math.max(1, right - left);
      const packetY = deckY - Math.sin(packetT * Math.PI) * Math.min(height * 0.27, 88) + 8;
      ctx.fillStyle = "#FDFCDC";
      ctx.fillRect(Math.round(packetX / cell) * cell, Math.round(packetY / cell) * cell, 8, 8);
    };

    if (reducedMotion) draw(0);
    else {
      const loop = (now: number) => {
        draw(now);
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="how-bridge-canvas" role="img" aria-label="Animated pixel suspension bridge that branches toward agent use and royalty sharing" />;
}
