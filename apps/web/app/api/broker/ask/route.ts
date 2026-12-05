import { brokerPayer, handleBrokerAsk, type BrokerDeps } from "@buymychat/agents/broker";
import { paidDeps, withCors } from "@/lib/paid";

// Paid: the broker buys up to 3 slices over x402 and merges them into one cited answer (Agent context 7.5).
// Pricing (up to 15 s), buying (the listing route's own 60 s) and the merge (20 s) fit inside this, so the books are
// always written. The buyer's payment settles first, so a long run can't expire it.
export const maxDuration = 120;

let deps: BrokerDeps | undefined;
export async function POST(request: Request): Promise<Response> {
  deps ??= { ...paidDeps(), payer: brokerPayer() };
  return withCors(await handleBrokerAsk(request, deps));
}

export { OPTIONS } from "@/lib/paid";
