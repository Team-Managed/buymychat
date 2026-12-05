import { getSql, handleLedger } from "@buymychat/agents";
import { reply } from "@/lib/api";

// Free: the broker's books, every earn and spend with its Hedera transaction (Agent context 7.5, 7.7).
export async function GET(): Promise<Response> {
  return reply(await handleLedger(getSql()), { cache: true });
}
