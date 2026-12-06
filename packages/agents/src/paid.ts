import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { DOWNLOAD_HEADERS, SIGNATURE_MAX_AGE_SECONDS, SIGNED_TYPES, SIGNING_DOMAIN, type OpenAiClientOptions } from "@buymychat/vault";
import {
  FacilitatorResponseError,
  HTTPFacilitatorClient,
  x402HTTPResourceServer,
  x402ResourceServer,
  type HTTPAdapter,
  type HTTPRequestContext,
  type HTTPResponseInstructions,
} from "@x402/core/server";
import { HBAR_ASSET_ID, HEDERA_TESTNET_CAIP2, HEDERA_TESTNET_MIRROR_NODE_URL } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { getAddress, isAddress, isHex, recoverTypedDataAddress, type Address } from "viem";
import { normalize } from "viem/ens";
import type { Sql } from "./db.ts";
import { HttpError, sepoliaClient, type EnsReader } from "./auth.ts";
import { approvedOwner } from "./devices.ts";
import { notPublished } from "./free.ts";
import { askListing, chatsListing, MAX_QUESTION_CHARS, packListing } from "./knowledge.ts";
import { respond, type HandlerResult } from "./publish.ts";
import { hasBought, recordSale, type SaleKind } from "./sales.ts";
import { RECORD_KEYS } from "@buymychat/wallet/ens-records";
import { isFreeName } from "./names.ts";
import { findListing, getChatsDatasheet } from "./store.ts";

// The paid routes, POST /api/l/<name>/ask and GET /api/l/<name>/pack (BMC-48, Agent context 7.4). Imported as
// @buymychat/agents/paid, so free routes never load the Hedera SDK. Price and payTo come from the listing's ENS
// records, and the buyer pays the seller directly through Blocky402: we hold no key and no money.
// x402 settings as Tyra proved them in PR #6 (BMC-11): HBAR 0.0.0 with an explicit AssetAmount, Blocky402 on testnet.
// shortcut: Hedera testnet only, like the pockets; add mainnet once BMC-33 decides it.

/** The listing's ENS text records a sale reads (7.8). */
export const LISTING_KEYS = {
  askPrice: RECORD_KEYS.askPrice,
  /** The old name of ask_price, read when ask_price is missing, so a listing stays on sale while BMC-60 switches it. */
  price: "eth.buymychat.price",
  packPrice: RECORD_KEYS.packPrice,
  chatsPrice: RECORD_KEYS.chatsPrice,
  /** The old per-listing payout account, read only while the seller's name has no ETH address (BMC-60). */
  payTo: "eth.buymychat.hedera_account",
  synthetic: RECORD_KEYS.synthetic,
} as const;

export type ListingRecords = Record<keyof typeof LISTING_KEYS, string | null> & {
  /** The ETH address of the name the sale pays (payeeOf), or null when it has none. */
  payee?: string | null;
};
export type ListingReader = (listing: string) => Promise<ListingRecords>;

/**
 * The name a sale pays (Kunal, Dec 6): a listing pays its seller's name, <label>.<seller>'s parent. A user's own name,
 * such as the broker's, pays itself. Expects a normalized name.
 */
export const payeeOf = (name: string): string => (isFreeName(name) ? name : name.slice(name.indexOf(".") + 1));

