"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { EmptyState } from "@/components/ui/utility";
import { Price, SyntheticBadge, TxLink } from "@/components/ui/domain";
import { PartnerLogo } from "@/components/PartnerLogo";
import { readAskPrice } from "@/lib/listing-ens";
import { publicApiUrl } from "@/lib/public-api";
import { shortenAddress } from "@/lib/format-address";
import styles from "./seller-dashboard.module.css";

type Listing = {
  listing: string;
  seller: string;
  featureId: string;
  project: string | null;
  title: string | null;
  synthetic: boolean;
  nodeCount: number;
  publishedAt: string;
};

type ListingRow = Listing & {
  askPrice: number | null;
  packPrice: number | null;
  chatsPrice: number | null;
  records: "ready" | "missing" | "unavailable";
};

type Sale = {
  id: string;
  listing: string;
  kind: "ask" | "pack" | "chats" | "broker";
  amount: string;
  asset: string;
  payerAccount: string | null;
  payTo: string;
  txId: string | null;
  createdAt: string;
  hashscan: string;
};

const ensClient = createPublicClient({ chain: sepolia, transport: http() });

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function formatTinybars(value: bigint) {
  const whole = value / BigInt(100_000_000);
  const fraction = (value % BigInt(100_000_000)).toString().padStart(8, "0").slice(0, 4);
  return `${whole}.${fraction} HBAR`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function parsePrice(value: string | null) {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function saleTinybars(sale: Sale) {
  if (sale.asset !== "0.0.0" || !/^\d+$/.test(sale.amount)) return BigInt(0);
  return BigInt(sale.amount);
}

async function loadSellerListings(seller: string): Promise<Listing[]> {
  const response = await fetch(publicApiUrl(`/api/listings?seller=${encodeURIComponent(seller)}`), { cache: "no-store" });
  if (!response.ok) throw new Error(`Listings are unavailable (HTTP ${response.status}).`);
  const body = await response.json() as { listings?: Listing[] };
  if (!Array.isArray(body.listings)) throw new Error("The listings response did not include a listings array.");
  // Never show another seller's listing as this seller's, even if a deployment ignores ?seller=.
  return body.listings.filter((listing) => listing.seller?.toLowerCase() === seller.toLowerCase());
}

async function loadSellerSales(seller: string): Promise<Sale[]> {
  const sales: Sale[] = [];
  const seen = new Set<string>();
  let before = "";
  do {
    const query = new URLSearchParams({ seller });
    if (before) query.set("before", before);
    const response = await fetch(publicApiUrl(`/api/sales?${query.toString()}`), { cache: "no-store" });
    if (!response.ok) throw new Error(`Sales are unavailable (HTTP ${response.status}).`);
    const body = await response.json() as { sales?: Sale[]; next?: string | null };
    if (!Array.isArray(body.sales)) throw new Error("The sales response did not include a sales array.");
    sales.push(...body.sales);
    const next = typeof body.next === "string" ? body.next : "";
    if (!next || seen.has(next)) break;
    seen.add(next);
    before = next;
  } while (before);
  return sales;
}

async function readListingRecords(listing: Listing): Promise<Pick<ListingRow, "askPrice" | "packPrice" | "chatsPrice" | "records">> {
  try {
    const name = normalize(listing.listing);
    const [ask, pack, chats] = await Promise.all([
      readAskPrice(ensClient, name),
      ensClient.getEnsText({ name, key: "eth.buymychat.pack_price" }),
      ensClient.getEnsText({ name, key: "eth.buymychat.chats_price" }),
    ]);
    const prices = { askPrice: parsePrice(ask), packPrice: parsePrice(pack), chatsPrice: parsePrice(chats) };
    // A missing price only means that product isn't for sale; a listing with no price at all isn't priced.
    const priced = Object.values(prices).some((price) => price !== null);
    return { ...prices, records: priced ? "ready" : "missing" };
  } catch {
    return { askPrice: null, packPrice: null, chatsPrice: null, records: "unavailable" };
  }
}

export default function MyListings({ seller }: { seller: string }) {
  const [listings, setListings] = useState<ListingRow[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [listingsError, setListingsError] = useState("");
  const [salesError, setSalesError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async (isActive: () => boolean) => {
    setLoading(true);
    setListingsError("");
    setSalesError("");
    const [listingResult, salesResult] = await Promise.allSettled([loadSellerListings(seller), loadSellerSales(seller)]);
    if (!isActive()) return;
    if (listingResult.status === "fulfilled") {
      const rows = await Promise.all(listingResult.value.map(async (listing) => ({ ...listing, ...(await readListingRecords(listing)) })));
      if (!isActive()) return;
      setListings(rows);
    } else {
      setListings([]);
      setListingsError(errorText(listingResult.reason));
    }
    if (salesResult.status === "fulfilled") {
      setSales(salesResult.value.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    } else {
      setSales([]);
      setSalesError(errorText(salesResult.reason));
    }
    setLoading(false);
  }, [seller]);

  useEffect(() => {
    let active = true;
    void load(() => active);
    return () => { active = false; };
  }, [load, refreshKey]);

  const salesByListing = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const sale of sales) grouped.set(sale.listing.toLowerCase(), (grouped.get(sale.listing.toLowerCase()) ?? 0) + 1);
    return grouped;
  }, [sales]);

  return (
    <>
      <div className={styles.section}>
        <div className={styles.sectionHead}>
          <div><p className={styles.eyebrow}>Published</p><h2>Listings</h2></div>
          <button type="button" className={styles.buttonQuiet} onClick={() => setRefreshKey((key) => key + 1)} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        {listingsError ? (
          <div className={styles.errorState} role="alert"><strong>Listings could not be loaded.</strong><span>{listingsError}</span></div>
        ) : loading && listings.length === 0 ? (
          <p className={styles.loading} role="status">Loading your listings and their ENS records…</p>
        ) : listings.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Listing</th><th>Status</th><th>Ask</th><th>Pack</th><th>Chats</th><th>Sales</th></tr></thead>
              <tbody>
                {listings.map((listing) => (
                  <tr key={listing.listing}>
                    <td>
                      <Link className={styles.listingTitle} href={`/l/${encodeURIComponent(listing.listing)}`}>{listing.title || listing.listing}</Link>
                      <span className={styles.listingName}><PartnerLogo name="ens" size={12} decorative /> {listing.listing}</span>
                      {listing.project && listing.project !== seller ? <span className={styles.listingMeta}>Project · {listing.project}</span> : null}
                      {listing.synthetic ? <SyntheticBadge /> : null}
                    </td>
                    <td>
                      <span className={listing.records === "ready" ? styles.statusReady : listing.records === "missing" ? styles.statusMissing : styles.statusUnavailable}>
                        {listing.records === "ready" ? "PUBLISHED" : listing.records === "missing" ? "PUBLISHED · NOT PRICED" : "ENS UNAVAILABLE"}
                      </span>
                    </td>
                    <td>{listing.askPrice === null ? "—" : <Price usd={listing.askPrice} />}</td>
                    <td>{listing.packPrice === null ? "—" : <Price usd={listing.packPrice} />}</td>
                    <td>{listing.chatsPrice === null ? "—" : <Price usd={listing.chatsPrice} />}</td>
                    <td>{salesError ? "—" : salesByListing.get(listing.listing.toLowerCase()) ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={styles.priceNote}>Prices are read live from ENS. An empty price means that product isn&apos;t for sale.</p>
          </div>
        ) : (
          <EmptyState title="No published listings yet" description="Import chats into a listing above, review it and publish. It shows up here." />
        )}
      </div>

      <div className={styles.section}>
        <div className={styles.sectionHead}><div><p className={styles.eyebrow}>Newest first</p><h2>Sales</h2></div></div>
        {salesError ? (
          <div className={styles.errorState} role="alert"><strong>Sales could not be loaded.</strong><span>{salesError}</span></div>
        ) : loading && sales.length === 0 ? (
          <p className={styles.loading} role="status">Loading sales…</p>
        ) : sales.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Listing</th><th>Product</th><th>Amount</th><th>Buyer</th><th>Date</th><th>Receipt</th></tr></thead>
              <tbody>{sales.slice(0, 20).map((sale) => (
                <tr key={sale.id}>
                  <td><Link className={styles.listingTitle} href={`/l/${encodeURIComponent(sale.listing)}`}>{sale.listing}</Link></td>
                  <td>{sale.kind}</td>
                  <td>{formatTinybars(saleTinybars(sale))}</td>
                  <td>{sale.payerAccount ? shortenAddress(sale.payerAccount) : "—"}</td>
                  <td>{formatDate(sale.createdAt)}</td>
                  <td>{sale.txId ? <span className={styles.receipt}><PartnerLogo name="hedera" size={12} decorative /> <TxLink txId={sale.txId} /></span> : sale.hashscan ? <a href={sale.hashscan} target="_blank" rel="noopener noreferrer nofollow">HashScan ↗</a> : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
            {sales.length > 20 ? <p className={styles.priceNote}>Showing the 20 newest sales. The sales counts above include every sale.</p> : null}
          </div>
        ) : (
          <EmptyState title="No sales yet" description="Each sale shows here with its HashScan receipt." />
        )}
      </div>
    </>
  );
}
