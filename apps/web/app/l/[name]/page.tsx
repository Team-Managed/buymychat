import { notFound } from "next/navigation";
import { getSql, handlePreview } from "@buymychat/agents";
import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { NodeTypeChip, SyntheticBadge } from "@/components/ui/domain";
import styles from "./listing-purchase.module.css";

type Preview = {
  feature: { listing: string; title: string | null; synthetic: boolean; nodeCount: number };
  nodes: Array<{ id: string; type: string; title: string }>;
  edges: Array<{ src: string; dst: string; type: string }>;
};

function maxSpendUsdFromEnvironment() {
  const value = Number(process.env.BUYMYCHAT_MAX_SPEND ?? "0.50");
  return Number.isFinite(value) && value >= 0 ? value : 0.5;
}

export default async function ListingPurchasePage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const result = await handlePreview(getSql(), name);
  if (result.status === 404) notFound();
  if (result.status !== 200) throw new Error("The listing preview is unavailable.");
  const preview = result.body as Preview;
  const title = preview.feature.title ?? preview.feature.listing;

  return (
    <main className={styles.page}>
      
      <div className={styles.layout}>
        <section className={styles.listing}>
          <p className={styles.eyebrow}>FEATURE LISTING / BUY FROM THE BROWSER</p>
          <h1>{title}</h1>
          <p className={styles.name}>{preview.feature.listing}</p>
          {preview.feature.synthetic ? <SyntheticBadge /> : null}
          <p className={styles.summary}>{preview.feature.nodeCount} approved graph nodes. Preview shows titles and relationships only; paid content is delivered after x402 settlement.</p>
          <div className={styles.nodeList}>
            {preview.nodes.map((node) => (
              <article className={styles.node} key={node.id}>
                <NodeTypeChip type={node.type} />
                <strong>{node.title}</strong>
              </article>
            ))}
          </div>
          {!preview.nodes.length ? <p className={styles.empty}>This published listing has no preview nodes yet.</p> : null}
          <p className={styles.edgeCount}>{preview.edges.length} graph relationships · bodies and quotes stay behind payment.</p>
        </section>
        <BrowserPurchaseActions listing={preview.feature.listing} synthetic={preview.feature.synthetic} maxSpendUsd={maxSpendUsdFromEnvironment()} />
      </div>
      
    </main>
  );
}
