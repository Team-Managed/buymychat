import { notFound } from "next/navigation";
import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { SyntheticBadge } from "@/components/ui/domain";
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
  const preview = { feature: { listing: listing.name, owner: listing.seller, nodeCount: listing.nodeCount }, ...listing.graph };
  const records = { description: listing.description, askPrice: listing.prices.ask, packPrice: listing.prices.pack, tags: listing.tags };
  const { title, project, synthetic } = listing;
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
          <p className={styles.eyebrow}><a href="/listings">Listings</a><span aria-hidden="true">/</span> Details</p>
          <div className={styles.titleRow}>
            <h1>{title}</h1>
            {synthetic ? <SyntheticBadge /> : null}
          </div>
          <p className={styles.name}>{preview.feature.listing}</p>
          <p className={styles.summary}>{records.description || `${preview.feature.nodeCount} approved graph nodes. Preview shows titles and relationships only; paid content is delivered after x402 settlement.`}</p>
          <div className={styles.recordSummary}>
            <span><small>Seller</small><b>{preview.feature.owner}</b></span>
            <span><small>Project</small><b>{project || "—"}</b></span>
            {records.askPrice ? <span><small>Ask price</small><b>${records.askPrice} USD</b></span> : null}
            {records.packPrice ? <span><small>Pack price</small><b>${records.packPrice} USD</b></span> : null}
          </div>
          {records.tags.length ? <div className={styles.tags}>{records.tags.map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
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
          <RecentListingSales listing={preview.feature.listing} />
        </section>
        <BrowserPurchaseActions listing={preview.feature.listing} synthetic={synthetic} maxSpendUsd={maxSpendUsdFromEnvironment()} />
      </div>
    </main>
  );
}
