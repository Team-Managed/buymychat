"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import {
  browserPocketStatus,
  readBrowserDevice,
  type BrowserDevice,
  type BrowserPocketStatus,
} from "@buymychat/wallet/browser";
import { EmptyState } from "@/components/ui/utility";
import { EnsName } from "@/components/ui/ens-name";
import { Price, SyntheticBadge, TxLink } from "@/components/ui/domain";
import { publicApiUrl } from "@/lib/public-api";
import { shortenAddress } from "@/lib/format-address";
import SellWorkbench from "./sell-workbench";
import WalletPanel, { WALLET_CHANGED } from "@/components/WalletPanel";
import styles from "./creator-dashboard.module.css";

type Listing = {
  listing: string;
  owner: string;
  featureId: string;
  project: string;
  title: string | null;
  synthetic: boolean;
  nodeCount: number;
  publishedAt: string;
};

type ListingRow = Listing & {
  askPrice: number | null;
  packPrice: number | null;
  records: "ready" | "missing" | "unavailable";
  salesCount: number;
};

type Sale = {
  id: string;
  listing: string;
  kind: "ask" | "pack" | "dataset" | "broker";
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
  const code = (error as { code?: number })?.code;
  if (code === 4001) return "MetaMask request declined. Retry when you are ready.";
  if (code === 4100) return "MetaMask has not authorized this account. Connect the account that controls your ENS name.";
  return error instanceof Error ? error.message : "The wallet action failed.";
}

