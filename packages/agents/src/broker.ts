import "server-only";
import type { DeviceFile } from "@buymychat/wallet/device";
import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { HttpError } from "./auth.ts";
import { MAX_QUESTION_CHARS } from "./knowledge.ts";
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
  const { offer } = quoted.body as { offer: Offer; question: string; listings: string[] };

  // A failed delivery is never settled, so the buyer isn't charged.
  const deliver = () =>
    respond("broker", async () => {
      throw new HttpError(503, "The broker can't buy slices yet. You were not charged.");
    });
  return sell(request, offer, deliver, deps.seller);
}
