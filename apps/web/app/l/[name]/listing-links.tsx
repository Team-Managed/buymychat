import { PartnerLogo } from "@/components/PartnerLogo";
import type { LinkCard } from "./links";
import type { RepoCard } from "./listing-data";
import styles from "./listing-purchase.module.css";

// The listing's and its project's GitHub repo and links as rich cards (Agent context 7.12, "Rich links and logos").
// Favicons load straight from DuckDuckGo in the browser, never through our server.

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;
const stars = new Intl.NumberFormat("en-US", { notation: "compact" });

export default function ListingLinks({ repos, links }: { repos: RepoCard[]; links: LinkCard[] }) {
  if (!repos.length && !links.length) return null;
  return (
    <div className={styles.links}>
      {repos.map((repo) => (
        <a key={repo.url} className={styles.repoCard} href={repo.url} {...EXTERNAL}>
          <span className={styles.linkHead}>
            <PartnerLogo name="github" decorative />
            <b>{repo.owner}/{repo.repo}</b>
            <small>{repo.scope} repo on GitHub</small>
          </span>
          {repo.details?.description ? <span className={styles.repoDescription}>{repo.details.description}</span> : null}
          {repo.details ? (
            <span className={styles.repoMeta}>
              <span>★ {stars.format(repo.details.stars)}</span>
              {repo.details.language ? <span>{repo.details.language}</span> : null}
              {repo.details.pushedAt ? <span>Pushed {new Date(repo.details.pushedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span> : null}
            </span>
          ) : null}
        </a>
      ))}
      {links.map((link) => (
        <a key={link.url} className={styles.linkCard} href={link.url} {...EXTERNAL}>
          <img src={`https://icons.duckduckgo.com/ip3/${link.host}.ico`} referrerPolicy="no-referrer" alt="" width={16} height={16} loading="lazy" />
          <b>{link.label}</b>
          <small>{link.host}</small>
        </a>
      ))}
    </div>
  );
}
