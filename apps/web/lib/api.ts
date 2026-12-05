import "server-only";
import { ensAddressCheck, ensMembersCheck, type HandlerResult, type VerifyOptions } from "@buymychat/agents";

// Shared by the route files, which stay thin: all logic lives in packages/agents.

export const verify: VerifyOptions = { isController: ensAddressCheck(), isMember: ensMembersCheck() };

// Free routes are open to the browser and to other teams' agents (Agent context 7.4).
const CORS = { "Access-Control-Allow-Origin": "*" };

export function reply(result: HandlerResult): Response {
  return Response.json(result.body, { status: result.status, headers: CORS });
}

export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}
