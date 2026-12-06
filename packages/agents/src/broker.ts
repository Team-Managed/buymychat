import "server-only";
import { callOpenAiJson } from "@buymychat/vault";
import type { DeviceFile } from "@buymychat/wallet/device";
import { accountOf, deviceClient } from "@buymychat/wallet/pocket";
import { createPayment, HBAR_ASSET, refundPayment, X402_NETWORK } from "@buymychat/wallet/x402";
import { TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentRequirements, ResourceInfo } from "@x402/core/types";
import { isAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { HttpError } from "./auth.ts";
import type { Sql } from "./db.ts";
import { ANSWER_MODEL, ANSWER_SCHEMA, MAX_QUESTION_CHARS } from "./knowledge.ts";
import { hbar, recordEntries, REFUND_NOTE, submitPending, type LedgerEntry } from "./ledger.ts";
import { BROKER_HEADER, offerFor, sell, usdToTinybars, type Offer, type Paid, type PaidDeps } from "./paid.ts";
import { respond } from "./publish.ts";
import { rankListings } from "./store.ts";

// The broker (BMC-15, Agent context 7.5), the agent we submit for Hedera's Most Profitable Agent prize. A buyer pays it
// through x402 for one question. It ranks the published listings by title, buys one answer from each of the best
// from its own Hedera account, merges them into one cited answer and keeps the difference. It buys over HTTP from
// /api/l/<name>/ask over x402 with its broker key (BMC-92: only the broker may), so every ask is a real payment on Hedera.
// Imported as @buymychat/agents/broker, so free routes never load the Hedera SDK.

/** The broker's ENS name. Its eth.buymychat.price is what a buyer pays; its ETH address must be the broker's own account. */
export const BROKER_ENS = "broker.buymychat.eth";
export const MAX_ASKS = 3;
/** How many title matches get priced, so listings that can't sell yet don't crowd out ones that can. */
const MAX_CANDIDATES = 10;
/** What the broker spends on asks, as a share of what the buyer pays, so every answer keeps a 30% margin (BMC-93). */
export const SPEND_PERCENT = 70n;
/** ANSWER_MODEL (gpt-6-luna) per token, for the off-chain cost line (7.11). The broker merges with the same model. */
const MODEL_USD_PER_TOKEN = { input: 0.1 / 1e6, output: 0.5 / 1e6 };
/** Pricing an Ask is quick; buying one is bounded by the listing route's own 60 s; a slow merge falls back to the asks. */
const PRICE_TIMEOUT_MS = 15_000;
const BUY_TIMEOUT_MS = 60_000;
const MERGE_TIMEOUT_MS = 20_000;

const MERGE_SYSTEM = `You merge the answers that listings sold about one question into a single answer.
- Use only what the answers say. Never add outside knowledge, and never invent APIs, file paths or results.
- Keep each citation exactly as written, [node:<id>], next to the fact it supports.
- If the answers disagree, say so. If none of them covers the question, say that in one sentence.
- Stay under about 300 words.`;

export type BrokerDeps = PaidDeps & {
  /** The broker's own Hedera account, in the shape the wallet's x402 client pays from. Null when it isn't set. */
  payer: DeviceFile | null;
  fetchFn?: typeof fetch;
  /** Tests stand in for the Hedera transfer. */
  refund?: typeof refundPayment;
};

/** The broker's account and key, from server env only (Vercel, never a laptop). */
export function brokerPayer(env: NodeJS.ProcessEnv = process.env): DeviceFile | null {
  const pocket = env.BROKER_ACCOUNT_ID?.trim();
  const key = env.BROKER_PRIVATE_KEY?.trim();
  if (!pocket || !key) return null;
  const privateKey = (key.startsWith("0x") ? key : `0x${key}`) as Hex;
  return { privateKey, address: privateKeyToAccount(privateKey).address, createdAt: "", pocket };
}

// An EVM address's Hedera account never changes, so a match is kept for the instance's life.
const accountsByAddress = new Map<string, string>();

/** Does payTo land in this Hedera account? An EVM payTo is the account's alias, looked up on the mirror node. */
async function landsIn(payTo: string, account: string | undefined, fetchFn?: typeof fetch): Promise<boolean> {
  if (!account) return false;
  if (payTo === account) return true;
  if (!isAddress(payTo)) return false;
  const key = payTo.toLowerCase();
  if (!accountsByAddress.has(key)) {
    const found = await accountOf(key, fetchFn ? { fetchFn } : {}).catch(() => null);
    if (!found) return false;
    accountsByAddress.set(key, found.id);
  }
  return accountsByAddress.get(key) === account;
}

/**
 * Submits the books' new entries to the HCS ledger topic (HCS_LEDGER_TOPIC_ID), paid and signed by the broker (BMC-20).
 * The route runs it in after(), so the buyer never waits on Hedera. Neon stays the index; each row gets its sequence number.
 */
export async function publishLedger(sql: Sql, payer: DeviceFile, topicId: string): Promise<void> {
  const client = deviceClient(payer);
  try {
    await submitPending(sql, async (message) => {
      const response = await new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(message).execute(client);
      return String((await response.getReceipt(client)).topicSequenceNumber);
    });
  } catch (error) {
    console.error("broker HCS publish failed:", error instanceof Error ? error.message : "unknown error");
  } finally {
    client.close();
  }
}

type BoughtAsk = {
  listing: string;
  payTo: string;
  amount: bigint;
  txId: string;
  answer: string;
  citations: Array<{ nodeId: string; title: string }>;
  synthetic: boolean;
};

type Priced = { listing: string; url: string; accepted: PaymentRequirements; resource: ResourceInfo; priceUsd: string };

/** USD in units of 10^-8, so sums never drift the way floats do. Prices are checked decimals by the time they get here. */
const USD_UNITS = 100_000_000n;
const toUnits = (usd: string) => BigInt(usd.split(".")[0]!) * USD_UNITS + BigInt((usd.split(".")[1] ?? "").padEnd(8, "0").slice(0, 8));
const toUsd = (units: bigint) => `${units / USD_UNITS}${(units % USD_UNITS).toString().padStart(8, "0").replace(/0+$/, "").replace(/^(?=.)/, ".")}`;
const overShare = (value: bigint) => (value * 100n + SPEND_PERCENT - 1n) / SPEND_PERCENT;

/**
 * The broker's price for the Asks it picked (BMC-93): their cost over its 70% share, rounded up, and never under its
 * ENS price, the floor. In tinybars for the payment and in USD for the buyer and the spend cap; both sides compute it.
 */
export function brokerPrice(floor: { amount: bigint; priceUsd: string }, asks: Array<{ amount: bigint; priceUsd: string }>): { amount: bigint; priceUsd: string } {
  const amount = overShare(asks.reduce((sum, ask) => sum + ask.amount, 0n));
  const usd = overShare(asks.reduce((sum, ask) => sum + toUnits(ask.priceUsd), 0n));
  return amount > floor.amount ? { amount, priceUsd: toUsd(usd > toUnits(floor.priceUsd) ? usd : toUnits(floor.priceUsd)) } : floor;
}

// Listings sell Asks only to the broker (BMC-92), so every request to one carries the broker's key.
const postQuestion = (deps: BrokerDeps, url: string, question: string, timeoutMs: number, headers: Record<string, string> = {}) =>
  (deps.fetchFn ?? fetch)(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(deps.brokerKey ? { [BROKER_HEADER]: deps.brokerKey } : {}), ...headers },
    body: JSON.stringify({ question }),
    signal: AbortSignal.timeout(timeoutMs),
  });

