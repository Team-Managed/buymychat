import { brokerPayer, handleBrokerAsk, type BrokerDeps } from "@buymychat/agents/broker";
import { paidDeps, withCors } from "@/lib/paid";

// Paid: the broker buys up to 3 slices over x402 and merges them into one cited answer (Agent context 7.5).
// Each slice is a paid listing call with its own model call, then one more to merge: allow well over a minute, and
// stay under the buyer's 120-second payment window.
export const maxDuration = 90;

let deps: BrokerDeps | undefined;
export async function POST(request: Request): Promise<Response> {
  deps ??= { ...paidDeps(), payer: brokerPayer() };
  return withCors(await handleBrokerAsk(request, deps));
}

export { OPTIONS } from "@/lib/paid";
