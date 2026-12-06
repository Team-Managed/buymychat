import "server-only";
import { getSql } from "@buymychat/agents";
import { blocky402, brokerAskKey, ensListingReader, mirrorAccountAlias, mirrorHbarRate, type PaidDeps } from "@buymychat/agents/paid";

// Shared by the paid route files. Its own module, so free routes never load the Hedera SDK.

// One set per server instance: ENS records and the HBAR rate are cached inside, and Blocky402 is asked once what it supports.
let deps: PaidDeps | undefined;
export function paidDeps(): PaidDeps {
  deps ??= {
    sql: getSql(),
    records: ensListingReader(),
    rate: mirrorHbarRate(),
    seller: blocky402(),
    openAi: { apiKey: process.env.OPENAI_API_KEY ?? "" },
    accountAlias: mirrorAccountAlias(),
    brokerKey: brokerAskKey(),
  };
  return deps;
}

// Open to every origin, like the free routes. Browser buyers (BMC-43) also send the payment header and read the
// price from the 402 and the transaction from the paid reply.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  // BUYMYCHAT-SIGNED-AT and BUYMYCHAT-SIGNATURE: a connected device downloads a purchase again (BMC-76).
  "Access-Control-Allow-Headers": "Content-Type, PAYMENT-SIGNATURE, BUYMYCHAT-SIGNED-AT, BUYMYCHAT-SIGNATURE",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
};

export function withCors(response: Response): Response {
  for (const [key, value] of Object.entries(CORS)) response.headers.set(key, value);
  return response;
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
