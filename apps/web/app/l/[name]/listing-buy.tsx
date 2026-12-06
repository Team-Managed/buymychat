import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { EmptyState } from "@/components/ui/utility";
import type { Prices } from "./listing-data";
import { usdLabel } from "@/lib/listing-ens";

// The one place this page puts its buy buttons: BMC-43's buy panel, which onboards when the wallet isn't ready.
// A product shows only when it has a price on ENS (Agent context 7.8): null hides it in the panel. Asks are sold
// through the broker (BMC-92), so a listing with an Ask price points there instead of asking it directly.
export default function ListingBuy({ listing, synthetic, prices, maxSpendUsd }: { listing: string; synthetic: boolean; prices: Prices; maxSpendUsd: number }) {
  const askBroker = prices.ask ? <p><a href="/listings#broker">Ask the broker →</a></p> : null;
  if (!prices.pack && !prices.chats) {
    return askBroker ?? <EmptyState title="Nothing for sale right now" description="This listing has no prices on ENS at the moment, so it can't be bought. Its graph stays free to browse." />;
  }
  return (
    <div>
      <BrowserPurchaseActions
        listing={listing}
        synthetic={synthetic}
        maxSpendUsd={maxSpendUsd}
        askPrice={null}
        packPrice={usdLabel(prices.pack)}
        chatsPrice={usdLabel(prices.chats)}
        title={`Buy ${[prices.pack && "the Pack", prices.chats && "the Chats"].filter(Boolean).join(" or ")}`}
      />
      {askBroker}
    </div>
  );
}
