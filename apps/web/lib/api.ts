import "server-only";
import { ensAddressCheck, ensMembers, ensMembersCheck, ensProjectCheck, getSql, withDevices, type HandlerResult, type VerifyOptions } from "@buymychat/agents";

// Shared by the route files, which stay thin: all logic lives in packages/agents.

// The ENS address rule, cached per name. A request is signed by the name's ENS address, or by a device that address
// approved (BMC-54); a device approval is accepted only from the name's ENS address.
export const ens = ensAddressCheck();
// Projects' members lists, cached per instance: publish checks them, and the project filters show only current members.
export const projectMembers = ensMembers();
export const isMember = ensMembersCheck(undefined, projectMembers);
export const verify: VerifyOptions = { isController: withDevices(ens, getSql), isMember, isProject: ensProjectCheck(undefined, projectMembers) };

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

/** The browser's spend cap per session (BUYMYCHAT_MAX_SPEND, $0.50 by default), as in the CLI and the MCP. */
export function maxSpendUsd(): number {
  const value = Number(process.env.BUYMYCHAT_MAX_SPEND ?? "0.50");
  return Number.isFinite(value) && value >= 0 ? value : 0.5;
}
