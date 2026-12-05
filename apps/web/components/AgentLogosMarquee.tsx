"use client";

import { useEffect, useRef, useState } from "react";

const AGENTS = [
  { name: "Claude Code", src: "https://cdn.simpleicons.org/claudecode/D97757" },
  { name: "Codex", src: "https://appicons.co/assets/ai/ea434b96e758/svg/codex-color.svg" },
  { name: "Antigravity", src: "https://developers.google.com/static/focus/images/antigravity-icon_1440.png" },
];

export function AgentLogosMarquee() {
  const [index, setIndex] = useState(0);
  const pillRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const interval = window.setInterval(() => {
      const element = pillRef.current;
      if (!element) return;
      const out = element.animate(
        [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-8px)" }],
        { duration: 240, easing: "ease-in", fill: "forwards" },
      );
      out.onfinish = () => {
        setIndex((current) => (current + 1) % AGENTS.length);
        element.animate(
          [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }],
          { duration: 300, easing: "ease-out" },
        );
        out.cancel(); // the fade-in now covers the pill, so drop the held fade-out
      };
    }, 2400);
    return () => window.clearInterval(interval);
  }, []);

  const agent = AGENTS[index];
  return <span className="hero-agent-inline" ref={pillRef} aria-label={agent.name}>
    <img src={agent.src} alt="" aria-hidden="true" />
    <span>{agent.name}</span>
  </span>;
}
