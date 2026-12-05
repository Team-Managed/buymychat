import type { Hex } from "viem";
import { normalize } from "viem/ens";

// How a creator's laptop reaches our hosted API (BMC-47): BUYMYCHAT_API_URL, signed with CREATOR_EVM_PRIVATE_KEY
// for the creator CREATOR_ENS_NAME. No database credentials or model keys are needed on the laptop.

export type CreatorCredentials = { apiUrl: string; owner: string; privateKey: Hex };

export type ApiOptions = { fetchFn?: typeof fetch; env?: NodeJS.ProcessEnv };

export function creatorCredentials(env: NodeJS.ProcessEnv = process.env): CreatorCredentials {
  const apiUrl = env.BUYMYCHAT_API_URL?.replace(/\/+$/, "");
  const name = env.CREATOR_ENS_NAME?.trim();
  const privateKey = env.CREATOR_EVM_PRIVATE_KEY?.trim();
  const missing = [!apiUrl && "BUYMYCHAT_API_URL", !name && "CREATOR_ENS_NAME", !privateKey && "CREATOR_EVM_PRIVATE_KEY"].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(`Set ${missing.join(", ")} in .env to reach the BuyMyChat API`);
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey!)) {
    throw new Error("CREATOR_EVM_PRIVATE_KEY must be 0x followed by 64 hex characters");
  }
  let owner: string;
  try {
    owner = normalize(name!); // the API accepts only the normalized form
  } catch {
    throw new Error(`CREATOR_ENS_NAME "${name}" is not a valid ENS name`);
  }
  return { apiUrl: apiUrl!, owner, privateKey: privateKey as Hex };
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** POSTs JSON to the API and returns the JSON reply, or throws ApiError with the server's message. */
export async function postToApi<T>(apiUrl: string, route: string, body: unknown, fetchFn: typeof fetch = fetch): Promise<T> {
  const response = await fetchFn(`${apiUrl}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new ApiError(response.status, `${route} returned HTTP ${response.status}: ${reply.error ?? "no details"}`);
  }
  return reply;
}
