import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NodeTypeChip, Price, SyntheticBadge } from "@/components/ui/domain";
import { EnsName } from "@/components/ui/ens-name";
import { PartnerLogo, type PartnerName } from "@/components/PartnerLogo";
import { Table } from "@/components/ui/components";
import { shortenAddress } from "@/lib/format-address";
import { maxSpendUsd } from "@/lib/api";
import { usdLabel } from "@/lib/listing-ens";
import RecentListingSales from "./recent-sales";
import styles from "./listing-purchase.module.css";
import "../../home-palette.css";
import { loadListing, RECORD_KEYS } from "./listing-data";
import ListingGraph from "./listing-graph";
import ListingBuy from "./listing-buy";
import ListingSnippets from "./listing-snippets";
import ListingState from "./listing-state";
import ListingLinks from "./listing-links";
import { groupByType } from "./graph-data";

// A newly published listing shows up within 30 seconds (Agent context 7.4).
export const revalidate = 30;

// The coding agent each chat came from (the datasheet's sources, Agent context 7.14), named and with its logo.
const SOURCES: Record<string, [string, PartnerName]> = {
  "claude-code": ["Claude Code", "claude"],
  codex: ["Codex", "codex"],
  antigravity: ["Antigravity", "antigravity"],
  "local-agent": ["Antigravity", "antigravity"],
};

/** A title and description from the listing itself (BMC-42), with the prices of the products on sale. */
export async function generateMetadata({ params }: { params: Promise<{ name: string }> }): Promise<Metadata> {
  const listing = await loadListing((await params).name);
  if (listing.state !== "published") return { title: "Listing · BuyMyChat" };
  const prices = [["Ask", listing.prices.ask], ["Pack", listing.prices.pack], ["Chats", listing.prices.chats]]
    .flatMap(([label, usd]) => (usd ? [`${label} $${usdLabel(usd as number)}`] : []));
  const title = `${listing.title} · BuyMyChat`;
  const description = [`${listing.name}, sold by ${listing.seller}.`, `${listing.nodeCount} nodes from build chats.`, prices.length ? `${prices.join(", ")}.` : ""].join(" ").trim();
  // Link previews read og:title and og:description, which Next.js doesn't copy from the page's own title.
  return { title, description, openGraph: { title, description }, twitter: { card: "summary_large_image", title, description } };
}

