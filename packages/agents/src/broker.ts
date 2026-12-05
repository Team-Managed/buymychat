import "server-only";
import { callOpenAiJson } from "@buymychat/vault";
import type { DeviceFile } from "@buymychat/wallet/device";
import { createPayment, HBAR_ASSET, X402_NETWORK } from "@buymychat/wallet/x402";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { HttpError } from "./auth.ts";
import { ANSWER_MODEL, ANSWER_SCHEMA, MAX_QUESTION_CHARS } from "./knowledge.ts";
import { LISTING_KEYS, offerFor, sell, type Offer, type PaidDeps } from "./paid.ts";
import { respond } from "./publish.ts";
import { rankListings } from "./store.ts";

// The broker (BMC-15, Agent context 7.5), the agent we submit for Hedera's Most Profitable Agent prize. A buyer pays it
// through x402 for one question. It ranks the published listings by title, buys one answer from each of the best
// from its own Hedera account, merges them into one cited answer and keeps the difference. It buys over HTTP from
// /api/l/<name>/ask like any outside agent, so every slice is a real x402 payment on Hedera.
// Imported as @buymychat/agents/broker, so free routes never load the Hedera SDK.

/** The broker's ENS name. Its eth.buymychat.price is what a buyer pays; its payout record must be the broker's own account. */
export const BROKER_ENS = "broker.buymychat.eth";
export const MAX_SLICES = 3;

const MERGE_SYSTEM = `You merge the answers that knowledge agents sold about one question into a single answer.
- Use only what the answers say. Never add outside knowledge, and never invent APIs, file paths or results.
- Keep each citation exactly as written, [node:<id>], next to the fact it supports.
- If the answers disagree, say so. If none of them covers the question, say that in one sentence.
- Stay under about 300 words.`;

export type BrokerDeps = PaidDeps & {
  /** The broker's own Hedera account, in the shape the wallet's x402 client pays from. Null when it isn't set. */
  payer: DeviceFile | null;
  fetchFn?: typeof fetch;
};

/** The broker's account and key, from server env only (Vercel, never a laptop). */
export function brokerPayer(env: NodeJS.ProcessEnv = process.env): DeviceFile | null {
  const pocket = env.BROKER_ACCOUNT_ID?.trim();
  const key = env.BROKER_PRIVATE_KEY?.trim();
  if (!pocket || !key) return null;
  const privateKey = (key.startsWith("0x") ? key : `0x${key}`) as Hex;
  return { privateKey, address: privateKeyToAccount(privateKey).address, createdAt: "", pocket };
}

type Slice = {
  listing: string;
  payTo: string;
  amount: bigint;
  txId: string;
  answer: string;
  citations: Array<{ nodeId: string; title: string }>;
  synthetic: boolean;
};

/**
 * Buys one answer from each listing. Each slice gets its own signed payment, because one payment buys one reply
 * (7.4). A listing that can't sell right now is skipped; its 402, 404 or 503 costs nothing.
 */
async function buySlices(origin: string, question: string, listings: string[], payer: DeviceFile, deps: BrokerDeps): Promise<Slice[]> {
  const fetchFn = deps.fetchFn ?? fetch;
  const ask = (url: string, headers: Record<string, string> = {}) =>
    fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ question }),
      signal: AbortSignal.timeout(50_000),
    });

  // The unpaid call is free: the listing's 402 carries its ENS price and payTo at Hedera's rate.
  const offers = await Promise.all(
    listings.map(async (listing) => {
      const url = `${origin}/api/l/${encodeURIComponent(listing)}/ask`;
      try {
        const response = await ask(url);
        const header = response.headers.get("PAYMENT-REQUIRED");
        if (response.status !== 402 || !header) throw new Error(`HTTP ${response.status}`);
        const required = decodePaymentRequiredHeader(header);
        const accepted = required.accepts.find((a) => a.network === X402_NETWORK && a.asset === HBAR_ASSET);
        if (!accepted || !required.resource) throw new Error("no HBAR price");
        return { listing, url, accepted, resource: required.resource };
      } catch (error) {
        console.error(`broker skipped listing=${listing}:`, error instanceof Error ? error.message : "unknown error");
        return null;
      }
    }),
  );
  const picked = offers.filter((offer) => offer !== null);

  const bought = await Promise.all(
    picked.map(async ({ listing, url, accepted, resource }): Promise<Slice | null> => {
      try {
        const payment = await createPayment(payer, accepted, resource, deps.fetchFn ? { fetchFn: deps.fetchFn } : {});
        const response = await ask(url, { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payment) });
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
        console.error(`broker slice failed listing=${listing}:`, error instanceof Error ? error.message : "unknown error");
        return null;
      }
    }),
  );
  return bought.filter((slice) => slice !== null);
}

