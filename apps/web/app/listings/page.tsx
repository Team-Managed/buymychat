import type { Metadata } from "next";
import ListingGrid from "./listing-grid";
import BrokerLedgerPanel from "./broker-ledger-panel";
import styles from "./listing.module.css";
import { PixelMarginArt } from "@/components/PixelMarginArt";
import { publicApiUrl } from "@/lib/public-api";

export const metadata: Metadata = {
  title: "Listings · BuyMyChat",
  description: "Browse listings and buy an Ask, a Pack or the Chats from their sellers.",
};

export const revalidate = 30;

type ListingCardData = { listing: string; seller: string; project: string | null; title: string | null; synthetic: boolean; nodeCount: number };

export default async function ListingsPage() {
  let listings: ListingCardData[] = [];
  let loadError = "";

  try {
    const response = await fetch(publicApiUrl("/api/listings"), { next: { revalidate: 30 } });
    if (!response.ok) throw new Error("The listings service returned an error.");
    const body = await response.json() as { listings?: ListingCardData[] };
    if (!Array.isArray(body.listings)) throw new Error("The listings response is incomplete.");
    listings = body.listings.map(({ listing, seller, project, title, synthetic, nodeCount }) => ({ listing, seller, project, title, synthetic, nodeCount }));
  } catch {
    loadError = "Listings are unavailable right now. Try again shortly.";
  }

  return (
    <>
      <PixelMarginArt side="left" layout="listing" />
      <PixelMarginArt side="right" layout="listing" />
      <main className={styles.page}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>LISTINGS</p>
            <h1>Useful work,<br /><em>already figured out.</em></h1>
            <p className={styles.lede}>Browse real published listings. Preview the graph, then buy an Ask, the Pack or the Chats on its listing page.</p>
          </div>
          <a className={styles.sellLink} href="/sell">Have build chats to share? <span>Start selling ↗</span></a>
        </header>

        <section className={styles.listingLayout} aria-label="Listings">
          <ListingGrid initialListings={listings} initialError={loadError} />
          <BrokerLedgerPanel />
        </section>
      </main>
    </>
  );
}
