import { handlePaid } from "@buymychat/agents/paid";
import { paidDeps, withCors } from "@/lib/paid";

// Paid: every approved chat behind the listing plus the licence, for the chats price in its ENS record (Agent context 7.14).
export const maxDuration = 60;

export async function GET(request: Request, context: { params: Promise<{ name: string }> }): Promise<Response> {
  return withCors(await handlePaid(request, (await context.params).name, "chats", paidDeps()));
}

export { OPTIONS } from "@/lib/paid";
