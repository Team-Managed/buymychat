import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { EmptyState } from "@/components/ui/utility";
import type { Prices } from "./listing-data";

// The panel shows "$" + this string, so keep at least two decimals ($0.10, not $0.1).
const label = (usd: number | null) => (usd === null ? null : usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 }));

// The one place this page puts its buy buttons: BMC-43's buy panel, which onboards when the wallet isn't ready.
// A product shows only when it has a price on ENS (Agent context 7.8): null hides it in the panel.
export default function ListingBuy({ listing, synthetic, prices, maxSpendUsd }: { listing: string; synthetic: boolean; prices: Prices; maxSpendUsd: number }) {
  if (!prices.ask && !prices.pack && !prices.chats) {
    return <EmptyState title="Nothing for sale right now" description="This listing has no prices on ENS at the moment, so it can't be bought. Its graph stays free to browse." />;
  }
  return (
    <div>
      {prices.ask || prices.pack ? (
        <BrowserPurchaseActions listing={listing} synthetic={synthetic} maxSpendUsd={maxSpendUsd} askPrice={label(prices.ask)} packPrice={label(prices.pack)} />
      ) : null}
      {prices.chats ? <EmptyState title="Buy the Chats" description="From the CLI, the MCP or any x402 agent: see “Use it from anywhere” below." /> : null}
    </div>
  );
}
