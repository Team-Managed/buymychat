import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { EmptyState } from "@/components/ui/utility";
import type { Prices } from "./listing-data";

// The one place this page puts its buy buttons, so BMC-43's shared buying components drop in here when they land.
// A product shows only when it has a price on ENS (Agent context 7.8); without a ready wallet, the panel onboards.
export default function ListingBuy({ listing, synthetic, prices, maxSpendUsd }: { listing: string; synthetic: boolean; prices: Prices; maxSpendUsd: number }) {
  if (!prices.ask && !prices.pack && !prices.chats) {
    return <EmptyState title="Nothing for sale right now" description="This listing has no prices on ENS at the moment, so it can't be bought. Its graph stays free to browse." />;
  }
  return (
    <div>
      {prices.ask || prices.pack ? (
        // shortcut: both Ask and Pack show while either has a price; pass askPrice and packPrice once BMC-43's PR #35 is on main.
        <BrowserPurchaseActions listing={listing} synthetic={synthetic} maxSpendUsd={maxSpendUsd} />
      ) : null}
      {prices.chats ? <EmptyState title="Buy the Chats" description="From the CLI, the MCP or any x402 agent: see “Use it from anywhere” below." /> : null}
    </div>
  );
}
