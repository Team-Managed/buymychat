import { handlePaid } from "@buymychat/agents/paid";
import { paidDeps, withCors } from "@/lib/paid";

// Paid: one cited answer from the listing, for the price in its ENS record (Agent context 7.4).
// ENS, the rate, the payment and one model call: a few seconds.
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  return withCors(await handlePaid(request, (await context.params).name, "ask", paidDeps()));
}

export { OPTIONS } from "@/lib/paid";
