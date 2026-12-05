import { notFound } from "next/navigation";
import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { Price, SyntheticBadge } from "@/components/ui/domain";
import { EnsName } from "@/components/ui/ens-name";
import { shortenAddress } from "@/lib/format-address";
import RecentListingSales from "./recent-sales";
import styles from "./listing-purchase.module.css";
import { loadListing } from "./listing-data";

// A newly published listing shows up within 30 seconds (Agent context 7.4).
export const revalidate = 30;

function maxSpendUsdFromEnvironment() {
  const value = Number(process.env.BUYMYCHAT_MAX_SPEND ?? "0.50");
  return Number.isFinite(value) && value >= 0 ? value : 0.5;
}

export default async function ListingPurchasePage({ params }: { params: Promise<{ name: string }> }) {
  const listing = await loadListing((await params).name);
  if (listing.state !== "published") notFound();
  const preview = { feature: { listing: listing.name }, ...listing.graph };
  const { title, seller, sellerAddress, project, synthetic, prices } = listing;
  const sampleNodes = preview.nodes.slice(0, 5);
  const sampleRelations = preview.edges.slice(0, 5);
  const nodeTitles = new Map(preview.nodes.map((node) => [node.id, node.title]));
  const titleForNode = (id: string) => nodeTitles.get(id)
    ?? preview.nodes.find((node) => node.id.startsWith(id) || id.startsWith(node.id))?.title
    ?? "Related node";
  return (
    <main className={styles.page}>
      <div className={styles.layout}>
        <section className={styles.listing}>
          <p className={styles.eyebrow}><a href="/listings">Listings</a><span aria-hidden="true">/</span> Listing</p>
          <div className={styles.titleRow}>
            <h1>{title}</h1>
            {synthetic ? <SyntheticBadge /> : null}
          </div>
          <p className={styles.name}><EnsName name={listing.name} /></p>
          <p className={styles.summary}>{listing.description || `${listing.nodeCount} approved nodes. The preview below shows titles and links only; Ask, Pack and Chats are paid over x402.`}</p>
          <div className={styles.recordSummary}>
            <span><small>Seller</small><b><a href={`/listings?seller=${encodeURIComponent(seller)}`}>{seller}</a></b></span>
            <span>
              <small>Paid to</small>
              <b>{seller}</b>
              {sellerAddress ? <a className="ui-mono-link" href={`https://sepolia.etherscan.io/address/${sellerAddress}`} target="_blank" rel="noreferrer">{shortenAddress(sellerAddress)}<span className="sr-only"> on Sepolia Etherscan</span></a> : null}
            </span>
            {project ? <span><small>Project</small><b><a href={`/listings?project=${encodeURIComponent(project)}`}>{project}</a></b></span> : null}
            {prices.ask ? <span><small>Ask</small><b><Price usd={prices.ask} /></b></span> : null}
            {prices.pack ? <span><small>Pack</small><b><Price usd={prices.pack} /></b></span> : null}
            {prices.chats ? <span><small>Chats</small><b><Price usd={prices.chats} /></b></span> : null}
          </div>
          {listing.ens ? null : <p className={styles.empty} role="status">The ENS records couldn&apos;t be read just now, so prices are hidden and nothing is for sale. Reload in a moment.</p>}
          {listing.tags.length ? <div className={styles.tags}>{listing.tags.map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
          <section className={styles.preview} aria-label="Small public listing preview">
            <div className={styles.previewColumns}>
              <section className={styles.previewColumn} aria-labelledby="free-preview-title">
                <div className={styles.previewColumnHead}>
                  <div><p className={styles.sectionKicker}>Free preview</p><h2 id="free-preview-title">A few node titles</h2></div>
                  <span className={styles.previewCount}>{sampleNodes.length} samples</span>
                </div>
                <p className={styles.previewNote}>A graph node is one useful piece from a build chat, such as a decision, a fix, or a dead end.</p>
                {sampleNodes.length ? (
                  <ul className={styles.previewList}>{sampleNodes.map((node) => (
                    <li key={node.id}><span>{node.type.replaceAll("_", " ")}</span><strong>{node.title}</strong></li>
                  ))}</ul>
                ) : <p className={styles.previewNote}>No public preview titles are available.</p>}
              </section>
              <section className={styles.previewColumn} aria-labelledby="graph-relations-title">
                <div className={styles.previewColumnHead}>
                  <div><p className={styles.sectionKicker}>Graph relation</p><h2 id="graph-relations-title">A few connections</h2></div>
                  <span className={styles.previewCount}>{sampleRelations.length} samples</span>
                </div>
                <p className={styles.previewNote}>A relation shows how two pieces of build knowledge connect.</p>
                {sampleRelations.length ? (
                  <ul className={styles.relationList}>{sampleRelations.map((relation, index) => (
                    <li key={`${relation.src}-${relation.dst}-${relation.type}-${index}`}>
                      <strong>{titleForNode(relation.src)}</strong>
                      <span>{relation.type.replaceAll("_", " ")}</span>
                      <strong>{titleForNode(relation.dst)}</strong>
                    </li>
                  ))}</ul>
                ) : <p className={styles.previewNote}>No public graph connections are available.</p>}
              </section>
            </div>
          </section>
          <RecentListingSales listing={listing.name} />
        </section>
        <BrowserPurchaseActions listing={listing.name} synthetic={synthetic} maxSpendUsd={maxSpendUsdFromEnvironment()} />
      </div>
    </main>
  );
}
