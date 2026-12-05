import "server-only";
import type { OpenAiClientOptions } from "@buymychat/vault";
import { HEDERA_TESTNET_MIRROR_NODE_URL } from "@x402/hedera";
import { normalize } from "viem/ens";
import type { Sql } from "./db.ts";
import { HttpError, sepoliaClient, type EnsReader } from "./auth.ts";
import { MAX_QUESTION_CHARS } from "./knowledge.ts";
import { respond, type HandlerResult } from "./publish.ts";
import { findListing } from "./store.ts";

// The paid routes, POST /api/l/<name>/ask and GET /api/l/<name>/pack (BMC-48, Agent context 7.4). Imported as
// @buymychat/agents/paid, so free routes never load the Hedera SDK. Price and payTo come from the listing's ENS
// records, and the buyer pays the creator directly through Blocky402: we hold no key and no money.
// x402 settings as Tyra proved them in PR #6 (BMC-11): HBAR 0.0.0 with an explicit AssetAmount, Blocky402 on testnet.
// shortcut: Hedera testnet only, like the pockets; add mainnet once BMC-33 decides it.

/** The listing's ENS text records a sale reads (7.8). Payouts use the record PR #7 (BMC-16) seeds. */
export const LISTING_KEYS = {
  price: "eth.buymychat.price",
  packPrice: "eth.buymychat.pack_price",
  payTo: "eth.buymychat.hedera_account",
  synthetic: "eth.buymychat.synthetic",
  parent: "eth.buymychat.parent",
} as const;

export type ListingRecords = Record<keyof typeof LISTING_KEYS, string | null>;
export type ListingReader = (listing: string) => Promise<ListingRecords>;

// shortcut: a changed price or payout record takes up to a minute to apply here.
export function ensListingReader(client: EnsReader = sepoliaClient(), ttlMs = 60_000): ListingReader {
  const cache = new Map<string, { records: ListingRecords; until: number }>();
  return async (listing) => {
    const hit = cache.get(listing);
    if (hit && hit.until > Date.now()) return hit.records;
    const name = normalize(listing);
    const entries = await Promise.all(
      Object.entries(LISTING_KEYS).map(async ([field, key]) => [field, (await client.getEnsText({ name, key })) || null]),
    );
    const records = Object.fromEntries(entries) as ListingRecords;
    if (cache.size >= 1_000) cache.clear(); // bounded memory per server instance
    cache.set(listing, { records, until: Date.now() + ttlMs });
    return records;
  };
}

/** Hedera's own USD rate: `cents` US cents buy `hbars` HBAR. */
export type HbarRate = { cents: number; hbars: number };

/**
 * The rate from Hedera's mirror node. It changes once an hour, so it's kept until it expires: the 402 and the paid
 * retry then ask the same amount, and the buyer's signed payment still matches.
 * shortcut: a buyer who gets the 402 just before the hourly change and pays just after it gets a second 402 (and is
 * not charged); keep the previous rate for a grace minute if that shows up in practice.
 */
export function mirrorHbarRate(fetchFn: typeof fetch = fetch): () => Promise<HbarRate> {
  let cached: { rate: HbarRate; until: number } | undefined;
  return async () => {
    if (cached && cached.until > Date.now()) return cached.rate;
    const response = await fetchFn(`${HEDERA_TESTNET_MIRROR_NODE_URL}/api/v1/network/exchangerate`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`exchange rate HTTP ${response.status}`);
    const { current_rate: r } = (await response.json()) as { current_rate?: { cent_equivalent?: number; hbar_equivalent?: number; expiration_time?: number } };
    if (!r?.cent_equivalent || !r.hbar_equivalent) throw new Error("exchange rate missing");
    cached = { rate: { cents: r.cent_equivalent, hbars: r.hbar_equivalent }, until: Math.min((r.expiration_time ?? 0) * 1000, Date.now() + 3_600_000) };
    return cached.rate;
  };
}

/** A USD decimal string (an ENS price) in tinybars, rounded up. Null unless it's a positive decimal. */
export function usdToTinybars(usd: string, rate: HbarRate): bigint | null {
  const match = /^(\d{1,9})(?:\.(\d{1,8}))?$/.exec(usd.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  // usd × 100 cents × (hbars / cents) × 10^8 tinybars, in integers
  const numerator = BigInt(match[1]! + fraction) * 100n * BigInt(rate.hbars) * 100_000_000n;
  const denominator = 10n ** BigInt(fraction.length) * BigInt(rate.cents);
  const tinybars = (numerator + denominator - 1n) / denominator;
  return tinybars > 0n ? tinybars : null;
}

export type Product = "ask" | "pack";

/** What one paid request costs and who gets paid. */
export type Offer = {
  listing: string;
  product: Product;
  payTo: string;
  /** Tinybars. */
  amount: string;
  priceUsd: string;
  synthetic: boolean;
  parent: string | null;
  question?: string;
};

export type PaidDeps = {
  sql: Sql;
  records: ListingReader;
  rate: () => Promise<HbarRate>;
  openAi?: OpenAiClientOptions;
};

/**
 * Free checks, before anyone is asked to pay: a bad question, an unpublished listing or a missing ENS record gets
 * its error now, not after the buyer has signed a payment. The 200 body is the Offer.
 */
export function quote(name: string, product: Product, body: unknown, deps: PaidDeps): Promise<HandlerResult> {
  return respond(`quote/${product}`, async () => {
    let question: string | undefined;
    if (product === "ask") {
      const raw = body && typeof body === "object" ? (body as { question?: unknown }).question : undefined;
      question = typeof raw === "string" ? raw.trim() : "";
      if (!question) throw new HttpError(400, "Send JSON with a question string");
      if (question.length > MAX_QUESTION_CHARS) throw new HttpError(413, `A question may be at most ${MAX_QUESTION_CHARS} characters`);
      if (!deps.openAi?.apiKey) throw new HttpError(503, "Answers are switched off on this server.");
    }
    const listing = await findListing(deps.sql, name.toLowerCase());
    if (!listing) throw new HttpError(404, `${name} is not published`);
    let records: ListingRecords;
    let rate: HbarRate;
    try {
      [records, rate] = await Promise.all([deps.records(listing.listing), deps.rate()]);
    } catch (error) {
      console.error(`quote/${product} lookup failed listing=${listing.listing}:`, error instanceof Error ? error.message : "unknown error");
      throw new HttpError(503, "Can't read the listing's ENS records or the HBAR rate right now. Try again shortly.");
    }
    const payTo = records.payTo?.trim() ?? "";
    if (!/^0\.0\.\d+$/.test(payTo)) {
      throw new HttpError(503, `${listing.listing} has no Hedera payout account in its ENS record ${LISTING_KEYS.payTo}`);
    }
    const priceKey = product === "ask" ? "price" : "packPrice";
    const priceUsd = records[priceKey]?.trim() ?? "";
    const amount = usdToTinybars(priceUsd, rate);
    if (amount === null) throw new HttpError(503, `${listing.listing} has no valid USD price in its ENS record ${LISTING_KEYS[priceKey]}`);
    const offer: Offer = {
      listing: listing.listing,
      product,
      payTo,
      amount: amount.toString(),
      priceUsd,
      synthetic: listing.synthetic || records.synthetic?.trim().toLowerCase() === "true",
      parent: records.parent,
      ...(question ? { question } : {}),
    };
    return offer;
  });
}
