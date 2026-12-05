import { notFound } from "next/navigation";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { SyntheticBadge } from "@/components/ui/domain";
import RecentListingSales from "./recent-sales";
import styles from "./listing-purchase.module.css";
import { readAskPrice } from "@/lib/listing-ens";
import { publicApiUrl } from "@/lib/public-api";

type Preview = {
  feature: { listing: string; seller: string; project: string; title: string | null; synthetic: boolean; nodeCount: number };
  nodes: Array<{ id: string; type: string; title: string }>;
  edges: Array<{ src: string; dst: string; type: string }>;
};

type ListingEnsRecords = {
  description: string | null;
  askPrice: string | null;
  packPrice: string | null;
  tags: string[];
  synthetic: boolean;
  project: string | null;
};

const ensClient = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || undefined) });

async function readEnsRecords(nameInput: string): Promise<ListingEnsRecords> {
  try {
    const name = normalize(nameInput);
    const [description, askPrice, packPrice, tags, synthetic, project] = await Promise.all([
      ensClient.getEnsText({ name, key: "description" }),
      readAskPrice(ensClient, name),
      ensClient.getEnsText({ name, key: "eth.buymychat.pack_price" }),
      ensClient.getEnsText({ name, key: "eth.buymychat.tags" }),
      ensClient.getEnsText({ name, key: "eth.buymychat.synthetic" }),
      ensClient.getEnsText({ name, key: "eth.buymychat.project" }),
    ]);
    return {
      description: description?.trim() || null,
      askPrice: askPrice?.trim() || null,
      packPrice: packPrice?.trim() || null,
      tags: (tags ?? "").split(",").map((tag) => tag.trim()).filter(Boolean),
      synthetic: synthetic?.trim().toLowerCase() === "true",
      project: project?.trim() || null,
    };
  } catch {
    return { description: null, askPrice: null, packPrice: null, tags: [], synthetic: false, project: null };
  }
}

function maxSpendUsdFromEnvironment() {
  const value = Number(process.env.BUYMYCHAT_MAX_SPEND ?? "0.50");
  return Number.isFinite(value) && value >= 0 ? value : 0.5;
}

export default async function ListingPurchasePage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const [response, records] = await Promise.all([
    fetch(publicApiUrl(`/api/l/${encodeURIComponent(name)}/preview`), { next: { revalidate: 30 } }),
    readEnsRecords(name),
  ]);
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error("The listing preview is unavailable.");
  const preview = await response.json() as Preview;
  const title = preview.feature.title ?? records.description ?? preview.feature.listing;
  const project = records.project ?? preview.feature.project;
  const synthetic = records.synthetic || preview.feature.synthetic;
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
            <span><small>Seller</small><b>{preview.feature.seller}</b></span>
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
