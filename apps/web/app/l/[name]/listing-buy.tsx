import BrowserPurchaseActions from "@/components/BrowserPurchaseActions";
import { EmptyState } from "@/components/ui/utility";
import type { Prices } from "./listing-data";
import { usdLabel } from "@/lib/listing-ens";

// The one place this page puts its buy buttons: BMC-43's buy panel, which onboards when the wallet isn't ready.
// A product shows only when it has a price on ENS (Agent context 7.8): null hides it in the panel.
export default function ListingBuy({ listing, synthetic, prices, maxSpendUsd }: { listing: string; synthetic: boolean; prices: Prices; maxSpendUsd: number }) {
  if (!prices.ask && !prices.pack && !prices.chats) {
    return <EmptyState title="Nothing for sale right now" description="This listing has no prices on ENS at the moment, so it can't be bought. Its graph stays free to browse." />;
  }
  return (
    <div>
      <BrowserPurchaseActions
        listing={listing}
        synthetic={synthetic}
        maxSpendUsd={maxSpendUsd}
        askPrice={usdLabel(prices.ask)}
        packPrice={usdLabel(prices.pack)}
        chatsPrice={usdLabel(prices.chats)}
        title={prices.chats ? "Ask, or buy the Pack or the Chats" : undefined}
      />
    </div>
  );
}
