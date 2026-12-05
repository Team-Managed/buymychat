"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";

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
      gsap.to(element, {
        y: -8,
        opacity: 0,
        duration: 0.24,
        ease: "power2.in",
        onComplete: () => {
          setIndex((current) => (current + 1) % AGENTS.length);
          const next = pillRef.current;
          if (!next) return;
          gsap.fromTo(next, { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, ease: "power2.out" });
        },
      });
    }, 2400);
    return () => window.clearInterval(interval);
  }, []);

  const agent = AGENTS[index];
  return <span className="hero-agent-inline" ref={pillRef} aria-label={agent.name}>
    <img src={agent.src} alt="" aria-hidden="true" />
    <span>{agent.name}</span>
  </span>;
}
