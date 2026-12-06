"use client";

import { useEffect, useRef } from "react";
import { animateWhenVisible } from "./animate-when-visible";

type Scene = "vault" | "publish" | "device" | "payment" | "governance";
const COLORS = ["#FDFCDC", "#00AFB9", "#0081A7", "#FED9B7", "#F07167", "#00AFB9", "#FDFCDC"];
const LABELS: Record<Scene, string> = {
  vault: "Pixel rows of Claude Code, Codex, and Antigravity chats flow through redaction into Neon",
  publish: "Approved notes move from review into the store",
  device: "Kunal and Tyra ENS names connect through diagonal pixel branches to a shared project with the Claude Code logo",
  payment: "A payment crosses a pixel bridge from the buyer to the seller",
  governance: "A vertical pixel graph branches from one connected device to several listing nodes",
};
const SCENE_VIEW: Record<Scene, { centerX: number; centerY: number; zoomX: number; zoomY: number }> = {
  vault: { centerX: 189, centerY: 95, zoomX: 1.06, zoomY: 1.06 },
  publish: { centerX: 200, centerY: 110, zoomX: 1, zoomY: 1 },
  device: { centerX: 190, centerY: 110, zoomX: 1.08, zoomY: 1.08 },
  payment: { centerX: 190, centerY: 128, zoomX: 1.42, zoomY: 1.42 },
  governance: { centerX: 120, centerY: 105, zoomX: 1.55, zoomY: 1.12 },
};
const BRAND_MARKS = {
  ENS: "https://img.logo.dev/ens.domains?token=pk_BZOhereATUe11DHE7ILvBg&format=webp&retina=true",
  Neon: "https://img.logo.dev/neon.tech?token=pk_BZOhereATUe11DHE7ILvBg&format=webp&retina=true",
  Hedera: "https://img.logo.dev/hedera.com?token=pk_BZOhereATUe11DHE7ILvBg&format=png&retina=true&theme=dark&trimpad=0",
  Blocky402: "https://img.logo.dev/blocky402.com?token=pk_BZOhereATUe11DHE7ILvBg&format=png&retina=true&theme=dark&trimpad=0",
  ParticleCS: "https://img.logo.dev/particlecs.com?token=pk_BZOhereATUe11DHE7ILvBg&format=png&retina=true&theme=dark&trimpad=0",
  Bloxchain: "https://img.logo.dev/bloxchain.app?token=pk_BZOhereATUe11DHE7ILvBg&format=webp&retina=true",
};

