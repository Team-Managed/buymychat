import { handlePaid } from "@buymychat/agents/paid";
import { paidDeps, withCors } from "@/lib/paid";

// Paid: the listing's whole feature pack, for the pack price in its ENS record (Agent context 7.4).
export const maxDuration = 60;

export async function GET(request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  return withCors(await handlePaid(request, (await context.params).name, "pack", paidDeps()));
}

export { OPTIONS } from "@/lib/paid";