/** Each listing's price, asked unpaid and free: its 402 carries the listing's ENS price and payTo at Hedera's rate. */
function priceAsks(origin: string, question: string, listings: string[], deps: BrokerDeps): Promise<Array<Priced | null>> {
  return Promise.all(
    listings.map(async (listing) => {
      const url = `${origin}/api/l/${encodeURIComponent(listing)}/ask`;
      try {
        const response = await postQuestion(deps, url, question, PRICE_TIMEOUT_MS);
        const header = response.headers.get("PAYMENT-REQUIRED");
        if (response.status !== 402 || !header) throw new Error(`HTTP ${response.status}`);
        const required = decodePaymentRequiredHeader(header);
        const accepted = required.accepts.find((a) => a.network === X402_NETWORK && a.asset === HBAR_ASSET);
        if (!accepted || !required.resource) throw new Error("no HBAR price");
        // The listing route states its ENS price in its description, "… ($0.01)"; the buyer's client checks it against ENS.
        const priceUsd = /\(\$(\d{1,9}(?:\.\d{1,8})?)\)$/.exec(required.resource.description ?? "")?.[1];
        if (!priceUsd) throw new Error("no USD price");
        return { listing, url, accepted, resource: required.resource, priceUsd };
      } catch (error) {
        console.error(`broker skipped listing=${listing}:`, error instanceof Error ? error.message : "unknown error");
        return null;
      }
    }),
  );
}

