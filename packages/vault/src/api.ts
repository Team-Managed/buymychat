import type { Hex } from "viem";
import { normalize } from "viem/ens";
import { deviceDir, readDevice } from "@buymychat/wallet/device";

// How a creator's laptop reaches our hosted API (BMC-47, BMC-54): BUYMYCHAT_API_URL, signed by this computer's
// device key (~/.config/buymychat/cli.json), which the owner approved in MetaMask with vault login. No wallet key,
// database credential or model key is needed on the laptop.

export type CreatorCredentials = { apiUrl: string; owner: string; privateKey: Hex };

export type ApiOptions = { fetchFn?: typeof fetch; env?: NodeJS.ProcessEnv };

export function creatorCredentials(env: NodeJS.ProcessEnv = process.env): CreatorCredentials {
  const apiUrl = env.BUYMYCHAT_API_URL?.replace(/\/+$/, "");
  if (!apiUrl) {
    throw new Error("Set BUYMYCHAT_API_URL in .env to reach the BuyMyChat API");
  }
  const device = readDevice({ dir: deviceDir(env) });
  if (!device?.approval || !device.name) {
    throw new Error("This computer isn't an approved device yet. Run: vault login --name <your-name.eth>");
  }
  if (device.approval.expiresAt * 1000 <= Date.now()) {
    throw new Error("This device's approval has expired. Run vault login again.");
  }
  // Any name whose ETH address record is the approving owner works; the name used at login is the default.
  const name = env.CREATOR_ENS_NAME?.trim() || device.name;
  let owner: string;
  try {
    owner = normalize(name); // the API accepts only the normalized form
  } catch {
    throw new Error(`CREATOR_ENS_NAME "${name}" is not a valid ENS name`);
  }
  return { apiUrl, owner, privateKey: device.privateKey };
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
