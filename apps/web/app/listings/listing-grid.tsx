import Link from "next/link";
import { EnsName } from "@/components/ui/ens-name";
import { Price, SyntheticBadge } from "@/components/ui/domain";
import { EmptyState } from "@/components/ui/utility";
import { PartnerLogo } from "@/components/PartnerLogo";
import { AgentAvatars } from "@/components/AgentAvatars";
import { MAX_CARDS, type ListingsPage } from "./listings-data";
import styles from "./listing.module.css";

// The listing cards, rendered on the server with their live ENS records (BMC-22), so nothing waits on the browser.

type Filters = { q?: string; seller?: string; project?: string };

/** /listings with these filters; undefined values drop out. */
function href(filters: Filters): string {
  const params = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return params.size ? `/listings?${params}` : "/listings";
}

export default function ListingGrid({ page, filters }: { page: ListingsPage; filters: Filters }) {
  const { cards, total, error, members } = page;
  const filtered = Boolean(filters.q || filters.seller || filters.project);
  return (
    <section className={styles.listingSection}>
      <form className={styles.searchForm} action="/listings" role="search">
        <label htmlFor="listing-search">Search listing titles</label>
        <div className={styles.searchRow}>
          <input id="listing-search" name="q" defaultValue={filters.q ?? ""} maxLength={200} placeholder="Try a tool, fix, or decision" />
          {filters.seller ? <input type="hidden" name="seller" value={filters.seller} /> : null}
          {filters.project ? <input type="hidden" name="project" value={filters.project} /> : null}
          <button type="submit">Search</button>
          {filters.q ? <Link className={styles.clearButton} href={href({ ...filters, q: undefined })}>Clear</Link> : null}
        </div>
        <p>Search matches published node titles only. Prices and labels are read live from ENS.</p>
      </form>

      {filters.project ? (
        <div className={styles.filterHead}>
          <p><span className={styles.filterLabel}>Project</span> <EnsName name={filters.project} /></p>
          {members === null ? <p>Its members couldn&apos;t be read from ENS just now.</p>
            : members.length ? <p><span className={styles.filterLabel}>Members</span> {members.map((member) => <EnsName key={member} name={member} href={href({ seller: member })} />)}</p>
            : <p>No members are listed in its <code>eth.buymychat.members</code> record yet, so no listing shows here.</p>}
          <Link href={href({ ...filters, project: undefined })}>Show every project</Link>
        </div>
      ) : null}
      {filters.seller ? (
        <div className={styles.filterHead}>
          <p><span className={styles.filterLabel}>Seller</span> <EnsName name={filters.seller} /></p>
          <Link href={href({ ...filters, seller: undefined })}>Show every seller</Link>
        </div>
      ) : null}

      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {cards.length ? (
        <>
          <div className={styles.grid}>
            {cards.map((card) => (
              <article className={styles.card} key={card.listing}>
                <div className={styles.cardTop}>
                  <span className={styles.nodeCount}>{card.nodeCount} nodes</span>
                  <span className={styles.cardBadges}>
                    <AgentAvatars agents={card.agents} size={24} />
                    {card.synthetic ? <SyntheticBadge /> : null}
                  </span>
                </div>
                <h2><Link href={`/l/${encodeURIComponent(card.listing)}`}>{card.title}</Link></h2>
                <span className={styles.withLogo}><PartnerLogo name="ens" decorative /><EnsName name={card.listing} /></span>
                <div className={styles.cardMeta}>
                  <span>Seller <EnsName name={card.seller} href={href({ seller: card.seller })} /></span>
                  {card.project ? <span>Project <EnsName name={card.project} href={href({ project: card.project })} /></span> : null}
                </div>
                {card.github ? (
                  <a className={styles.github} href={card.github.url} target="_blank" rel="noopener noreferrer nofollow">
                    <PartnerLogo name="github" decorative />{card.github.owner}/{card.github.repo}
                  </a>
                ) : null}
                <div className={styles.prices}>
                  {card.prices.ask ? <span>Ask <Price usd={card.prices.ask} /></span> : null}
                  {card.prices.pack ? <span>Pack <Price usd={card.prices.pack} /></span> : null}
                  {!card.ensRead ? <small>Prices couldn&apos;t be read from ENS just now.</small> : !card.prices.ask && !card.prices.pack ? <small>Not for sale right now.</small> : null}
                </div>
                <Link className={styles.viewLink} href={`/l/${encodeURIComponent(card.listing)}`}>Preview and buy <span aria-hidden="true">→</span></Link>
              </article>
            ))}
          </div>
          {total > MAX_CARDS ? <p className={styles.more}>Showing {MAX_CARDS} of {total} listings. Search or filter to narrow them down.</p> : null}
        </>
      ) : error ? null : (
        <EmptyState
          title={filtered ? "No matching listings" : "No published listings yet"}
          description={filtered ? "Nothing here matches. Try other words, or clear the search and filters." : "Listings appear here after a seller publishes them. No sample listings are shown."}
          action={filtered ? <Link className={styles.clearButton} href="/listings">Clear search and filters</Link> : <Link className={styles.viewLink} href="/sell">Start selling <span aria-hidden="true">↗</span></Link>}
        />
      )}
    </section>
  );
}