/** The slices' answers merged by the model, with its token use, or null if the model failed. */
async function merge(question: string, slices: Slice[], deps: BrokerDeps): Promise<{ text: string | null; tokens: { input: number; output: number } } | null> {
  let reply;
  try {
    reply = await callOpenAiJson(
      {
        name: "answer",
        schema: ANSWER_SCHEMA,
        system: MERGE_SYSTEM,
        user: JSON.stringify({ question, answers: slices.map((s) => ({ listing: s.listing, answer: s.answer })) }),
        maxTokens: 2_000,
      },
      { model: ANSWER_MODEL, maxRetries: 1, ...deps.openAi },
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

/** POST /api/broker/ask (7.5): free checks, then the 402 or the paid answer. */
export async function handleBrokerAsk(request: Request, deps: BrokerDeps): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { question?: unknown; maxSlices?: unknown } | null;
  // Free checks first, as on a listing's /ask: nobody is asked to pay for a question the broker can't take.
  const quoted = await respond("broker/quote", async () => {
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    if (!question) throw new HttpError(400, "Send JSON with a question string");
    if (question.length > MAX_QUESTION_CHARS) throw new HttpError(413, `A question may be at most ${MAX_QUESTION_CHARS} characters`);
    const maxSlices = body?.maxSlices ?? MAX_SLICES;
    if (typeof maxSlices !== "number" || !Number.isInteger(maxSlices) || maxSlices < 1 || maxSlices > MAX_SLICES) {
      throw new HttpError(400, `maxSlices must be a whole number from 1 to ${MAX_SLICES}`);
    }
    if (!deps.openAi?.apiKey || !deps.payer) throw new HttpError(503, "The broker is switched off on this server.");
    const listings = await rankListings(deps.sql, question, maxSlices);
    if (listings.length === 0) throw new HttpError(404, "No published listing matches this question. Try other words.");
    const offer = await offerFor(BROKER_ENS, "ask", deps);
    // It earns into the account it spends from, so both sides show on one HashScan page.
    if (offer.payTo !== deps.payer.pocket) throw new HttpError(503, `${BROKER_ENS}'s ${LISTING_KEYS.payTo} record isn't the broker's own account`);
    return { offer, question, listings };
  });
  if (quoted.status !== 200) return Response.json(quoted.body, { status: quoted.status });
  const { offer, question, listings } = quoted.body as { offer: Offer; question: string; listings: string[] };
  const payer = deps.payer!;

  const origin = new URL(request.url).origin;
  const deliver = () =>
    respond("broker", async () => {
      const slices = await buySlices(origin, question, listings, payer, deps);
      const answered = slices.filter((s) => s.answer);
      if (answered.length === 0) throw new HttpError(503, "No listing could sell an answer right now. You were not charged; try again shortly.");
      const merged = await merge(question, answered, deps);
      // If the model fails, the buyer still gets what the broker bought, as it was sold.
      let answer = merged?.text ?? answered.map((s) => `From ${s.listing}:\n${s.answer}`).join("\n\n");
      const synthetic = answered.some((s) => s.synthetic);
      if (synthetic && !answer.startsWith("[Synthetic]")) answer = `[Synthetic] ${answer}`;
      // Only nodes a seller cited count, so an invented id never reaches the buyer.
      const sources = new Map(answered.flatMap((s) => s.citations.map((c) => [c.nodeId, { listing: s.listing, nodeId: c.nodeId, title: c.title }] as const)));
      const cited = [...new Set([...answer.matchAll(/\[node:([^\]\s]+)\]/g)].map((m) => m[1]!))].flatMap((id) => sources.get(id) ?? []);
      const spent = slices.map((s) => ({ listing: s.listing, amount: (Number(s.amount) / 1e8).toString(), txId: s.txId }));
      console.log(`broker ok slices=${answered.length}/${listings.length} cited=${cited.length} in=${merged?.tokens.input ?? 0} out=${merged?.tokens.output ?? 0}`);
      return { answer, citations: cited, spent, synthetic };
    });
  return sell(request, offer, deliver, deps.seller);
}
