import { freeNameChain, getSql, handleClaimName } from "@buymychat/agents";
import { readJson, reply } from "@/lib/api";

// Free names (BMC-59): a wallet claims <label>.buymychat.eth with one signature, and our registrar key registers it.
// Up to 20 s waiting for another claim's turn, then up to 60 s for the transactions to be mined; past that the answer
// is 202 with pending: true, and posting the same claim again reports its state.
export const maxDuration = 120;

const chain = freeNameChain();

export async function POST(request: Request): Promise<Response> {
  // Vercel sets x-forwarded-for itself, so its first entry is the caller's IP. Only its hash is stored.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return reply(await handleClaimName(await readJson(request), { sql: getSql(), chain, ip }));
}
