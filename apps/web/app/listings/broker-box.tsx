import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { PartnerLogo } from "@/components/PartnerLogo";
import { EmptyState } from "@/components/ui/utility";
import { usdLabel } from "@/lib/listing-ens";
import { BROKER } from "./listings-data";
import styles from "./listing.module.css";

// The Broker box (BMC-22): one question asked across every listing, paid from this browser's pocket through BMC-43's
// buy panel. Under it, the Broker's ledger on HCS, linked rather than totalled: the UI shows no revenue numbers.

export default function BrokerBox({ price, maxSpendUsd, ledgerTopic }: { price: number | null; maxSpendUsd: number; ledgerTopic: string | null }) {
  return (
    <aside className={styles.broker} aria-label="The Broker">
      {price === null ? (
        <EmptyState title="The Broker can't take questions right now" description="Its price couldn't be read from ENS. Try again in a moment, or ask a listing directly from its page." />
      ) : (
        <BrowserPurchaseActions
          listing={BROKER}
          askUrl="/api/broker/ask"
          title="Ask across every listing"
          // Its price follows the Asks it buys (BMC-93); ENS holds the floor, and the exact price shows before paying.
          askLabel={`Ask the Broker · from $${usdLabel(price)}`}
          askPrice=""
          packPrice={null}
          maxSpendUsd={maxSpendUsd}
        />
      )}
      <p className={styles.brokerNote}>The Broker finds the listings whose titles match, buys an Ask from each, and merges the answers with citations.</p>
      {ledgerTopic ? (
        <a className={styles.ledgerCard} href={`https://hashscan.io/testnet/topic/${encodeURIComponent(ledgerTopic)}`} target="_blank" rel="noopener noreferrer">
          <PartnerLogo name="hedera" decorative />
          <span><b>The Broker&apos;s ledger</b><small>Every payment it takes and makes, on Hedera topic {ledgerTopic}</small></span>
          <span aria-hidden="true">↗</span>
        </a>
      ) : null}
    </aside>
  );
}