export default async function ListingPurchasePage({ params }: { params: Promise<{ name: string }> }) {
  const listing = await loadListing((await params).name);
  if (listing.state === "missing") notFound();
  if (listing.state === "unpublished") {
    return <ListingState name={listing.name} title="Not published yet" description="This name is on ENS, but its seller hasn't published the listing yet, so there's nothing to see or buy. Check back soon." />;
  }
  if (listing.state === "withdrawn") {
    return <ListingState name={listing.name} title="Withdrawn" description="The seller withdrew this listing. It can't be bought or downloaded any more. Its past sales stay on HashScan." />;
  }
  const { title, seller, sellerAddress, project, synthetic, prices, graph } = listing;
  return (
    <main className={`home-page ${styles.page}`}>
      <div className={styles.layout}>
        <section className={styles.listing}>
          <p className={styles.eyebrow}><a href="/listings">Listings</a><span aria-hidden="true">/</span> Listing</p>
          <div className={styles.titleRow}>
            <h1>{title}</h1>
            {synthetic ? <SyntheticBadge /> : null}
          </div>
          <p className={`${styles.name} ${styles.withLogo}`}><PartnerLogo name="ens" /><EnsName name={listing.name} /></p>
          <p className={styles.summary}>{listing.description && listing.description !== title ? listing.description : `${listing.nodeCount} approved nodes. The graph below shows their titles and links for free; Ask, Pack and Chats are paid over x402.`}</p>
          <div className={styles.recordSummary}>
            <span className={styles.nameTile}><small>Seller</small><b><EnsName name={seller} href={`/listings?seller=${encodeURIComponent(seller)}`} /></b></span>
            <span className={styles.nameTile}>
              <small>Paid to</small>
              <b><EnsName name={seller} /></b>
              {sellerAddress ? <a className="ui-mono-link" href={`https://sepolia.etherscan.io/address/${sellerAddress}`} target="_blank" rel="noreferrer">{shortenAddress(sellerAddress)}<span className="sr-only"> on Sepolia Etherscan</span></a> : null}
            </span>
            {project ? <span className={styles.nameTile}><small>Project</small><b><EnsName name={project} href={`/listings?project=${encodeURIComponent(project)}`} /></b></span> : null}
            {prices.ask ? <span><small>Broker pays</small><b><Price usd={prices.ask} /></b></span> : null}
            {prices.pack ? <span><small>Pack</small><b><Price usd={prices.pack} /></b></span> : null}
            {prices.chats ? <span><small>Chats</small><b><Price usd={prices.chats} /></b></span> : null}
          </div>
          {listing.ens ? null : <p className={styles.empty} role="status">The ENS records couldn&apos;t be read just now, so prices are hidden and nothing is for sale. Reload in a moment.</p>}
          {listing.tags.length ? <div className={styles.tags}>{listing.tags.map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
          <ListingLinks repos={listing.repos} links={listing.links} />
        </section>
        <ListingBuy listing={listing.name} synthetic={synthetic} prices={prices} maxSpendUsd={maxSpendUsd()} />
      </div>
      <div className={styles.wide}>
        <section className={styles.preview} aria-labelledby="graph-title">
          <div className={styles.previewColumnHead}>
            <div><p className={styles.sectionKicker}>Free preview</p><h2 id="graph-title">The graph</h2></div>
            <span className={styles.previewCount}>{graph.nodes.length} nodes · {graph.edges.length} links</span>
          </div>
          <p className={styles.previewNote}>Each node is one thing taken from the seller&apos;s chats: a decision, a dead end, a fix, a library or a file. You see titles and links only. Hover a node to light up its links, drag to move around, and use ⛶ to see the whole graph.</p>
          <ListingGraph graph={graph} />
          <div className={styles.graphList}>
            {groupByType(graph.nodes).map(([type, nodes]) => (
              <details key={type}>
                <summary><NodeTypeChip type={type} /><span className={styles.previewCount}>{nodes.length}</span></summary>
                <ul className={styles.previewList}>{nodes.map((node) => <li key={node.id}><strong>{node.title}</strong></li>)}</ul>
              </details>
            ))}
          </div>
        </section>
        {listing.chats ? (
          <section className={styles.preview} aria-labelledby="chats-title">
            <p className={styles.sectionKicker}>Free datasheet</p>
            <h2 id="chats-title">The Chats</h2>
            {listing.chats.synthetic ? <p className={styles.previewNote}><SyntheticBadge /> Some of these chats are synthetic demo data.</p> : null}
            <p className={styles.previewNote}>The redacted full chats behind this listing, as one JSONL file under the {listing.chats.licence} licence. You see the numbers before you pay.</p>
            {listing.chats.sources ? (
              <ul className={styles.sources} aria-label="Chats by coding agent">
                {Object.entries(listing.chats.sources).map(([source, count]) => {
                  // Sellers name the source, so only our own keys count, never inherited ones such as "constructor".
                  const known = Object.hasOwn(SOURCES, source) ? SOURCES[source] : undefined;
                  return (
                    <li key={source} className={styles.withLogo}>
                      {known ? <PartnerLogo name={known[1]} decorative /> : null}
                      <span>{known?.[0] ?? source}</span>
                      <small>{count} {count === 1 ? "chat" : "chats"}</small>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className={styles.recordSummary}>
              {([
                ["Chats", listing.chats.count],
                ["Turns", listing.chats.turns],
                ["Tool calls", listing.chats.toolCalls],
                ["Input tokens", listing.chats.inputTokens],
                ["Output tokens", listing.chats.outputTokens],
                ["Redactions", listing.chats.redactions],
              ] as const).map(([label, value]) => <span key={label}><small>{label}</small><b>{value.toLocaleString("en-US")}</b></span>)}
            </div>
          </section>
        ) : null}
        {listing.ens ? <ListingSnippets listing={listing.name} prices={prices} /> : null}
        <RecentListingSales listing={listing.name} />
        {listing.ens ? (
          <section className={styles.preview} aria-labelledby="ens-title">
            <p className={`${styles.sectionKicker} ${styles.withLogo}`}><PartnerLogo name="ens" decorative />Live from ENS</p>
            <h2 id="ens-title">ENS records</h2>
            <p className={styles.previewNote}>
              Every text record this page reads for {listing.name}, straight from its resolver on Sepolia. The prices, tags and synthetic flag above come from here.
              {listing.ens.resolver ? <> Resolver: <a className="ui-mono-link" href={`https://sepolia.etherscan.io/address/${listing.ens.resolver}`} target="_blank" rel="noreferrer">{listing.ens.resolver}</a></> : null}
            </p>
            <div className={styles.ensTable}><Table
              caption={`Text records of ${listing.name}`}
              columns={[{ key: "key", label: "Record" }, { key: "value", label: "Value" }]}
              rows={RECORD_KEYS.map((key) => ({ key: <code>{key}</code>, value: listing.ens?.texts[key] || "not set" }))}
            /></div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
