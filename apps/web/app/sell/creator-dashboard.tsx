"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, http, isAddressEqual, toHex, type Address, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import {
  browserPocketStatus,
  initializeBrowserPocket,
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
import {
  approveBrowserDeviceLocally,
  connectMetaMask,
  currentMetaMaskAccount,
  sendHederaTransaction,
  waitForHederaReceipt,
} from "@/lib/browser-wallet";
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
  payTo: string | null;
  records: "ready" | "missing" | "unavailable";
  salesCount: number;
  earningsTinybars: bigint;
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

type Notice = { kind: "error" | "success" | "info"; text: string };

const ensClient = createPublicClient({ chain: sepolia, transport: http() });

function normalizedName(value: string) {
  try {
    return value.trim() ? normalize(value.trim()) : "";
  } catch {
    return "";
  }
}

function errorText(error: unknown) {
  const code = (error as { code?: number })?.code;
  if (code === 4001) return "MetaMask request declined. Retry when you are ready.";
  if (code === 4100) return "MetaMask has not authorized this account. Connect the account that controls your ENS name.";
  return error instanceof Error ? error.message : "The wallet action failed.";
}

function hbarValue(value: number): Hex {
  const tinybars = BigInt(Math.round(value * 100_000_000));
  return toHex(tinybars * BigInt(10_000_000_000));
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

async function readListingRecords(listing: Listing): Promise<Pick<ListingRow, "askPrice" | "packPrice" | "payTo" | "records">> {
  try {
    const [ask, pack, payTo] = await Promise.all([
      ensClient.getEnsText({ name: normalize(listing.listing), key: "eth.buymychat.price" }),
      ensClient.getEnsText({ name: normalize(listing.listing), key: "eth.buymychat.pack_price" }),
      ensClient.getEnsText({ name: normalize(listing.listing), key: "eth.buymychat.hedera_account" }),
    ]);
    const askPrice = parsePrice(ask);
    const packPrice = parsePrice(pack);
    const payToValue = payTo?.trim() || null;
    const records = askPrice !== null && packPrice !== null && payToValue ? "ready" : "missing";
    return { askPrice, packPrice, payTo: payToValue, records };
  } catch {
    return { askPrice: null, packPrice: null, payTo: null, records: "unavailable" };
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
  const [walletAddress, setWalletAddress] = useState<Address | null>(null);
  const [name, setName] = useState("");
  const [verifiedName, setVerifiedName] = useState("");
  const [verifiedAddress, setVerifiedAddress] = useState<Address | null>(null);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);
  const [fundAmount, setFundAmount] = useState("3");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [lastTx, setLastTx] = useState("");
  const [listings, setListings] = useState<ListingRow[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [listingsError, setListingsError] = useState("");
  const [salesError, setSalesError] = useState("");
  const [loadingData, setLoadingData] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const cleanName = normalizedName(name);
  const nameVerified = Boolean(cleanName && verifiedName === cleanName && walletAddress && verifiedAddress && isAddressEqual(walletAddress, verifiedAddress));
  const approvalCurrent = Boolean(device?.approval && device.name && device.approval.expiresAt > Math.floor(Date.now() / 1000));
  const ownerConnected = Boolean(walletAddress && device?.approval && isAddressEqual(walletAddress, device.approval.owner));
  const approvalMatchesName = Boolean(cleanName && device?.name === cleanName);
  const approved = Boolean(nameVerified && approvalCurrent && ownerConnected && approvalMatchesName);

  const salesByListing = useMemo(() => {
    const grouped = new Map<string, { count: number; earnings: bigint }>();
    for (const sale of sales) {
      const key = sale.listing.toLowerCase();
      const current = grouped.get(key) ?? { count: 0, earnings: BigInt(0) };
      grouped.set(key, { count: current.count + 1, earnings: current.earnings + saleTinybars(sale) });
    }
    return grouped;
  }, [sales]);

  const totalEarnings = useMemo(() => sales.reduce((sum, sale) => sum + saleTinybars(sale), BigInt(0)), [sales]);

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
        earningsTinybars: BigInt(0),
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
    void Promise.all([
      readBrowserDevice().catch(() => null),
      currentMetaMaskAccount().catch(() => null),
    ]).then(async ([savedDevice, account]) => {
      if (!active) return;
      setDevice(savedDevice);
      setWalletAddress(account);
      setName(savedDevice?.name ?? "");
      if (!savedDevice?.approval || !savedDevice.name) return;

      if (!account) return;
      try {
        const normalized = normalize(savedDevice.name);
        const resolved = await ensClient.getEnsAddress({ name: normalized });
        if (!resolved) throw new Error(`Set the Sepolia ENS ETH address record for ${normalized} to ${shortenAddress(account)}.`);
        if (!isAddressEqual(resolved, account)) throw new Error(`Set the Sepolia ENS ETH address record for ${normalized} to ${shortenAddress(account)}.`);
        if (active) {
          setVerifiedName(normalized);
          setVerifiedAddress(account);
        }
      } catch (error) {
        if (active) setNotice({ kind: "error", text: errorText(error) });
      }

      try {
        const pocketStatus = await browserPocketStatus(savedDevice);
        if (active) setPocket(pocketStatus);
      } catch {
        if (active) setPocket(null);
      }
    });

    const ethereum = window.ethereum;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0];
      const address = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] as Address : null;
      setWalletAddress(address);
    };
    const onChainChanged = () => {
      void currentMetaMaskAccount().then(setWalletAddress).catch(() => setWalletAddress(null));
    };
    ethereum?.on?.("accountsChanged", onAccountsChanged);
    ethereum?.on?.("chainChanged", onChainChanged);

    return () => {
      active = false;
      ethereum?.removeListener?.("accountsChanged", onAccountsChanged);
      ethereum?.removeListener?.("chainChanged", onChainChanged);
    };
  }, []);

  useEffect(() => {
    if (!approved || !cleanName) return;
    let active = true;
    void loadDashboard(cleanName, () => active);
    return () => { active = false; };
  }, [approved, cleanName, refreshKey, loadDashboard]);

  async function run(action: string, operation: () => Promise<void>) {
    setBusy(action);
    setNotice(null);
    try {
      await operation();
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error) });
    } finally {
      setBusy("");
    }
  }

  async function connect() {
    await run("connect", async () => {
      setWalletAddress(await connectMetaMask());
      setVerifiedName("");
      setVerifiedAddress(null);
      setNotice({ kind: "success", text: "MetaMask is connected to Hedera testnet. Check your Sepolia ENS address record next." });
    });
  }

  async function checkName() {
    await run("check-name", async () => {
      if (!walletAddress) throw new Error("Connect MetaMask before checking your ENS name.");
      const normalized = normalize(name.trim());
      const resolved = await ensClient.getEnsAddress({ name: normalized });
      if (!resolved || !isAddressEqual(resolved, walletAddress)) {
        throw new Error(`Set the Sepolia ENS ETH address record for ${normalized} to ${shortenAddress(walletAddress)}.`);
      }
      setName(normalized);
      setVerifiedName(normalized);
      setVerifiedAddress(walletAddress);
      setNotice({ kind: "success", text: `${normalized} resolves to this MetaMask account on Sepolia.` });
    });
  }

  async function approveDevice() {
    await run("approve", async () => {
      if (!walletAddress) throw new Error("Connect MetaMask before approving this browser.");
      if (!nameVerified) throw new Error("Check that your ENS name resolves to this MetaMask account first.");
      const approvedDevice = await approveBrowserDeviceLocally(walletAddress, cleanName);
      setDevice(approvedDevice);
      setName(approvedDevice.name ?? cleanName);
      setNotice({ kind: "success", text: `This browser is approved locally for ${cleanName}. Seller requests will be signed by MetaMask.` });
      const currentPocket = await browserPocketStatus(approvedDevice).catch(() => null);
      setPocket(currentPocket);
    });
  }

  async function fundPocket() {
    await run("fund", async () => {
      if (!device?.approval) throw new Error("Approve this browser before funding its pocket.");
      if (!walletAddress || !isAddressEqual(walletAddress, device.approval.owner)) throw new Error("Reconnect the MetaMask account that approved this device.");
      if (device.name !== cleanName) throw new Error("Use the ENS name that approved this browser device.");
      const amount = Number(fundAmount);
      if (!Number.isFinite(amount) || amount < 2) throw new Error("Fund at least 2 HBAR so the pocket can cover account creation and recovery setup.");
      const hash = await sendHederaTransaction(walletAddress, { to: device.address, value: hbarValue(amount) });
      setLastTx(hash);
      await waitForHederaReceipt(hash);
      const setup = await initializeBrowserPocket(device);
      setDevice(setup.device);
      const currentPocket = await browserPocketStatus(setup.device).catch(() => null);
      setPocket(currentPocket);
      setNotice({ kind: "success", text: "Pocket funded. Its recovery allowance is set up for this browser." });
    });
  }

  const listingRows = useMemo(() => listings.map((listing) => {
    const summary = salesByListing.get(listing.listing.toLowerCase());
    return {
      ...listing,
      salesCount: summary?.count ?? 0,
      earningsTinybars: summary?.earnings ?? BigInt(0),
    };
  }), [listings, salesByListing]);

  return (
    <main className={styles.page}>
      {!approved ? (
        <section className={styles.setup} aria-labelledby="seller-setup-title">
          <header className={styles.setupHeader}>
            <div>
              <p className={styles.eyebrow}>SELLER IDENTITY / SEPOLIA</p>
              <h1 id="seller-setup-title">Build your creator<br /><em>profile.</em></h1>
              <p className={styles.lede}>Your ENS name is your seller identity. Connect the wallet it points to, verify the record, then approve this browser. Use an existing name; free-name claiming is not available here yet.</p>
            </div>
            <aside className={styles.setupStatus} aria-label="Seller profile status">
              <span>PROFILE STATUS</span>
              <strong>{nameVerified ? "ENS verified" : walletAddress ? "Name needed" : "Wallet needed"}</strong>
              <small>Your listings and sales appear here after browser approval.</small>
            </aside>
          </header>

          <div className={styles.setupBody}>
            <div className={styles.identitySteps}>
              <section className={styles.identityRow}>
                <span className={walletAddress ? styles.rowIndexDone : styles.rowIndex}>01</span>
                <div className={styles.rowCopy}>
                  <h2>Connect wallet</h2>
                  <p>Use the account set on your ENS name. MetaMask switches to Hedera testnet for wallet actions.</p>
                </div>
                <div className={styles.rowControls}>
                  <button type="button" className={styles.buttonSecondary} onClick={() => void connect()} disabled={Boolean(busy)}>
                    {busy === "connect" ? "Connecting…" : walletAddress ? "Reconnect MetaMask" : "Connect MetaMask"}
                  </button>
                  {walletAddress ? <code className={styles.address}>{shortenAddress(walletAddress)}</code> : <small className={styles.muted}>No wallet connected.</small>}
                </div>
              </section>

              <section className={styles.identityRow}>
                <span className={nameVerified ? styles.rowIndexDone : styles.rowIndex}>02</span>
                <div className={styles.rowCopy}>
                  <h2>Verify ENS identity</h2>
                  <p>We resolve the name’s ETH address record on Sepolia and compare it with this wallet.</p>
                </div>
                <div className={styles.rowControls}>
                  <label className={styles.label} htmlFor="seller-ens-name">Sepolia ENS name</label>
                  <div className={styles.nameControls}>
                    <input
                      id="seller-ens-name"
                      className={styles.input}
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        setVerifiedName("");
                        setVerifiedAddress(null);
                      }}
                      autoComplete="off"
                      placeholder="you.eth"
                      disabled={Boolean(busy)}
                    />
                    <button type="button" className={styles.buttonSecondary} onClick={() => void checkName()} disabled={!walletAddress || !name.trim() || Boolean(busy)}>
                      {busy === "check-name" ? "Checking…" : "Verify name"}
                    </button>
                  </div>
                  {nameVerified ? <p className={styles.successText}>Verified: {cleanName} points to this wallet.</p> : null}
                </div>
              </section>

              <section className={styles.identityRow}>
                <span className={approvalCurrent && ownerConnected ? styles.rowIndexDone : styles.rowIndex}>03</span>
                <div className={styles.rowCopy}>
                  <h2>Approve this browser</h2>
                  <p>One MetaMask signature stores this browser approval locally. Seller API requests are signed directly by MetaMask; no device API registration is needed.</p>
                </div>
                <div className={styles.rowControls}>
                  <button type="button" className={styles.buttonPrimary} onClick={() => void approveDevice()} disabled={!nameVerified || Boolean(busy)}>
                    {busy === "approve" ? "Waiting for MetaMask…" : approvalCurrent ? "Renew approval" : "Approve browser"}
                  </button>
                  {device?.address ? <code className={styles.address}>Device {shortenAddress(device.address)}</code> : null}
                </div>
              </section>
            </div>

            <aside className={styles.profileCard}>
              <p className={styles.eyebrow}>SELLER PROFILE</p>
              <strong className={styles.profileName}>{nameVerified ? cleanName : "ENS name not verified"}</strong>
              <div className={styles.profileRecord}><span>ETH address</span><code>{walletAddress ? shortenAddress(walletAddress) : "Connect MetaMask"}</code></div>
              <div className={styles.profileRecord}><span>Browser device</span><b>{approved ? "Approved" : approvalCurrent ? "Approval needs checking" : "Not approved"}</b></div>
              <p>Once verified, this identity owns the listings, prices and sales shown on your dashboard. Pocket funding is optional.</p>
            </aside>
          </div>
          {notice ? <p className={`${styles.notice} ${styles[`notice_${notice.kind}`]}`} role="status">{notice.text}</p> : null}
        </section>
      ) : showWorkbench ? (
        <SellWorkbench embedded onBack={() => setShowWorkbench(false)} />
      ) : (
        <>
          <header className={styles.header}>
            <div>
              <p className={styles.eyebrow}>SELLER / CREATOR DASHBOARD</p>
              <h1>Your listings.<br /><em>Your work.</em></h1>
              <p className={styles.lede}><EnsName name={cleanName} href={`/a/${encodeURIComponent(cleanName)}`} /> · connected wallet {shortenAddress(walletAddress)}</p>
            </div>
            <div className={styles.headerActions}>
              <button type="button" className={styles.buttonPrimary} onClick={() => setShowWorkbench(true)}>Sell a chat <span aria-hidden="true">→</span></button>
              <Link className={styles.buttonSecondary} href="/listings">Browse</Link>
            </div>
          </header>

          <section className={styles.metrics} aria-label="Creator sales summary">
            <div><span>Published listings</span><strong>{loadingData && !listings.length ? "…" : listingsError ? "—" : listings.length}</strong></div>
            <div><span>Sales indexed</span><strong>{loadingData && !sales.length ? "…" : salesError ? "—" : sales.length}</strong></div>
            <div><span>Indexed earnings</span><strong>{loadingData && !sales.length ? "…" : salesError ? "—" : formatTinybars(totalEarnings)}</strong></div>
          </section>

          {!pocket?.pocket ? (
            <section className={styles.pocketPanel}>
              <div>
                <p className={styles.stepLabel}>OPTIONAL / BUYING FROM THIS BROWSER</p>
                <h2>Add testnet HBAR to your browser pocket</h2>
                <p>Publishing does not need a funded pocket. Add at least 2 HBAR only if you also want this browser to buy; the transfer goes to your own device address.</p>
                <a href="https://portal.hedera.com/faucet" target="_blank" rel="noreferrer">Get free testnet HBAR ↗</a>
                {lastTx ? <p className={styles.txRow}>Funding transaction <TxLink txId={lastTx} /></p> : null}
              </div>
              <div className={styles.fundControls}>
                <label className={styles.label} htmlFor="seller-fund-amount">Amount</label>
                <div className={styles.amountInput}><input id="seller-fund-amount" type="number" min="2" step="0.1" value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} /><span>HBAR</span></div>
                <button type="button" className={styles.buttonSecondary} onClick={() => void fundPocket()} disabled={Boolean(busy) || Number(fundAmount) < 2}>
                  {busy === "fund" ? "Funding pocket…" : "Fund browser pocket"}
                </button>
              </div>
            </section>
          ) : (
            <p className={styles.pocketReady}>Browser pocket ready · {pocket.balanceHbar.toFixed(4)} HBAR available</p>
          )}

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
                  <thead><tr><th>Listing</th><th>Status</th><th>Ask</th><th>Pack</th><th>Sales</th><th>Earnings</th></tr></thead>
                  <tbody>
                    {listingRows.map((listing) => (
                      <tr key={listing.listing}>
                        <td>
                          <Link className={styles.listingTitle} href={`/l/${encodeURIComponent(listing.listing)}`}>{listing.title || listing.listing}</Link>
                          <span className={styles.listingName}>{listing.listing}</span>
                          {listing.payTo ? <span className={styles.listingMeta}>Payout account · {shortenAddress(listing.payTo)}</span> : null}
                          {listing.synthetic ? <SyntheticBadge /> : null}
                        </td>
                        <td><span className={listing.records === "ready" ? styles.statusReady : listing.records === "missing" ? styles.statusMissing : styles.statusUnavailable}>{listing.records === "ready" ? "PUBLISHED" : listing.records === "missing" ? "PUBLISHED · NOT PRICED" : "ENS RECORDS UNAVAILABLE"}</span></td>
                        <td>{listing.askPrice === null ? "—" : <Price usd={listing.askPrice} />}</td>
                        <td>{listing.packPrice === null ? "—" : <Price usd={listing.packPrice} />}</td>
                        <td>{salesError || (loadingData && !sales.length) ? "—" : listing.salesCount}</td>
                        <td>{salesError || (loadingData && !sales.length) ? "—" : formatTinybars(listing.earningsTinybars)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {listingRows.some((listing) => listing.records === "missing") ? <p className={styles.priceNote}>A listing marked “published · not priced” is in the store, but one or more ENS price or payout records are missing.</p> : null}
                <p className={styles.priceNote}>Price updates are not available on this branch yet. Listings read their prices from ENS.</p>
              </div>
            ) : !listingsError && !loadingData ? (
            <EmptyState title="No published listings yet" description="Start a new listing to prepare a transcript and save a reviewed draft in this browser." action={<button type="button" className={styles.buttonPrimary} onClick={() => setShowWorkbench(true)}>Prepare a listing <span aria-hidden="true">→</span></button>} />
            ) : null}
          </section>

          <section className={styles.section} aria-labelledby="sales-title">
            <div className={styles.sectionHead}><div><p className={styles.eyebrow}>STORE INDEX / NEWEST FIRST</p><h2 id="sales-title">Sales and earnings</h2></div></div>
            {salesError ? <div className={styles.errorState} role="alert"><strong>Sales could not be loaded.</strong><span>{salesError}</span></div> : loadingData && sales.length === 0 ? <p className={styles.loading} role="status">Loading paginated sales…</p> : sales.length ? (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead><tr><th>Listing</th><th>Type</th><th>Amount</th><th>Buyer</th><th>Date</th><th>Receipt</th></tr></thead>
                  <tbody>{sales.slice(0, 20).map((sale) => (
                    <tr key={sale.id}>
                      <td><Link className={styles.listingTitle} href={`/l/${encodeURIComponent(sale.listing)}`}>{sale.listing}</Link></td>
                      <td>{sale.kind}</td>
                      <td>{formatTinybars(saleTinybars(sale))}</td>
                      <td>{sale.payerAccount ? shortenAddress(sale.payerAccount) : "—"}</td>
                      <td>{formatDate(sale.createdAt)}</td>
                      <td>{sale.txId ? <TxLink txId={sale.txId} /> : sale.hashscan ? <a href={sale.hashscan} target="_blank" rel="noreferrer">HashScan ↗</a> : "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {sales.length > 20 ? <p className={styles.priceNote}>Showing the 20 most recent sales. Earnings above include every page returned for this creator.</p> : null}
              </div>
            ) : !salesError && !loadingData ? <EmptyState title="No sales yet" description="Settled purchases will appear here with their HBAR amount and HashScan receipt." /> : null}
          </section>
          {notice ? <p className={`${styles.notice} ${styles[`notice_${notice.kind}`]}`} role="status">{notice.text}</p> : null}
          <nav className={styles.footerLinks} aria-label="Listing links"><Link href="/listings">Browse</Link><button type="button" onClick={() => setShowWorkbench(true)}>Sell a chat</button></nav>
        </>
      )}
    </main>
  );
}