// shortcut: a changed price, payout record or address takes up to a minute to apply here.
export function ensListingReader(client: EnsReader = sepoliaClient(), ttlMs = 60_000): ListingReader {
  const cache = new Map<string, { records: ListingRecords; until: number }>();
  return async (listing) => {
    const hit = cache.get(listing);
    if (hit && hit.until > Date.now()) return hit.records;
    const name = normalize(listing);
    const [entries, payee] = await Promise.all([
      Promise.all(Object.entries(LISTING_KEYS).map(async ([field, key]) => [field, (await client.getEnsText({ name, key })) || null])),
      client.getEnsAddress({ name: normalize(payeeOf(name)) }),
    ]);
    const records = { ...(Object.fromEntries(entries) as ListingRecords), payee };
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

/** The mirror node's `evm_address` for an account. A plain account's is its long-zero address, which is no device. */
export function mirrorAccountAlias(fetchFn: typeof fetch = fetch): AccountAlias {
  return async (account) => {
    const response = await fetchFn(`${HEDERA_TESTNET_MIRROR_NODE_URL}/api/v1/accounts/${account}`, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`mirror account HTTP ${response.status}`);
    const { evm_address: alias } = (await response.json()) as { evm_address?: string };
    return alias && isAddress(alias) ? getAddress(alias) : null;
  };
}

/**
 * The wallet that approved the device whose pocket paid, lowercase, or null: a plain x402 buyer has no device. A
 * failed lookup also gives null, because the buyer has paid and the reply must still go out.
 */
async function buyerWalletOf(sql: Sql, payer: string | undefined, accountAlias: AccountAlias | undefined): Promise<string | null> {
  if (!accountAlias || !payer || !/^0\.0\.\d+$/.test(payer)) return null;
  try {
    const device = await accountAlias(payer);
    if (!device) return null;
    // Not revoked is enough: a pocket still pays after its 30-day approval lapses, and the purchase is still the wallet's.
    const [row] = await sql.query("SELECT owner FROM devices WHERE device = $1 AND revoked_at IS NULL", [device.toLowerCase()]);
    return row ? String(row.owner) : null;
  } catch (error) {
    console.error(`buyer wallet lookup failed payer=${payer}:`, error instanceof Error ? error.message : "unknown error");
    return null;
  }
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

export type Product = "ask" | "pack" | "chats";

/** What one paid request costs and who gets paid. */
export type Offer = {
  listing: string;
  product: Product;
  payTo: string;
  /** Tinybars. */
  amount: string;
  priceUsd: string;
  synthetic: boolean;
  question?: string;
};

/** A Hedera account's EVM alias. A pocket's alias is its device's address (Agent context 7.15). */
export type AccountAlias = (account: string) => Promise<Address | null>;

export type PaidDeps = {
  sql: Sql;
  records: ListingReader;
  rate: () => Promise<HbarRate>;
  seller: x402ResourceServer;
  openAi?: OpenAiClientOptions;
  /** Finds the paying pocket's device, so a sale records the buyer's wallet (BMC-76). Without it, none is recorded. */
  accountAlias?: AccountAlias;
  /** brokerAskKey(): Asks are sold only through the broker (BMC-92). Null or missing sells no Ask at all. */
  brokerKey?: string | null;
};

/** The header the broker sends to a listing's Ask route (BMC-92). */
export const BROKER_HEADER = "BuyMyChat-Broker";

/**
 * The key that proves an Ask request comes from our broker (BMC-92). It's derived from the broker's own server secret,
 * so there's no extra setting, and it never leaves the server. Null when the broker's key isn't set.
 */
export function brokerAskKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const key = env.BROKER_PRIVATE_KEY?.trim();
  return key ? createHmac("sha256", key).update("buymychat:broker-ask").digest("hex") : null;
}

function fromBroker(request: Request, key: string | null | undefined): boolean {
  const sent = Buffer.from(request.headers.get(BROKER_HEADER) ?? "");
  return Boolean(key) && sent.length === Buffer.byteLength(key!) && timingSafeEqual(sent, Buffer.from(key!));
}

/** What anyone but the broker gets from a listing's Ask route: the way to ask instead, before any 402. */
export const ASK_THROUGH_BROKER =
  "Asks are sold through the broker: POST /api/broker/ask with { question } (or ask in the MCP or CLI without a listing). It buys answers from the best listings and pays their sellers. This listing's Pack and Chats are sold here directly.";

/**
 * Free checks, before anyone is asked to pay: a bad question, an unpublished listing or a missing ENS record gets
 * its error now, not after the buyer has signed a payment. The 200 body is the Offer.
 */
export function quote(name: string, product: Product, body: unknown, deps: Omit<PaidDeps, "seller">): Promise<HandlerResult> {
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
    if (!listing) throw await notPublished(deps.sql, name);
    if (product === "chats" && !(await getChatsDatasheet(deps.sql, listing.listing))) {
      throw new HttpError(404, `${listing.listing} doesn't sell Chats`);
    }
    const offer = await offerFor(listing.listing, product, deps);
    return { ...offer, synthetic: listing.synthetic || offer.synthetic, ...(question ? { question } : {}) } satisfies Offer;
  });
}

