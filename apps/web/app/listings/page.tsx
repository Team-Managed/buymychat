import type { Metadata } from "next";
import { sellerParam } from "@buymychat/agents";
import ListingGrid from "./listing-grid";
import BrokerBox from "./broker-box";
import styles from "./listing.module.css";
import "../home-palette.css";
import { PixelMarginArt } from "@/components/PixelMarginArt";
import { loadListings } from "./listings-data";

export const metadata: Metadata = {
  title: "Listings · BuyMyChat",
  description: "Browse listings and buy an Ask, a Pack or the Chats from their sellers.",
};

function maxSpendUsdFromEnvironment() {
  const value = Number(process.env.BUYMYCHAT_MAX_SPEND ?? "0.50");
  return Number.isFinite(value) && value >= 0 ? value : 0.5;
}

// ?q= searches node titles, ?seller= (or ?owner=, its other name) and ?project= filter, the same as GET /api/listings.
export default async function ListingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const params = new URLSearchParams(Object.entries(raw).flatMap(([key, value]) => (typeof value === "string" ? [[key, value]] : Array.isArray(value) && value[0] ? [[key, value[0]]] : [])));
  const filters = {
    q: params.get("q")?.trim() || undefined,
    seller: sellerParam(params)?.trim().toLowerCase() || undefined,
    project: params.get("project")?.trim().toLowerCase() || undefined,
  };
  const page = await loadListings(filters);

  return (
    <>
      <PixelMarginArt side="left" layout="listing" />
      <PixelMarginArt side="right" layout="listing" />
      <main className={`home-page ${styles.page}`}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>LISTINGS</p>
            <h1>Useful work,<br /><em>already figured out.</em></h1>
            <p className={styles.lede}>Browse real published listings. Preview the graph, then buy an Ask, the Pack or the Chats on its listing page.</p>
          </div>
          <a className={styles.sellLink} href="/sell">Have build chats to share? <span>Start selling ↗</span></a>
        </header>

        <section className={styles.listingLayout} aria-label="Listings">
          <ListingGrid page={page} filters={filters} />
          <BrokerBox price={page.brokerPrice} maxSpendUsd={maxSpendUsdFromEnvironment()} ledgerTopic={process.env.HCS_LEDGER_TOPIC_ID?.trim() || null} />
        </section>
      </main>
    </>
  );
}
