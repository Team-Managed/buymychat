"use client";

import { useEffect, useState } from "react";
import { PartnerLogo } from "@/components/PartnerLogo";
import type { RepoCard as RepoCardData } from "@/lib/github";
import styles from "./sell.module.css";

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;

function host(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}

/** A link card with the site's favicon, loaded by the browser from DuckDuckGo (never fetched by our server). */
export function LinkCard({ label, url }: { label: string; url: string }) {
  const site = host(url);
  return (
    <a className={styles.linkCard} href={url} {...EXTERNAL}>
      <img src={`https://icons.duckduckgo.com/ip3/${site}.ico`} alt="" width={18} height={18} referrerPolicy="no-referrer" loading="lazy" />
      <span><b>{label}</b><small>{site}</small></span>
      <span aria-hidden="true">↗</span>
    </a>
  );
}

/** A GitHub repo card from GET /api/github; falls back to a plain link when GitHub can't be read. */
export function RepoCard({ repo }: { repo: string }) {
  const [card, setCard] = useState<RepoCardData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setCard(null);
    setFailed(false);
    const timer = setTimeout(() => {
      fetch(`/api/github?repo=${encodeURIComponent(repo)}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() as Promise<RepoCardData> : Promise.reject(new Error("unavailable")))
        .then(setCard)
        .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [repo]);

  const url = `https://github.com/${repo}`;
  return (
    <a className={styles.repoCard} href={url} {...EXTERNAL}>
      <PartnerLogo name="github" size={22} decorative />
      <span>
        <b>{card ? `${card.owner}/${card.repo}` : repo}</b>
        <small>{card?.description ?? (failed ? "github.com" : "Reading GitHub…")}</small>
        {card ? (
          <small className={styles.repoMeta}>
            ★ {card.stars}{card.language ? ` · ${card.language}` : ""}{card.pushedAt ? ` · pushed ${new Date(card.pushedAt).toLocaleDateString()}` : ""}
          </small>
        ) : null}
      </span>
      <span aria-hidden="true">↗</span>
    </a>
  );
}