const PRICE_KEYS = { ask: "askPrice", pack: "packPrice", chats: "chatsPrice" } as const;
const PRODUCT_NAMES = { ask: "Asks", pack: "a Pack", chats: "Chats" } as const;

/** Price and payTo from a name's ENS records, at Hedera's rate. Listings and the broker (BMC-15) both sell this way. */
export async function offerFor(name: string, product: Product, deps: Pick<PaidDeps, "records" | "rate">): Promise<Offer> {
  let records: ListingRecords;
  let rate: HbarRate;
  try {
    [records, rate] = await Promise.all([deps.records(name), deps.rate()]);
  } catch (error) {
    console.error(`quote/${product} lookup failed listing=${name}:`, error instanceof Error ? error.message : "unknown error");
    throw new HttpError(503, "Can't read ENS records or the HBAR rate right now. Try again shortly.");
  }
  const priceKey = PRICE_KEYS[product];
  const priceUsd = (records[priceKey] ?? (product === "ask" ? records.price : null))?.trim() ?? "";
  // A missing price means the seller doesn't sell this product (Agent context 7.8); a broken one is our problem.
  if (!priceUsd) throw new HttpError(404, `${name} doesn't sell ${PRODUCT_NAMES[product]}`);
  // Every sale pays the ETH address of the seller's name, which BMC-59 locks to their wallet. Blocky402 takes an EVM
  // payTo as the account's alias (scripts/check-blocky402-payto.ts).
  // shortcut: while a name has no address, the old hedera_account record still pays; drop it once a live sale has
  // paid a seller's name (BMC-60).
  const legacy = records.payTo?.trim() ?? "";
  const payTo = records.payee?.trim() || (/^0\.0\.\d+$/.test(legacy) ? legacy : "");
  if (!payTo) throw new HttpError(503, `${name} can't be paid: ${payeeOf(name)} has no ETH address in ENS`);
  const amount = usdToTinybars(priceUsd, rate);
  if (amount === null) throw new HttpError(503, `${name} has no valid USD price in its ENS record ${LISTING_KEYS[priceKey]}`);
  return {
    listing: name,
    product,
    payTo,
    amount: amount.toString(),
    priceUsd,
    synthetic: records.synthetic?.trim().toLowerCase() === "true",
  };
}

/** Blocky402, the Hedera facilitator (Agent context 8). One per server instance. */
export function blocky402(url = process.env.X402_FACILITATOR_URL || "https://api.testnet.blocky402.com"): x402ResourceServer {
  return new x402ResourceServer(new HTTPFacilitatorClient({ url })).register(HEDERA_TESTNET_CAIP2, new ExactHederaScheme());
}

// Asks the facilitator once per instance what it supports, which fills in Blocky402's fee-payer account.
const ready = new WeakMap<x402ResourceServer, Promise<void>>();
function initialized(seller: x402ResourceServer): Promise<void> {
  let promise = ready.get(seller);
  if (!promise) {
    promise = seller.initialize();
    promise.catch(() => ready.delete(seller)); // try again on the next request
    ready.set(seller, promise);
  }
  return promise;
}

// One payment buys one reply. Parallel requests with the same signed payment would all pass the check before any
// settles, and each would cost us a model call. A payment is held while a request uses it and kept once sold;
// Hedera transactions expire within 3 minutes, so that's how long. An unsold request lets go, so the buyer can retry.
// shortcut: held per server instance; replays that land on different instances can each still run once.
const PAYMENT_LIFETIME_MS = 180_000;
const paymentsInUse = new Map<string, number>();
function claimPayment(payment: string): boolean {
  const now = Date.now();
  for (const [key, until] of paymentsInUse) {
    if (until > now) break; // insertion order is expiry order
    paymentsInUse.delete(key);
  }
  if (paymentsInUse.has(payment)) return false;
  paymentsInUse.set(payment, now + PAYMENT_LIFETIME_MS);
  return true;
}

function toResponse(instructions: HTTPResponseInstructions): Response {
  const body = instructions.isHtml || typeof instructions.body === "string" ? String(instructions.body ?? "") : JSON.stringify(instructions.body ?? {});
  return new Response(body, {
    status: instructions.status,
    headers: { "Content-Type": instructions.isHtml ? "text/html" : "application/json", ...instructions.headers },
  });
}

/** The buyer's settled payment, passed to `deliver` when the sale collects upfront. */
export type Paid = { transaction: string; payer?: string };