/**
 * Buys one answer from each picked listing. Each ask gets its own signed payment, because one payment buys one
 * reply (7.4). A listing that fails now isn't charged (its 503), and is left out.
 */
async function buyAsks(question: string, picked: Priced[], payer: DeviceFile, deps: BrokerDeps): Promise<BoughtAsk[]> {
  const bought = await Promise.all(
    picked.map(async ({ listing, url, accepted, resource }): Promise<BoughtAsk | null> => {
      try {
        const payment = await createPayment(payer, accepted, resource, deps.fetchFn ? { fetchFn: deps.fetchFn } : {});
        const response = await postQuestion(deps, url, question, BUY_TIMEOUT_MS, { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payment) });
        const settled = response.headers.get("PAYMENT-RESPONSE");
        if (response.status !== 200 || !settled) throw new Error(`HTTP ${response.status}`);
        // Settled, so it's a spend even if the body turns out unreadable.
        const txId = decodePaymentResponseHeader(settled).transaction;
        const reply = (await response.json().catch(() => ({}))) as { answer?: unknown; citations?: unknown; synthetic?: unknown };
        return {
          listing,
          payTo: accepted.payTo,
          amount: BigInt(accepted.amount),
          txId,
          answer: typeof reply.answer === "string" ? reply.answer.trim() : "",
          citations: Array.isArray(reply.citations) ? reply.citations : [],
          synthetic: reply.synthetic === true,
        };
      } catch (error) {
        // shortcut: a reply lost after the seller settled (its 500 or 502) isn't booked; HashScan still shows the transfer.
        console.error(`broker ask failed listing=${listing}:`, error instanceof Error ? error.message : "unknown error");
        return null;
      }
    }),
  );
  return bought.filter((ask) => ask !== null);
}

const timed = (fetchFn: typeof fetch, ms: number) => ((url, init) => fetchFn(url, { ...init, signal: AbortSignal.timeout(ms) })) as typeof fetch;

/** The asks' answers merged by the model, with its token use, or null if the model failed. */
async function merge(question: string, asks: BoughtAsk[], deps: BrokerDeps): Promise<{ text: string | null; tokens: { input: number; output: number } } | null> {
  let reply;
  try {
    reply = await callOpenAiJson(
      {
        name: "answer",
        schema: ANSWER_SCHEMA,
        system: MERGE_SYSTEM,
        user: JSON.stringify({ question, answers: asks.map((s) => ({ listing: s.listing, answer: s.answer })) }),
        maxTokens: 2_000,
      },
      { model: ANSWER_MODEL, ...deps.openAi, maxRetries: 0, fetchFn: timed(deps.openAi?.fetchFn ?? fetch, MERGE_TIMEOUT_MS) },
    );
  } catch (error) {
    // OpenAI's error text can name our organization, so only the status is logged. The question never is.
    console.error(`broker merge failed status=${/HTTP (\d{3})/.exec(error instanceof Error ? error.message : "")?.[1] ?? "network"}`);
    return null;
  }
  let text: unknown;
  try {
    text = reply.finishReason === "stop" && reply.content ? (JSON.parse(reply.content) as { answer?: unknown }).answer : undefined;
  } catch {
    text = undefined;
  }
  return { text: typeof text === "string" && text.trim() ? text.trim() : null, tokens: { input: reply.inputTokens, output: reply.outputTokens } };
}