export function FeaturePixelScene({ kind }: { kind: Scene }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stop = () => {};
    const sceneWidth = 400;
    const sceneHeight = 220;
    const width = sceneWidth;
    const height = sceneHeight;
    let displayWidth = 0;
    let displayHeight = 0;
    let dpr = 1;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      displayWidth = rect.width;
      displayHeight = rect.height;
      canvas.width = Math.max(1, Math.floor(displayWidth * dpr));
      canvas.height = Math.max(1, Math.floor(displayHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const cell = 11;
    const step = 14;
    const logoSources: Record<string, string> = {
      "Claude Code": "https://cdn.simpleicons.org/claudecode/D97757",
      Codex: "https://appicons.co/assets/ai/ea434b96e758/svg/codex-color.svg",
      Antigravity: "https://developers.google.com/static/focus/images/antigravity-icon_1440.png",
      Neon: "https://img.logo.dev/neon.tech?token=pk_BZOhereATUe11DHE7ILvBg&format=webp&retina=true",
    };
    const logoImages: Record<string, HTMLImageElement> = {};
    for (const [name, src] of Object.entries(logoSources)) {
      const image = new Image();
      image.onload = () => { if (reducedMotion) draw(0); };
      image.src = src;
      logoImages[name] = image;
    }
    const brandImages: Record<string, HTMLImageElement> = {};
    for (const [name, src] of Object.entries(BRAND_MARKS)) {
      const image = new Image();
      image.onload = () => { if (reducedMotion) draw(0); };
      image.src = src;
      brandImages[name] = image;
    }

    const draw = (timeMs: number) => {
      const time = timeMs * 0.001;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, displayWidth, displayHeight);
      const view = SCENE_VIEW[kind];
      const baseScale = Math.min(displayWidth / sceneWidth, displayHeight / sceneHeight);
      const scaleX = baseScale * view.zoomX;
      const scaleY = baseScale * view.zoomY;
      const offsetX = displayWidth / 2 - view.centerX * scaleX;
      const offsetY = displayHeight / 2 - view.centerY * scaleY;
      ctx.setTransform(dpr * scaleX, 0, 0, dpr * scaleY, dpr * offsetX, dpr * offsetY);
      ctx.imageSmoothingEnabled = false;
      const clearDisplay = () => {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, displayWidth, displayHeight);
        ctx.restore();
      };
      const cols = Math.ceil(width / step);
      const rows = Math.ceil(height / step);
      const middle = rows / 2;
      if (kind === "vault") {
        const glyphs: Record<string, string[]> = {
          A:["010","101","111","101","101"],B:["110","101","110","101","110"],C:["011","100","100","100","011"],D:["110","101","101","101","110"],E:["111","100","110","100","111"],F:["111","100","110","100","100"],G:["011","100","101","101","011"],H:["101","101","111","101","101"],I:["111","010","010","010","111"],J:["001","001","001","101","010"],K:["101","101","110","101","101"],L:["100","100","100","100","111"],M:["101","111","111","101","101"],N:["101","111","111","111","101"],O:["010","101","101","101","010"],P:["110","101","110","100","100"],Q:["010","101","101","111","011"],R:["110","101","110","101","101"],S:["011","100","010","001","110"],T:["111","010","010","010","010"],U:["101","101","101","101","111"],V:["101","101","101","101","010"],W:["101","101","111","111","101"],X:["101","101","010","101","101"],Y:["101","101","010","010","010"],Z:["111","001","010","100","111"],"1":["010","110","010","010","111"],"4":["101","101","111","001","001"]," ":["000","000","000","000","000"],"<":["010","100","000","100","010"]
        };
        const drawText = (text: string, x: number, y: number, color: string, size = 2) => {
          ctx.fillStyle = color;
          for (let i = 0; i < text.length; i++) {
            const glyph = glyphs[text[i]] ?? glyphs[" "];
            for (let gy = 0; gy < glyph.length; gy++) for (let gx = 0; gx < glyph[gy].length; gx++) {
              if (glyph[gy][gx] === "1") ctx.fillRect(x + (i * 4 + gx) * size, y + gy * size, size, size);
            }
          }
        };
        const rowsData = [
          { name: "Claude Code", label: "PRICING PAGE", age: "<1M", src: "https://cdn.simpleicons.org/claudecode/D97757" },
          { name: "Codex", label: "OG TAGS", age: "4M", src: "https://appicons.co/assets/ai/ea434b96e758/svg/codex-color.svg" },
          { name: "Antigravity", label: "DOCS NAV", age: "<1M", src: "https://developers.google.com/static/focus/images/antigravity-icon_1440.png" },
        ];
        const images = logoImages;
        const rowX = [8, 43, 14];
        const rowY = [12, 78, 144];
        rowsData.forEach((item, index) => {
          const x0 = rowX[index];
          const y = rowY[index];
          // Session rows are a pixel grid, with no smooth card outlines.
          for (let x = x0; x < x0 + 168; x += 4) for (let py = y; py < y + 34; py += 4) {
            if ((x / 4 + py / 4 + index) % 5 !== 0) {
              ctx.globalAlpha = 0.82;
              ctx.fillStyle = (x + py) % 3 === 0 ? "#10292d" : "#0b2226";
              ctx.fillRect(x, py, 4, 4);
            }
          }
          ctx.globalAlpha = 1;
          const img = images[item.name];
          if (img?.complete && img.naturalWidth) ctx.drawImage(img, x0 + 5, y + 5, 24, 24);
          else {
            ctx.fillStyle = index === 0 ? "#D97757" : index === 1 ? "#7A9DFF" : "#00AFB9";
            ctx.fillRect(x0 + 7, y + 6, 20, 20);
          }
          drawText(item.label, x0 + 36, y + 10, "#FDFCDC", 2.6);
          drawText(item.age, x0 + 132, y + 11, "#909c9e", 2);
          ctx.fillStyle = "#54c99b";
          ctx.fillRect(x0 + 154, y + 13, 7, 7);
        });

        // Each source card fans into two winding pixel branches that enter the same cloud.
        const cloudEntries = [
          [{ x: 322, y: 70 }, { x: 298, y: 88 }],
          [{ x: 330, y: 70 }, { x: 298, y: 97 }],
          [{ x: 306, y: 106 }, { x: 346, y: 106 }],
        ];
        rowY.forEach((y, index) => {
          const center = y + 17;
          const startX = rowX[index] + 168;
          ctx.fillStyle = "#F07167";
          ctx.fillRect(startX + 2, center - 4, 6, 6);
          ctx.fillStyle = "#040d11";
          ctx.fillRect(startX + 3, center - 2, 4, 2);
          cloudEntries[index].forEach((entry, branchIndex) => {
            const { x: endX, y: endY } = entry;
            const startY = center + (branchIndex === 0 ? -9 : 9);
            const color = branchIndex === 0 ? "#00AFB9" : "#FED9B7";
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.94;
            for (let x = startX + 10; x <= endX; x += 9) {
              const t = (x - (startX + 10)) / (endX - (startX + 10));
              const eased = t * t * (3 - 2 * t);
              const branchWave = Math.sin(t * Math.PI * (1.25 + branchIndex * 0.25) + index * 0.8) * 18 * Math.sin(t * Math.PI);
              const branchY = startY + (endY - startY) * eased + branchWave;
              const pixelY = Math.round(branchY / 9) * 9 - 2;
              ctx.fillRect(x, pixelY, 6, 6);
              const pulseX = startX + 10 + ((time * 34 + index * 29 + branchIndex * 13) % (endX - startX - 10));
              if (Math.abs(x - pulseX) < 5) {
                ctx.fillStyle = "#FDFCDC";
                ctx.fillRect(x, pixelY, 6, 6);
                ctx.fillStyle = color;
              }
            }
            const finalY = Math.round(endY / 9) * 9 - 2;
            ctx.fillStyle = color;
            ctx.fillRect(endX, finalY, 6, 6);
          });
        });
        ctx.globalAlpha = 1;

        // A cloud silhouette made of square pixels, with Neon’s mark inside.
        const cloud = ["...###...", ".#######.", "#########", "#########", ".#######."];
        cloud.forEach((line, y) => [...line].forEach((pixel, x) => {
          if (pixel === "#") {
            ctx.fillStyle = (x + y) % 3 === 0 ? "#FDFCDC" : "#00AFB9";
            ctx.fillRect(298 + x * 8, 69 + y * 8, 8, 8);
          }
        }));
        if (images.Neon?.complete && images.Neon.naturalWidth) ctx.drawImage(images.Neon, 318, 81, 24, 24);
        else drawText("N", 324, 89, "#040d11", 3);
        drawText("NEON", 310, 120, "#FDFCDC", 2);
        drawText("CLOUD", 306, 132, "#909c9e", 2);
      } else {
        if (kind === "publish") {
          const cloud = ["...####...", ".########.", "##########", "##########", ".########."];
          cloud.forEach((line, row) => [...line].forEach((pixel, col) => {
            if (pixel === "#") {
              ctx.globalAlpha = 0.52;
              ctx.fillStyle = (row + col) % 4 === 0 ? "#FDFCDC" : "#00AFB9";
              ctx.fillRect(width * 0.5 - 35 + col * 7, height * 0.5 - 18 + row * 7, 6, 6);
            }
          }));
          ctx.globalAlpha = 1;
        }
        for (let strand = 0; strand < 7; strand++) {
          const offset = (strand - 3) / 3;
          for (let col = 0; col < cols; col++) {
            const x = col / Math.max(1, cols - 1);
            const wave = Math.sin(x * Math.PI * 2.1 + strand * 0.72 + time * (kind === "device" ? 0.55 : 0.8));
            let y = middle + offset * rows * 0.34 + wave * 0.65;
            let alpha = 0.88;
            let color = COLORS[strand];

            if (kind === "publish") {
              y = middle + offset * rows * (1 - Math.min(1, x * 1.9)) + wave * 0.22;
              if (x < 0.16 && strand % 2 === 0) continue;
              if (x > 0.82) color = "#FED9B7";
            } else if (kind === "device") {
              const converge = Math.max(0, 1 - Math.abs(x - 0.5) * 3.2);
              y = middle + offset * rows * (1 - converge * 0.92) + wave * 0.28;
              if (x > 0.43 && x < 0.57 && strand !== 3) continue;
              if (Math.abs(x - 0.5) < 0.09) color = "#FED9B7";
            } else if (kind === "payment") {
              const spread = x < 0.52 ? 0.16 : 0.16 + ((x - 0.52) / 0.48) * 0.68;
              const branch = x < 0.52 ? 0 : strand < 3 ? -1 : strand > 3 ? 1 : 0;
              y = middle + offset * rows * spread + branch * Math.max(0, x - 0.52) * rows * 0.6 + wave * 0.2;
              if (x > 0.64 && strand === 3) continue;
              if (x > 0.52 && strand < 3) color = "#00AFB9";
              if (x > 0.52 && strand > 3) color = "#FED9B7";
            } else if (kind === "governance") {
              if (x < 0.5) y = middle + offset * rows * 0.72 + wave * 0.18;
              else {
                const branch = strand < 3 ? -1 : 1;
                y = middle + branch * (0.12 + (x - 0.5) * 0.82) * rows + offset * rows * 0.13 + wave * 0.14;
                if (strand === 3) continue;
                color = strand < 3 ? "#00AFB9" : "#F07167";
                if (strand > 3 && x > 0.76) alpha = 0.2;
              }
            }

            const row = Math.round(y);
            if (row < 0 || row >= rows) continue;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = color;
            ctx.fillRect(col * step, row * step, cell, cell);
            if ((col - Math.floor(time * 10) + strand * 2 + 40) % 7 === 0) {
              ctx.fillStyle = "#040d11";
              ctx.font = "700 " + Math.floor(cell * 0.72) + "px ui-monospace, SFMono-Regular, Consolas, monospace";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(">", col * step + cell / 2, row * step + cell / 2 + 0.5);
            }
          }
        }

        const drawBrandNode = (name: keyof typeof BRAND_MARKS, x: number, y: number, label = name.toUpperCase(), labelSide: "left" | "right" = "right") => {
          const image = brandImages[name];
          const iconSize = name === "ENS" ? 38 : 30;
          const left = Math.max(2, Math.min(width - iconSize - 2, x - iconSize / 2));
          const top = Math.max(2, Math.min(height - iconSize - 2, y - iconSize / 2));
          ctx.globalAlpha = 1;
          if (image?.complete && image.naturalWidth) ctx.drawImage(image, left, top, iconSize, iconSize);
          else {
            ctx.fillStyle = name === "Hedera" ? "#8259ef" : name === "ENS" ? "#5298ff" : "#00AFB9";
            ctx.fillRect(left + 5, top + 5, iconSize - 10, iconSize - 10);
          }
          ctx.fillStyle = "#FDFCDC";
          ctx.font = "700 10px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.textAlign = labelSide;
          ctx.textBaseline = "middle";
          ctx.fillText(label, labelSide === "right" ? left + iconSize + 5 : left - 5, top + iconSize / 2);
        };
        const midY = height / 2;
        if (kind === "publish") {
          const drawSourceNote = (label: string, x: number, y: number) => {
            ctx.globalAlpha = 1;
            const noteShape = [".####.", "######", "######", "######", "#####."];
            const drawNote = (left: number, top: number, color: string) => {
              noteShape.forEach((line, row) => [...line].forEach((pixel, col) => {
                if (pixel === "#") {
                  ctx.fillStyle = color;
                  ctx.fillRect(left + col * 4, top + row * 4, 3, 3);
                }
              }));
            };
            drawNote(x + 9, y, "#00AFB9");
            drawNote(x + 15, y + 8, "#F07167");
            drawNote(x, y + 5, "#FDFCDC");
            ctx.fillStyle = "#0081A7";
            ctx.fillRect(x + 4, y + 12, 12, 2);
            ctx.fillRect(x + 4, y + 18, 8, 2);
            ctx.fillStyle = "#FDFCDC";
            ctx.font = "700 8px ui-monospace, SFMono-Regular, Consolas, monospace";
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(label, x + 42, y + 15);
          };
          drawSourceNote("DECISION SOURCE", 0, 4);
          drawSourceNote("QUOTE SOURCE", 0, 184);
          const ensImage = brandImages.ENS;
          const ensSize = 64;
          const ensX = width - ensSize - 4;
          const ensY = midY - ensSize / 2;
          if (ensImage?.complete && ensImage.naturalWidth) ctx.drawImage(ensImage, ensX, ensY, ensSize, ensSize);
          else {
            ctx.fillStyle = "#5298ff";
            ctx.fillRect(ensX + 8, ensY + 8, ensSize - 16, ensSize - 16);
          }
        } else if (kind === "device") {
          clearDisplay();
          const drawPersonBranch = (fromX: number, fromY: number, toX: number, toY: number, color: string, seed: number) => {
            const count = Math.ceil(Math.abs(toX - fromX) / 7);
            const pulseIndex = (Math.floor(time * 3) + seed) % (count + 1);
            for (let i = 0; i <= count; i++) {
              const t = i / count;
              const x = fromX + (toX - fromX) * t;
              const y = fromY + (toY - fromY) * t;
              const pixelY = Math.round(y / 8) * 8 - 3;
              ctx.fillStyle = i === pulseIndex ? "#FDFCDC" : color;
              ctx.fillRect(x, pixelY, 6, 6);
            }
          };
          [80, 111, 142].forEach((targetY, index) => {
            drawPersonBranch(30, 30, 132, targetY, index === 1 ? "#00AFB9" : "#0081A7", index + 1);
            drawPersonBranch(352, 178, 252, targetY, index === 1 ? "#FED9B7" : "#F07167", index + 4);
          });

          const ensImage = brandImages.ENS;
          if (ensImage?.complete && ensImage.naturalWidth) {
            ctx.drawImage(ensImage, 8, 12, 36, 36);
            ctx.drawImage(ensImage, 336, 162, 36, 36);
          } else {
            ctx.fillStyle = "#5298ff";
            ctx.fillRect(14, 18, 24, 24);
            ctx.fillRect(342, 168, 24, 24);
          }
          ctx.fillStyle = "#FDFCDC";
          ctx.font = "700 11px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText("KUNAL.ETH", 52, 28);
          ctx.textAlign = "right";
          ctx.fillText("TYRA.ETH", 330, 207);

          // Shared project folder, built from pixels, with Claude Code in its center.
          const tileX = 132;
          const tileY = 71;
          const tile = [
            "...#####.......",
            "..########.....",
            ".#############.",
            "###############",
            "###############",
            "###############",
            "###############",
            "###############",
            ".#############.",
            "..###########..",
          ];
          tile.forEach((line, row) => [...line].forEach((pixel, col) => {
            if (pixel === "#") {
              const isFolderEdge = row < 3 || col === 0 || col === line.length - 1 || row === tile.length - 1;
              ctx.fillStyle = isFolderEdge ? ((row + col) % 3 === 0 ? "#FDFCDC" : "#00AFB9") : "#0b2226";
              ctx.fillRect(tileX + col * 8, tileY + row * 8, 7, 7);
            }
          }));
          const claudeImage = logoImages["Claude Code"];
          if (claudeImage?.complete && claudeImage.naturalWidth) ctx.drawImage(claudeImage, 176, 94, 32, 32);
          else {
            ctx.fillStyle = "#D97757";
            ctx.fillRect(184, 102, 16, 16);
          }
          ctx.fillStyle = "#FDFCDC";
          ctx.font = "700 8px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.textAlign = "center";
          ctx.fillText("SHARED PROJECT", 192, 166);
        } else if (kind === "payment") {
          clearDisplay();
          ctx.save();
          ctx.translate(width / 2, height / 2);
          ctx.scale(1.16, 1.16);
          ctx.translate(-width / 2, -height / 2);
          // Suspension bridge carries payment pixels across the gap.
          for (let x = 76; x <= 304; x += 8) {
            const t = (x - 76) / (304 - 76);
            const archY = 97 - Math.sin(t * Math.PI) * 28;
            ctx.fillStyle = (x / 8) % 3 === 0 ? "#FDFCDC" : "#00AFB9";
            ctx.fillRect(x, Math.round(archY / 8) * 8, 6, 6);
            if (x % 24 === 4) {
              ctx.fillStyle = "#FED9B7";
              for (let y = Math.round(archY / 8) * 8 + 8; y < 105; y += 8) ctx.fillRect(x, y, 5, 5);
            }
          }
          for (let x = 68; x <= 308; x += 10) {
            ctx.fillStyle = (x / 10) % 2 === 0 ? "#00AFB9" : "#FED9B7";
            ctx.fillRect(x, 104, 8, 8);
          }
          for (const pierX of [126, 246]) {
            for (let y = 114; y <= 158; y += 10) {
              ctx.fillStyle = y % 20 === 14 ? "#FED9B7" : "#0081A7";
              ctx.fillRect(pierX, y, 10, 8);
              ctx.fillRect(pierX + 12, y, 10, 8);
            }
          }
          const packetX = 78 + ((time * 46) % 208);
          ctx.fillStyle = "#FDFCDC";
          ctx.fillRect(packetX, 96, 7, 7);
          ctx.fillStyle = "#F07167";
          for (let y = 114; y <= 160; y += 8) ctx.fillRect(186, y, 6, 6);
          for (let x = 154; x <= 218; x += 8) ctx.fillRect(x, 162, 6, 6);
          ctx.fillStyle = "#00AFB9";
          ctx.fillRect(150, 154, 6, 6);
          ctx.fillRect(218, 154, 6, 6);
          ctx.restore();
          ctx.fillStyle = "#FDFCDC";
          ctx.font = "700 8px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("PAID TO THE SELLER", width / 2, 188);
        } else if (kind === "governance") {
          clearDisplay();
          const drawPixelPath = (points: Array<[number, number]>, color: string, seed: number) => {
            const totalCount = points.slice(0, -1).reduce((sum, [x1, y1], point) => {
              const [x2, y2] = points[point + 1];
              return sum + Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 8) + 1;
            }, 0);
            const pulseIndex = (Math.floor(time * 3) + seed) % Math.max(1, totalCount);
            let index = 0;
            for (let point = 0; point < points.length - 1; point++) {
              const [x1, y1] = points[point];
              const [x2, y2] = points[point + 1];
              const length = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
              const count = Math.ceil(length / 8);
              for (let i = 0; i <= count; i++, index++) {
                const t = i / count;
                const x = Math.round((x1 + (x2 - x1) * t) / 8) * 8;
                const y = Math.round((y1 + (y2 - y1) * t) / 8) * 8;
                ctx.fillStyle = index === pulseIndex ? "#FDFCDC" : color;
                ctx.fillRect(x - 3, y - 3, 6, 6);
              }
            }
          };
          // Changelog-style vertical rails branch from one connected-device root.
          drawPixelPath([[64, 48], [64, 188]], "#00AFB9", 1);
          drawPixelPath([[64, 72], [96, 72], [96, 112]], "#FED9B7", 2);
          drawPixelPath([[96, 112], [128, 112], [128, 164]], "#F07167", 3);
          drawPixelPath([[64, 64], [176, 64]], "#00AFB9", 4);
          drawPixelPath([[96, 112], [176, 112]], "#FED9B7", 5);
          drawPixelPath([[128, 164], [176, 164]], "#F07167", 6);

          const drawListingBlob = (cx: number, cy: number, tint: string) => {
            const shape = [".####.", "######", "######", "######", "#####."];
            const drawNote = (x: number, y: number, color: string) => shape.forEach((line, row) => [...line].forEach((pixel, col) => {
              if (pixel === "#") {
                ctx.fillStyle = color;
                ctx.fillRect(x + col * 4, y + row * 4, 3, 3);
              }
            }));
            drawNote(cx - 4, cy - 21, "#0081A7");
            drawNote(cx + 3, cy - 13, tint);
            drawNote(cx - 11, cy - 8, "#FDFCDC");
            ctx.fillStyle = "#00AFB9";
            ctx.fillRect(cx - 7, cy - 1, 12, 2);
            ctx.fillRect(cx - 7, cy + 5, 8, 2);
          };
          drawListingBlob(190, 64, "#00AFB9");
          drawListingBlob(190, 112, "#FED9B7");
          drawListingBlob(190, 164, "#F07167");

          // Pixel device is the single root at the top of the vertical graph.
          ctx.fillStyle = "#0081A7";
          ctx.fillRect(44, 18, 40, 28);
          ctx.fillStyle = "#0b2226";
          ctx.fillRect(50, 24, 28, 16);
          ctx.fillStyle = "#00AFB9";
          // Terminal prompt makes the connected device read as a CLI client.
          ctx.fillRect(55, 27, 4, 4);
          ctx.fillRect(59, 31, 4, 4);
          ctx.fillRect(55, 35, 4, 4);
          ctx.fillRect(67, 35, 6, 3);
          ctx.fillRect(60, 46, 8, 5);
          ctx.fillRect(54, 51, 20, 4);
        }
      }
      ctx.globalAlpha = 1;
    };

    if (reducedMotion) draw(0);
    else stop = animateWhenVisible(canvas, draw);
    return () => {
      stop();
      observer.disconnect();
    };
  }, [kind]);

  return <canvas ref={canvasRef} className={"feature-hero-pixels feature-hero-pixels-" + kind} role="img" aria-label={LABELS[kind]} />;
}