/**
 * Charges for one request through x402, then delivers. The payment is verified before `deliver` runs and settled
 * only after it succeeds, and the body goes out only once settled: no payment, no node bodies, and a failed answer
 * costs the buyer nothing. With `upfront`, x402's upfront flow settles before `deliver` instead, for work that costs
 * real money (the broker's Asks): a replayed or drained payment then fails before anything is spent.
 * Each settled sale is recorded in `sales` (BMC-61) as `kind`, the offer's product unless given, with the buyer's
 * wallet when a connected device paid (BMC-76).
 */
export async function sell(
  request: Request,
  offer: Offer,
  deliver: (paid?: Paid) => Promise<HandlerResult>,
  { sql, seller, accountAlias }: Pick<PaidDeps, "sql" | "seller" | "accountAlias">,
  options: { upfront?: boolean; kind?: SaleKind; extra?: Record<string, unknown> } = {},
): Promise<Response> {
  const url = new URL(request.url);
  const header = (name: string) => request.headers.get(name) ?? undefined;
  const adapter: HTTPAdapter = {
    getHeader: header,
    getMethod: () => request.method,
    getPath: () => url.pathname,
    getUrl: () => request.url,
    getAcceptHeader: () => header("accept") ?? "",
    getUserAgent: () => header("user-agent") ?? "",
  };
  // x402 v2 only: core's server reads PAYMENT-SIGNATURE, never v1's X-PAYMENT.
  const payment = header("payment-signature");
  const context: HTTPRequestContext = { adapter, path: url.pathname, method: request.method, paymentHeader: payment };
  const http = new x402HTTPResourceServer(seller, {
    accepts: {
      scheme: "exact",
      network: HEDERA_TESTNET_CAIP2,
      payTo: offer.payTo,
      price: { asset: HBAR_ASSET_ID, amount: offer.amount },
      maxTimeoutSeconds: 120,
      // extra carries what the buyer's client checks before it pays, such as the broker's Asks (BMC-93).
      ...(options.upfront || options.extra ? { extra: { ...(options.upfront ? { paymentFlow: "upfront" } : {}), ...options.extra } } : {}),
    },
    description: `${{ ask: "One answer", pack: "The Pack", chats: "The Chats" }[offer.product]} from ${offer.listing} ($${offer.priceUsd})`,
    mimeType: "application/json",
  });
  try {
    await initialized(seller);
  } catch (error) {
    console.error(`sell/${offer.product} facilitator unreachable:`, error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Blocky402, the payment service, is unreachable. Try again shortly." }, { status: 503 });
  }
  let claimed = false;
  let sold = false;
  try {
    const result = await http.processHTTPRequest(context);
    if (result.type === "payment-error") return toResponse(result.response);
    if (result.type !== "payment-verified") throw new Error("x402 let a paid route through without payment");
    if (!claimPayment(payment ?? "")) {
      return Response.json({ error: "This payment is already in use or spent. Sign a new one." }, { status: 409 });
    }
    claimed = true;

    const delivered = await deliver(result.beforeHandlerSettlement?.result);
    if (delivered.status !== 200) {
      await result.cancellationDispatcher.cancel({ reason: "handler_failed", responseStatus: delivered.status });
      return Response.json(delivered.body, { status: delivered.status });
    }
    const body = Buffer.from(JSON.stringify(delivered.body));
    const settled = await http.processSettlement(
      result.paymentPayload,
      result.paymentRequirements,
      result.declaredExtensions,
      { request: context, responseBody: body },
      undefined,
      result.beforeHandlerSettlement,
    );
    if (!settled.success) return toResponse(settled.response);
    sold = true;
    const sale = {
      listing: offer.listing,
      kind: options.kind ?? offer.product,
      amount: settled.amount ?? result.paymentRequirements.amount,
      asset: result.paymentRequirements.asset,
      payerAccount: settled.payer ?? null,
      payTo: offer.payTo,
      txId: settled.transaction,
      buyerWallet: await buyerWalletOf(sql, settled.payer, accountAlias),
    };
    console.log(`sold ${sale.kind} listing=${sale.listing} payTo=${sale.payTo} tinybars=${sale.amount} tx=${sale.txId}`);
    // The buyer has paid, so the reply goes out even if the index write fails; the sale is still on HashScan.
    await recordSale(sql, sale).catch((error) => console.error(`sales write failed tx=${sale.txId}:`, error instanceof Error ? error.message : "unknown error"));
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json", ...settled.headers } });
  } catch (error) {
    console.error(`sell/${offer.product} failed listing=${offer.listing}:`, error instanceof Error ? error.message : "unknown error");
    const status = error instanceof FacilitatorResponseError ? 502 : 500;
    return Response.json({ error: "The payment could not be processed. Check HashScan before paying again." }, { status });
  } finally {
    if (claimed && !sold) paymentsInUse.delete(payment ?? "");
  }
}

/**
 * The wallet of the connected device that signed this download (DOWNLOAD_HEADERS, signDownload in @buymychat/vault),
 * or null: no signature, a bad or old one, or a device that's disconnected or was never connected.
 */
async function downloadWallet(request: Request, listing: string, product: Product, sql: Sql): Promise<string | null> {
  const signature = request.headers.get(DOWNLOAD_HEADERS.signature);
  const signedAt = Number(request.headers.get(DOWNLOAD_HEADERS.signedAt));
  if (!isHex(signature) || !Number.isSafeInteger(signedAt)) return null;
  const age = Math.floor(Date.now() / 1000) - signedAt;
  if (age > SIGNATURE_MAX_AGE_SECONDS || age < -60) return null;
  const device = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Download",
    message: { listing, product, signedAt: BigInt(signedAt) },
    signature,
  }).catch(() => null);
  return device ? ((await approvedOwner(sql, device))?.toLowerCase() ?? null) : null;
}

