import { getSql, handleWithdraw } from "@buymychat/agents";
import { readJson, reply, verify } from "@/lib/api";

// Signed by the seller: take a listing, or one chat of it, off sale (BMC-80, Agent context 7.4).
export async function POST(request: Request): Promise<Response> {
  return reply(await handleWithdraw(await readJson(request), { sql: getSql(), verify }));
}
