import "server-only";
import { ensAddressCheck, ensMembersCheck, getSql, withDevices, type HandlerResult, type VerifyOptions } from "@buymychat/agents";

// Shared by the route files, which stay thin: all logic lives in packages/agents.

// The ENS address rule, cached per name. A request is signed by the name's ENS address, or by a device that address
// approved (BMC-54); a device approval is accepted only from the name's ENS address.
export const ens = ensAddressCheck();
export const verify: VerifyOptions = { isController: withDevices(ens, getSql), isMember: ensMembersCheck() };

// Free routes are open to the browser and to other teams' agents (Agent context 7.4).
const CORS = { "Access-Control-Allow-Origin": "*" };

// Free reads may be served from Vercel's cache briefly, so agents that poll don't wake the database each time.
// Only successful replies: a listing published a moment ago must not hide behind a cached 404.
const CACHED = { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" };

export function reply(result: HandlerResult, options: { cache?: boolean } = {}): Response {
  const headers = options.cache && result.status === 200 ? { ...CORS, ...CACHED } : CORS;
  return Response.json(result.body, { status: result.status, headers });
}

export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}