/**
 * Download again (BMC-76, Agent context 7.4): any connected device of a wallet that bought this Pack or these Chats gets them free, at
 * the seller's current version. A withdrawn listing is gone, for earlier buyers too (BMC-80). Null means "sell it
 * as usual", so a signature that doesn't check out gets the normal 402.
 */
async function downloadAgain(request: Request, listing: string, product: Product, deps: PaidDeps): Promise<Response | null> {
  try {
    const wallet = await downloadWallet(request, listing, product, deps.sql);
    if (!wallet || !(await hasBought(deps.sql, wallet, listing, product))) return null;
  } catch (error) {
    console.error(`${product} again check failed listing=${listing}:`, error instanceof Error ? error.message : "unknown error");
    return null;
  }
  const result = await respond(`${product} again`, async () => {
    const found = await findListing(deps.sql, listing);
    if (!found) throw await notPublished(deps.sql, listing);
    // The ENS flag counts too, as in a sale; the store's flag stands alone if ENS is unreachable.
    const records = await deps.records(listing).catch(() => null);
    const synthetic = found.synthetic || records?.synthetic?.trim().toLowerCase() === "true";
    return product === "chats" ? chatsListing(deps.sql, listing, { synthetic }) : packListing(deps.sql, listing, { synthetic });
  });
  return Response.json(result.body, { status: result.status });
}

/** The whole paid route: free checks, then the 402 or the verified sale. A Pack or Chats bought before come free. */
export async function handlePaid(request: Request, name: string, product: Product, deps: PaidDeps): Promise<Response> {
  // Only the broker buys Asks (BMC-92), so nobody else is ever offered a 402 for one.
  if (product === "ask" && !fromBroker(request, deps.brokerKey)) return Response.json({ error: ASK_THROUGH_BROKER }, { status: 403 });
  // Asks are never served again: each Ask is a new question.
  if (product !== "ask") {
    const again = await downloadAgain(request, name.toLowerCase(), product, deps);
    if (again) return again;
  }
  const body = product === "ask" ? await request.json().catch(() => null) : null;
  const quoted = await quote(name, product, body, deps);
  if (quoted.status !== 200) return Response.json(quoted.body, { status: quoted.status });
  const offer = quoted.body as Offer;
  const deliver = () =>
    respond(offer.product, () =>
      offer.product === "ask"
        ? askListing(deps.sql, offer.listing, offer.question!, { synthetic: offer.synthetic, ...(deps.openAi ? { openAi: deps.openAi } : {}) })
        : offer.product === "pack"
          ? packListing(deps.sql, offer.listing, offer)
          : chatsListing(deps.sql, offer.listing, offer),
    );
  return sell(request, offer, deliver, deps);
}
