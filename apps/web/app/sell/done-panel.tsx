"use client";

import { CopyCommand } from "@/components/ui/copy-command";
import { PartnerLogo } from "@/components/PartnerLogo";
import type { ListingDraft } from "@/lib/sell-drafts";
import styles from "./sell.module.css";

/** Done: the listing link, a line to share, and the CLI and MCP commands that do the same thing (Agent context §7.16). */
export default function DonePanel({ draft, onNewListing }: { draft: ListingDraft; onNewListing: () => void }) {
  const listing = draft.published!.listing;
  const page = `https://buymychat.vercel.app/l/${listing}`;
  return (
    <article className={styles.completePanel} id="sell-done" aria-labelledby="sell-done-title">
      <span className={styles.completeMark} aria-hidden="true">✓</span>
      <div>
        <p className={styles.kicker}><PartnerLogo name="ens" size={13} decorative /> Live on ENS</p>
        <h2 id="sell-done-title">{listing}</h2>
        <p>{draft.title} is on sale. Every sale pays your name&apos;s address on Hedera, and shows up under My listings with its HashScan receipt.</p>
        <div className={styles.actionRow}>
          <a className={styles.primaryButton} href={`/l/${encodeURIComponent(listing)}`}>Open the listing <span>↗</span></a>
          <button type="button" className={styles.secondaryButton} onClick={onNewListing}>Import more chats</button>
        </div>
        <div className={styles.doneShare}>
          <span>Share</span>
          <CopyCommand command={`${draft.title}, on BuyMyChat: ${page}`} />
        </div>
        <div className={styles.doneShare}>
          <span>Same from the terminal</span>
          <CopyCommand command={`buymychat import --listing ${draft.label} --title "${draft.title.replace(/"/g, "'")}" && buymychat publish ${draft.label}`} />
        </div>
        <div className={styles.doneShare}>
          <span>Same from your agent (buymychat-mcp tools)</span>
          <CopyCommand command={`import({ listing: "${draft.label}" }) → publish({ label: "${draft.label}" })`} />
        </div>
      </div>
    </article>
  );
}
