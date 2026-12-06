"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { EmptyState } from "@/components/ui/utility";
import { Price, SyntheticBadge, TxLink } from "@/components/ui/domain";
import { PartnerLogo } from "@/components/PartnerLogo";
import type { BrowserDevice } from "@buymychat/wallet/browser";
import { changedPrice, readAskPrice } from "@/lib/listing-ens";
import { publicApiBase, publicApiUrl } from "@/lib/public-api";
import { shortenAddress } from "@/lib/format-address";
import { getEthereumProvider } from "@/lib/browser-wallet";
import { parseGithub } from "@/lib/github";
import { withdraw } from "@/lib/sell-deps";
import { loadDrafts, type DraftChat, type ListingDraft } from "@/lib/sell-drafts";
import { clearListingCalls, listingRecordCalls, priceCalls } from "@buymychat/wallet/ens-records";
import { recordProblem, sendEnsCalls, sepoliaChain, type ListingRecordInput } from "@/lib/sell-ens";
import styles from "./seller-dashboard.module.css";

type Listing = {
  listing: string;
  seller: string;
  label: string;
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
  tags: string;
  github: string;
  links: Array<{ label: string; url: string }>;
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

function parseLinks(value: string | null): ListingRow["links"] {
  try {
    const parsed = JSON.parse(value ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((l): l is { label: string; url: string } => typeof l?.label === "string" && typeof l?.url === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

type RecordFields = Pick<ListingRow, "askPrice" | "packPrice" | "chatsPrice" | "records" | "tags" | "github" | "links">;

async function readListingRecords(listing: Listing): Promise<RecordFields> {
  try {
    const name = normalize(listing.listing);
    const text = (key: string) => ensClient.getEnsText({ name, key }).catch(() => null);
    const [ask, pack, chats, tags, github, links] = await Promise.all([
      readAskPrice(ensClient, name),
      text("eth.buymychat.pack_price"),
      text("eth.buymychat.chats_price"),
      text("eth.buymychat.tags"),
      text("com.github"),
      text("eth.buymychat.links"),
    ]);
    const prices = { askPrice: parsePrice(ask), packPrice: parsePrice(pack), chatsPrice: parsePrice(chats) };
    // A missing price only means that product isn't for sale; a listing with no price at all isn't priced.
    const priced = Object.values(prices).some((price) => price !== null);
    const ref = parseGithub(github);
    return { ...prices, records: priced ? "ready" : "missing", tags: tags ?? "", github: ref ? `${ref.owner}/${ref.repo}` : "", links: parseLinks(links) };
  } catch {
    return { askPrice: null, packPrice: null, chatsPrice: null, records: "unavailable", tags: "", github: "", links: [] };
  }
}

async function walletAccount() {
  const accounts = await getEthereumProvider().request({ method: "eth_requestAccounts" }) as string[];
  if (!accounts[0]) throw new Error("MetaMask didn't return an account.");
  return accounts[0] as `0x${string}`;
}

const price = (value: number | null) => (value === null ? "" : String(value));

/** Change price (and the repo and links) for a published listing: one MetaMask transaction on Sepolia (BMC-60). */
function ListingEditor({ listing, seller, onDone }: { listing: ListingRow; seller: string; onDone: (message: string, ok: boolean) => void }) {
  const [askPrice, setAskPrice] = useState(price(listing.askPrice));
  const [packPrice, setPackPrice] = useState(price(listing.packPrice));
  const [chatsPrice, setChatsPrice] = useState(price(listing.chatsPrice));
  const [github, setGithub] = useState(listing.github);
  const [linksText, setLinksText] = useState(listing.links.map((l) => `${l.label} = ${l.url}`).join("\n"));
  const [busy, setBusy] = useState(false);

  const links = linksText.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const at = line.indexOf("=");
    return at < 0 ? { label: line, url: "" } : { label: line.slice(0, at).trim(), url: line.slice(at + 1).trim() };
  });
  const ref = parseGithub(github);
  const input: ListingRecordInput = {
    seller,
    label: listing.listing.slice(0, -(seller.length + 1)),
    title: listing.title ?? listing.listing,
    project: listing.project && listing.project !== seller ? listing.project : "",
    askPriceUsd: askPrice,
    packPriceUsd: packPrice,
    chatsPriceUsd: chatsPrice,
    tags: listing.tags,
    synthetic: listing.synthetic,
    github: ref ? `${ref.owner}/${ref.repo}` : undefined,
    links,
    apiUrl: publicApiBase,
  };
  const problem = github && !ref ? "The GitHub repo should look like owner/repo." : recordProblem(input);
  const onlyPrices = (ref ? `${ref.owner}/${ref.repo}` : "") === listing.github && JSON.stringify(links) === JSON.stringify(listing.links);

  async function save() {
    setBusy(true);
    try {
      // Prices alone: priceCalls writes only the prices that changed (BMC-89). Repo or links too: every record.
      const changed = { askPriceUsd: changedPrice(askPrice, listing.askPrice), packPriceUsd: changedPrice(packPrice, listing.packPrice), chatsPriceUsd: changedPrice(chatsPrice, listing.chatsPrice) };
      if (onlyPrices && Object.values(changed).every((usd) => usd === undefined)) {
        onDone(`Nothing to change: ${listing.listing} already has these prices.`, false);
        return;
      }
      const chain = await sepoliaChain(await walletAccount());
      const calls = onlyPrices
        ? await priceCalls(listing.listing, changed, { client: chain.client })
        : (await listingRecordCalls(input, { client: chain.client, wallet: chain.account })).calls;
      await sendEnsCalls(chain, calls);
      onDone(`${listing.listing}'s records are updated.`, true);
    } catch (error) {
      onDone(error instanceof Error ? error.message : "The ENS write failed.", false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.editor}>
      <div className={styles.editorPrices}>
        {([["Ask", askPrice, setAskPrice], ["Pack", packPrice, setPackPrice], ["Chats", chatsPrice, setChatsPrice]] as const).map(([name, value, set]) => (
          <label key={name}><span>{name} · USD</span><input className={styles.input} inputMode="decimal" value={value} placeholder="not for sale" onChange={(event) => set(event.target.value.trim())} /></label>
        ))}
      </div>
      <label><span><PartnerLogo name="github" size={12} decorative /> GitHub repo</span><input className={styles.input} value={github} placeholder="owner/repo" onChange={(event) => setGithub(event.target.value)} /></label>
      <label><span>Links · one per line, Label = https://…</span><textarea className={styles.input} rows={3} value={linksText} onChange={(event) => setLinksText(event.target.value)} /></label>
      <div className={styles.editorActions}>
        <button type="button" className={styles.buttonPrimary} disabled={busy || Boolean(problem)} onClick={() => void save()}>{busy ? "Waiting for MetaMask…" : "Save to ENS"}</button>
        <span className={problem ? styles.errorText : styles.muted}>{problem ?? (onlyPrices ? "Rewrites the three price records in one Sepolia transaction. An empty price means not for sale." : "Rewrites this listing's records in one Sepolia transaction.")}</span>
      </div>
    </div>
  );
}

export default function MyListings({ seller, device }: { seller: string; device: BrowserDevice }) {
  const [editing, setEditing] = useState("");
  const [withdrawn, setWithdrawn] = useState("");
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [drafts, setDrafts] = useState<{ listings: ListingDraft[]; chats: DraftChat[] }>({ listings: [], chats: [] });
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
    void loadDrafts().then((saved) => { if (active) setDrafts(saved); }).catch(() => undefined);
    return () => { active = false; };
  }, [load, refreshKey]);

  async function withdrawListing(listing: string, chat?: DraftChat) {
    const what = chat ? `the full chat “${chat.title}” from ${listing}` : listing;
    if (!window.confirm(`Withdraw ${what}? Nobody can buy it or download it again, including earlier buyers. Sales history stays.`)) return;
    try {
      await withdraw(device, { seller, listing, chat: chat?.chatHash });
      setMessage({ text: `Withdrew ${what}.${chat ? "" : " Its ENS records stay until you clear them."}`, ok: true });
      if (!chat) setWithdrawn(listing);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setMessage({ text: errorText(error), ok: false });
    }
  }

  /** "Also clear the ENS records" after a withdraw: BMC-60's clearListingCalls, one MetaMask transaction. */
  async function clearRecords(listing: string) {
    try {
      const chain = await sepoliaChain(await walletAccount());
      await sendEnsCalls(chain, await clearListingCalls(listing, { client: chain.client }));
      setMessage({ text: `${listing}'s ENS records are cleared.`, ok: true });
      setWithdrawn("");
    } catch (error) {
      setMessage({ text: errorText(error), ok: false });
    }
  }

  const unpublished = drafts.listings.filter((draft) => !listings.some((l) => l.listing === `${draft.label}.${seller}`));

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
              <thead><tr><th>Listing</th><th>Status</th><th>Ask</th><th>Pack</th><th>Chats</th><th>Sales</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {listings.map((listing) => (
                  <Fragment key={listing.listing}>
                  <tr>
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
                    <td className={styles.rowActions}>
                      <button type="button" className={styles.buttonQuiet} onClick={() => setEditing(editing === listing.listing ? "" : listing.listing)}>{editing === listing.listing ? "Close" : "Change price"}</button>
                      <button type="button" className={styles.buttonQuiet} onClick={() => void withdrawListing(listing.listing)}>Withdraw</button>
                    </td>
                  </tr>
                  {editing === listing.listing ? (
                    <tr className={styles.editorRow}><td colSpan={7}>
                      <ListingEditor listing={listing} seller={seller} onDone={(text, ok) => { setMessage({ text, ok }); if (ok) { setEditing(""); setRefreshKey((key) => key + 1); } }} />
                      {drafts.chats.filter((chat) => chat.fullChat && `${chat.listing}.${seller}` === listing.listing).map((chat) => (
                        <p key={chat.chatHash} className={styles.priceNote}>Full chat “{chat.title}” <button type="button" className={styles.buttonQuiet} onClick={() => void withdrawListing(listing.listing, chat)}>Withdraw this chat</button></p>
                      ))}
                    </td></tr>
                  ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
            <p className={styles.priceNote}>Prices are read live from ENS. An empty price means that product isn&apos;t for sale.</p>
            {listings.some((l) => l.records === "missing") ? <p className={styles.priceNote}>“Published · not priced” means publishing worked but the ENS records are missing. Change price writes them.</p> : null}
          </div>
        ) : (
          <EmptyState title="No published listings yet" description="Import chats into a listing above, review it and publish. It shows up here." />
        )}
        {message ? <p className={message.ok ? styles.successText : styles.errorText} role={message.ok ? "status" : "alert"}>{message.text}</p> : null}
        {withdrawn ? <button type="button" className={styles.buttonSecondary} onClick={() => void clearRecords(withdrawn)}>Also clear the ENS records of {withdrawn}</button> : null}
        {unpublished.length ? (
          <ul className={styles.draftList} aria-label="Drafts in this browser">
            {unpublished.map((draft) => (
              <li key={draft.label}>
                <span className={styles.statusUnavailable}>NOT PUBLISHED</span>
                <b>{draft.title}</b> <span className={styles.listingName}>{draft.label}.{seller}</span>
                <a href="#sell">Continue in Sell</a>
              </li>
            ))}
          </ul>
        ) : null}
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