function formatTinybars(value: bigint) {
  const negative = value < BigInt(0);
  const absolute = negative ? -value : value;
  const whole = absolute / BigInt(100_000_000);
  const fraction = (absolute % BigInt(100_000_000)).toString().padStart(8, "0").slice(0, 4);
  return `${negative ? "−" : ""}${whole}.${fraction} HBAR`;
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

async function loadOwnerListings(owner: string): Promise<Listing[]> {
  const response = await fetch(publicApiUrl(`/api/listings?owner=${encodeURIComponent(owner)}`), { cache: "no-store" });
  if (!response.ok) throw new Error(`Listings are unavailable (HTTP ${response.status}).`);
  const body = await response.json() as { listings?: Listing[] };
  if (!Array.isArray(body.listings)) throw new Error("The listings response did not include a listings array.");

  // Older deployments may ignore ?owner=. Never display another creator's records as this seller's.
  return body.listings.filter((listing) => listing.owner?.toLowerCase() === owner.toLowerCase());
}

async function loadOwnerSales(owner: string): Promise<Sale[]> {
  const sales: Sale[] = [];
  const seenCursors = new Set<string>();
  let before = "";
  do {
    const query = new URLSearchParams({ owner });
    if (before) query.set("before", before);
    const response = await fetch(publicApiUrl(`/api/sales?${query.toString()}`), { cache: "no-store" });
    if (!response.ok) {
      if (response.status === 404) throw new Error("The sales route is not available on this deployment yet.");
      throw new Error(`Sales are unavailable (HTTP ${response.status}).`);
    }
    const body = await response.json() as { sales?: Sale[]; next?: string | null };
    if (!Array.isArray(body.sales)) throw new Error("The sales response did not include a sales array.");
    sales.push(...body.sales);
    const next = typeof body.next === "string" ? body.next : "";
    if (!next) break;
    if (seenCursors.has(next)) throw new Error("Sales pagination returned a repeated cursor.");
    seenCursors.add(next);
    before = next;
  } while (before);

  return sales;
}

async function readListingRecords(listing: Listing): Promise<Pick<ListingRow, "askPrice" | "packPrice" | "records">> {
  try {
    const [ask, pack] = await Promise.all([
      ensClient.getEnsText({ name: normalize(listing.listing), key: "eth.buymychat.price" }),
      ensClient.getEnsText({ name: normalize(listing.listing), key: "eth.buymychat.pack_price" }),
    ]);
    const askPrice = parsePrice(ask);
    const packPrice = parsePrice(pack);
    const records = askPrice !== null && packPrice !== null ? "ready" : "missing";
    return { askPrice, packPrice, records };
  } catch {
    return { askPrice: null, packPrice: null, records: "unavailable" };
  }
}

async function mapInBatches<T, R>(items: T[], batchSize: number, mapItem: (item: T) => Promise<R>): Promise<R[]> {
  const result: R[] = [];
  for (let index = 0; index < items.length; index += batchSize) {
    const batch = items.slice(index, index + batchSize);
    result.push(...await Promise.all(batch.map(mapItem)));
  }
  return result;
}

export default function CreatorDashboard() {
  const [showWorkbench, setShowWorkbench] = useState(false);
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);
  const [showWallet, setShowWallet] = useState(false);
  const [listings, setListings] = useState<ListingRow[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [listingsError, setListingsError] = useState("");
  const [salesError, setSalesError] = useState("");
  const [loadingData, setLoadingData] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Onboarding happens in the wallet panel (BMC-43): a connected browser is a verified buymychat name.
  const cleanName = device?.name ?? "";
  const approved = Boolean(device?.approval && device.name && device.approval.expiresAt > Math.floor(Date.now() / 1000));

  const salesByListing = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const sale of sales) {
      const key = sale.listing.toLowerCase();
      grouped.set(key, (grouped.get(key) ?? 0) + 1);
    }
    return grouped;
  }, [sales]);

  const loadDashboard = useCallback(async (owner: string, isActive: () => boolean) => {
    setLoadingData(true);
    setListingsError("");
    setSalesError("");
    const [listingResult, salesResult] = await Promise.allSettled([loadOwnerListings(owner), loadOwnerSales(owner)]);

    if (!isActive()) return;
    if (listingResult.status === "fulfilled") {
      const withRecords = await mapInBatches(listingResult.value, 8, async (listing) => ({
        ...listing,
        ...(await readListingRecords(listing)),
        salesCount: 0,
      }));
      if (!isActive()) return;
      setListings(withRecords);
    } else {
      setListings([]);
      setListingsError(errorText(listingResult.reason));
    }

    if (salesResult.status === "fulfilled") {
      const ordered = salesResult.value.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      setSales(ordered);
      setSalesError("");
    } else {
      setSales([]);
      setSalesError(errorText(salesResult.reason));
    }
    setLoadingData(false);
  }, []);

  useEffect(() => {
    let active = true;
    async function refresh() {
      const saved = await readBrowserDevice().catch(() => null);
      if (!active) return;
      setDevice(saved);
      const status = saved?.pocket ? await browserPocketStatus(saved).catch(() => null) : null;
      if (active) setPocket(status);
    }
    void refresh();
    window.addEventListener(WALLET_CHANGED, refresh);
    return () => {
      active = false;
      window.removeEventListener(WALLET_CHANGED, refresh);
    };
  }, []);

  useEffect(() => {
    if (!approved || !cleanName) return;
    let active = true;
    void loadDashboard(cleanName, () => active);
    return () => { active = false; };
  }, [approved, cleanName, refreshKey, loadDashboard]);

  const listingRows = useMemo(() => listings.map((listing) => {
    return { ...listing, salesCount: salesByListing.get(listing.listing.toLowerCase()) ?? 0 };
  }), [listings, salesByListing]);

  return (
    <main className={styles.page}>
      {!approved ? (
        <section className={styles.setup} aria-labelledby="seller-setup-title">
          <header className={styles.setupHeader}>
            <div>
              <p className={styles.eyebrow}>SELLER IDENTITY</p>
              <h1 id="seller-setup-title">Set up your seller<br /><em>profile.</em></h1>
              <p className={styles.lede}>Sellers onboard like everyone else: connect MetaMask, claim your free buymychat.eth name, and connect this browser. Every sale of your listings is paid to that name.</p>
              <button type="button" className={styles.buttonPrimary} onClick={() => setShowWallet(true)}>Set up your wallet <span aria-hidden="true">→</span></button>
            </div>
            <aside className={styles.setupStatus} aria-label="Seller profile status">
              <span>PROFILE STATUS</span>
              <strong>{device?.name ? "Connect this browser" : "Name needed"}</strong>
              <small>Your listings and sales appear here after you connect this browser.</small>
            </aside>
          </header>
        </section>
      ) : showWorkbench ? (
        <SellWorkbench embedded onBack={() => setShowWorkbench(false)} />
      ) : (
        <>
          <header className={styles.header}>
            <div>
              <p className={styles.eyebrow}>SELLER DASHBOARD</p>
              <h1>Your listings.<br /><em>Your work.</em></h1>
              <p className={styles.lede}><EnsName name={cleanName} href={`/listings?seller=${encodeURIComponent(cleanName)}`} /> · sales are paid to {shortenAddress(device?.approval?.owner)}</p>
            </div>
            <div className={styles.headerActions}>
              <button type="button" className={styles.buttonPrimary} onClick={() => setShowWorkbench(true)}>Sell a chat <span aria-hidden="true">→</span></button>
              <Link className={styles.buttonSecondary} href="/listings">Browse</Link>
            </div>
          </header>

          <section className={styles.metrics} aria-label="Seller sales summary">
            <div><span>Published listings</span><strong>{loadingData && !listings.length ? "…" : listingsError ? "—" : listings.length}</strong></div>
            <div><span>Sales indexed</span><strong>{loadingData && !sales.length ? "…" : salesError ? "—" : sales.length}</strong></div>
          </section>

          <p className={styles.pocketReady}>
            {pocket?.pocket ? `Browser pocket · ${pocket.balanceHbar.toFixed(4)} HBAR available` : "This browser's pocket isn't topped up. Publishing doesn't need it; buying does."}{" "}
            <button type="button" className={styles.buttonQuiet} onClick={() => setShowWallet(true)}>Open wallet</button>
          </p>

          <section className={styles.section} aria-labelledby="listings-title">
            <div className={styles.sectionHead}>
              <div><p className={styles.eyebrow}>YOUR CATALOG</p><h2 id="listings-title">Listings</h2></div>
              <button type="button" className={styles.buttonQuiet} onClick={() => setRefreshKey((key) => key + 1)} disabled={loadingData}>
                {loadingData ? "Refreshing…" : "Refresh data"}
              </button>
            </div>
            {listingsError ? <div className={styles.errorState} role="alert"><strong>Listings could not be loaded.</strong><span>{listingsError}</span></div> : loadingData && listings.length === 0 ? <p className={styles.loading} role="status">Loading your published listings and ENS records…</p> : listingRows.length ? (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Listing</th><th>Status</th><th>Ask</th><th>Pack</th><th>Sales</th></tr></thead>
                  <tbody>
                    {listingRows.map((listing) => (
                      <tr key={listing.listing}>
                        <td>
                          <Link className={styles.listingTitle} href={`/l/${encodeURIComponent(listing.listing)}`}>{listing.title || listing.listing}</Link>
                          <span className={styles.listingName}>{listing.listing}</span>
                          {listing.synthetic ? <SyntheticBadge /> : null}
                        </td>
                        <td><span className={listing.records === "ready" ? styles.statusReady : listing.records === "missing" ? styles.statusMissing : styles.statusUnavailable}>{listing.records === "ready" ? "PUBLISHED" : listing.records === "missing" ? "PUBLISHED · NOT PRICED" : "ENS RECORDS UNAVAILABLE"}</span></td>
                        <td>{listing.askPrice === null ? "—" : <Price usd={listing.askPrice} />}</td>
                        <td>{listing.packPrice === null ? "—" : <Price usd={listing.packPrice} />}</td>
                        <td>{salesError || (loadingData && !sales.length) ? "—" : listing.salesCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {listingRows.some((listing) => listing.records === "missing") ? <p className={styles.priceNote}>A listing marked “published · not priced” is published, but one or more ENS price records are missing.</p> : null}
                <p className={styles.priceNote}>Listings read their prices from ENS.</p>
              </div>
            ) : !listingsError && !loadingData ? (
            <EmptyState title="No published listings yet" description="Import chats into a new listing and save a reviewed draft in this browser." action={<button type="button" className={styles.buttonPrimary} onClick={() => setShowWorkbench(true)}>Start a listing <span aria-hidden="true">→</span></button>} />
            ) : null}
          </section>

          <section className={styles.section} aria-labelledby="sales-title">
            <div className={styles.sectionHead}><div><p className={styles.eyebrow}>NEWEST FIRST</p><h2 id="sales-title">Sales</h2></div></div>
            {salesError ? <div className={styles.errorState} role="alert"><strong>Sales could not be loaded.</strong><span>{salesError}</span></div> : loadingData && sales.length === 0 ? <p className={styles.loading} role="status">Loading paginated sales…</p> : sales.length ? (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Listing</th><th>Type</th><th>Amount</th><th>Buyer</th><th>Date</th><th>Receipt</th></tr></thead>
                  <tbody>{sales.slice(0, 20).map((sale) => (
                    <tr key={sale.id}>
                      <td><Link className={styles.listingTitle} href={`/l/${encodeURIComponent(sale.listing)}`}>{sale.listing}</Link></td>
                      <td>{sale.kind === "dataset" ? "chats" : sale.kind}</td>
                      <td>{formatTinybars(saleTinybars(sale))}</td>
                      <td>{sale.payerAccount ? shortenAddress(sale.payerAccount) : "—"}</td>
                      <td>{formatDate(sale.createdAt)}</td>
                      <td>{sale.txId ? <TxLink txId={sale.txId} /> : sale.hashscan ? <a href={sale.hashscan} target="_blank" rel="noreferrer">HashScan ↗</a> : "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {sales.length > 20 ? <p className={styles.priceNote}>Showing the 20 most recent sales. The counts above include every sale.</p> : null}
              </div>
            ) : !salesError && !loadingData ? <EmptyState title="No sales yet" description="Settled purchases will appear here with their HBAR amount and HashScan receipt." /> : null}
          </section>
          <nav className={styles.footerLinks} aria-label="Listing links"><Link href="/listings">Browse</Link><button type="button" onClick={() => setShowWorkbench(true)}>Sell a chat</button></nav>
        </>
      )}
      {showWallet ? <WalletPanel onClose={() => setShowWallet(false)} onReady={() => setShowWallet(false)} /> : null}
    </main>
  );
}