/** POST /api/broker/ask (7.5): free checks, then the 402 or the paid answer. Every earn and spend is booked. */
export async function handleBrokerAsk(request: Request, deps: BrokerDeps): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { question?: unknown; maxAsks?: unknown } | null;
  // Free checks first, as on a listing's /ask: nobody is asked to pay for a question the broker can't take.
  const quoted = await respond("broker/quote", async () => {
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    if (!question) throw new HttpError(400, "Send JSON with a question string");
    if (question.length > MAX_QUESTION_CHARS) throw new HttpError(413, `A question may be at most ${MAX_QUESTION_CHARS} characters`);
    const maxAsks = body?.maxAsks ?? MAX_ASKS;
    if (typeof maxAsks !== "number" || !Number.isInteger(maxAsks) || maxAsks < 1 || maxAsks > MAX_ASKS) {
      throw new HttpError(400, `maxAsks must be a whole number from 1 to ${MAX_ASKS}`);
    }
    if (!deps.openAi?.apiKey || !deps.payer) throw new HttpError(503, "The broker is switched off on this server.");
    const listings = await rankListings(deps.sql, question, MAX_CANDIDATES);
    if (listings.length === 0) throw new HttpError(404, "No published listing matches this question. Try other words.");
    const offer = await offerFor(BROKER_ENS, "ask", deps);
    // It earns into the account it spends from, so both sides show on one HashScan page: its name's ETH address must
    // be that account's (BMC-60), like every seller's name.
    if (!(await landsIn(offer.payTo, deps.payer.pocket, deps.fetchFn))) {
      throw new HttpError(503, `${BROKER_ENS}'s ETH address isn't the broker's own account ${deps.payer.pocket}`);
    }
    return { offer, question, listings, maxAsks };
  });
  if (quoted.status !== 200) return Response.json(quoted.body, { status: quoted.status });
  const { offer: floor, question, listings, maxAsks } = quoted.body as { offer: Offer; question: string; listings: string[]; maxAsks: number };
  const payer = deps.payer!;

  // The price follows the Asks it buys (BMC-93): on every request, paid or not, price the matches and pick the best
  // ones, so the 402 carries the real price and a paid request rebuilds the same one (a changed price just gets a new
  // 402). Nobody pays when nothing can sell.
  const picked = (await priceAsks(new URL(request.url).origin, question, listings, deps)).filter((priced) => priced !== null).slice(0, maxAsks);
  if (picked.length === 0) {
    return Response.json({ error: "No listing can sell an answer right now. You were not charged; try again shortly." }, { status: 503 });
  }
  const quotedPrice = brokerPrice({ amount: BigInt(floor.amount), priceUsd: floor.priceUsd }, picked.map((p) => ({ amount: BigInt(p.accepted.amount), priceUsd: p.priceUsd })));
  const offer: Offer = { ...floor, amount: quotedPrice.amount.toString(), priceUsd: quotedPrice.priceUsd };
  const price = quotedPrice.amount;
  // What the buyer's client checks against ENS before it pays: each Ask's price, and the floor.
  const extra = {
    brokerAsks: picked.map((p) => ({ listing: p.listing, amount: p.accepted.amount, priceUsd: p.priceUsd })),
    brokerFloorUsd: floor.priceUsd,
    brokerSharePercent: Number(SPEND_PERCENT),
  };

  const asks: BoughtAsk[] = [];
  let tokens = { input: 0, output: 0 };
  const sale: { paid?: Paid; refund?: string; refundAmount?: bigint } = {};
  const deliver = (paid?: Paid) =>
    respond("broker", async () => {
      sale.paid = paid;
      asks.push(...(await buyAsks(question, picked, payer, deps)));
      const answered = asks.filter((s) => s.answer);
      if (answered.length === 0) {
        // The buyer paid upfront, so a question nothing could answer is paid back.
        const refunded = paid?.payer
          ? await (deps.refund ?? refundPayment)(payer, paid.payer, price).catch((error) => {
              console.error("broker refund failed:", error instanceof Error ? error.message : "unknown error");
              return undefined;
            })
          : undefined;
        sale.refund = refunded;
        throw new HttpError(
          503,
          refunded
            ? `No listing could sell an answer right now, so your payment was refunded in ${refunded}.`
            : "No listing could sell an answer right now, and the refund failed. Check HashScan and contact us.",
        );
      }
      // The buyer paid for every picked Ask. If some weren't bought (their listing failed and wasn't charged), the price
      // drops to what was bought, and the difference goes back.
      const usdOf = new Map(picked.map((p) => [p.listing, p.priceUsd]));
      const owed = brokerPrice({ amount: BigInt(floor.amount), priceUsd: floor.priceUsd }, asks.map((s) => ({ amount: s.amount, priceUsd: usdOf.get(s.listing)! }))).amount;
      let refund: { amount: string; txId: string } | { amount: string; failed: string } | undefined;
      if (paid?.payer && owed < price) {
        const txId = await (deps.refund ?? refundPayment)(payer, paid.payer, price - owed).catch((error) => {
          // Logged with who is owed what, so it can be paid by hand.
          console.error(`broker partial refund failed to=${paid.payer} tinybars=${price - owed}:`, error instanceof Error ? error.message : "unknown error");
          return undefined;
        });
        if (txId) [sale.refund, sale.refundAmount, refund] = [txId, price - owed, { amount: hbar(price - owed), txId }];
        else refund = { amount: hbar(price - owed), failed: "Some Asks couldn't be bought, and the refund of the difference failed. Check HashScan and contact us." };
      }
      const merged = await merge(question, answered, deps);
      if (merged) tokens = merged.tokens;
      // If the model fails, the buyer still gets what the broker bought, as it was sold.
      let answer = merged?.text ?? answered.map((s) => `From ${s.listing}:\n${s.answer}`).join("\n\n");
      const synthetic = answered.some((s) => s.synthetic);
      if (synthetic && !answer.startsWith("[Synthetic]")) answer = `[Synthetic] ${answer}`;
      // Only nodes a seller cited count, so an invented id never reaches the buyer.
      const sources = new Map(answered.flatMap((s) => s.citations.map((c) => [c.nodeId, { listing: s.listing, nodeId: c.nodeId, title: c.title }] as const)));
      const cited = [...new Set([...answer.matchAll(/\[node:([^\]\s]+)\]/g)].map((m) => m[1]!))].flatMap((id) => sources.get(id) ?? []);
      console.log(`broker ok asks=${answered.length}/${picked.length} cited=${cited.length} in=${tokens.input} out=${tokens.output}`);
      return { answer, citations: cited, spent: asks.map((s) => ({ listing: s.listing, amount: hbar(s.amount), txId: s.txId })), synthetic, ...(refund ? { refund } : {}) };
    });
  // Upfront: the buyer's payment settles before any ask is bought, so a replayed or drained payment costs nothing.
  const response = await sell(request, offer, deliver, deps, { upfront: true, kind: "broker", extra });

  // Book what happened: every ask bought is a spend, and so is a refund.
  const ts = new Date().toISOString();
  const entries: LedgerEntry[] = asks.map((s) => ({ v: 1, kind: "spend", amount: hbar(s.amount), token: "HBAR", counterparty: s.payTo, txId: s.txId, listing: s.listing, note: "", ts }));
  const usd = tokens.input * MODEL_USD_PER_TOKEN.input + tokens.output * MODEL_USD_PER_TOKEN.output;
  const rate = usd > 0 ? await deps.rate().catch(() => null) : null;
  const cost = rate ? usdToTinybars(usd.toFixed(8), rate) : null;
  if (cost) {
    const note = `${ANSWER_MODEL}: ${tokens.input} input and ${tokens.output} output tokens, $${usd.toFixed(6)}`;
    entries.push({ v: 1, kind: "offchain_cost", amount: hbar(cost), token: "HBAR", counterparty: "openai", txId: "", listing: BROKER_ENS, note, ts });
  }
  if (sale.paid) {
    const buyer = sale.paid.payer ?? "";
    entries.push({ v: 1, kind: "earn", amount: hbar(price), token: "HBAR", counterparty: buyer, txId: sale.paid.transaction, listing: BROKER_ENS, note: "", ts });
    if (sale.refund) entries.push({ v: 1, kind: "spend", amount: hbar(sale.refundAmount ?? price), token: "HBAR", counterparty: buyer, txId: sale.refund, listing: BROKER_ENS, note: REFUND_NOTE, ts });
  }
  // The buyer has the reply either way; a lost entry is still on HashScan.
  await recordEntries(deps.sql, entries).catch((error) => console.error("broker ledger write failed:", error instanceof Error ? error.message : "unknown error"));
  return response;
}
