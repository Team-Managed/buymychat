import { signPublishChat, SIGNING_DOMAIN } from "@buymychat/vault/core";
import { privateKeyToAccount } from "viem/accounts";
import type { BrowserDevice } from "@buymychat/wallet/browser";
import { publicApiUrl } from "@/lib/public-api";

// /sell's calls into work that other tickets are still landing, one function each, written against their contracts
// (Agent context). Each stays behind its flag, and the page says "coming soon", until its ticket merges to main.
export const READY = {
  /** BMC-49 PR 2: POST /api/publish/chat (§7.14). Merged. */
  chatUpload: true,
  /** BMC-80: POST /api/withdraw. */
  withdraw: false,
  /** BMC-60: projectRecordCalls, membersCalls and clearListingCalls in @buymychat/wallet/ens-records. */
  members: false,
};

/** BMC-60 makes a listing's project optional. Until then the publish body needs one, and the seller's own name passes. */
export function publishProject(project: string, seller: string): string {
  return project.trim() || seller;
}

async function post(route: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(publicApiUrl(route), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const reply = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof reply.error === "string" ? reply.error : `${route} returned HTTP ${response.status}.`);
  return reply;
}

/** One approved full chat, in its own signed request after the publish (BMC-49 PR 2, Agent context §7.14). */
export async function uploadChat(device: BrowserDevice, input: { seller: string; listing: string; chatHash: string; sha256: string; jsonl: string }) {
  return post("/api/publish/chat", await signPublishChat(input, privateKeyToAccount(device.privateKey)));
}

/** Withdraw a listing, or one chat from its Chats when chat is set (BMC-80). */
export async function withdraw(device: BrowserDevice, input: { seller: string; listing: string; chat?: string }) {
  const signedAt = Math.floor(Date.now() / 1000);
  const signature = await privateKeyToAccount(device.privateKey).signTypedData({
    domain: SIGNING_DOMAIN,
    types: { Withdraw: [{ name: "seller", type: "string" }, { name: "listing", type: "string" }, { name: "chat", type: "string" }, { name: "signedAt", type: "uint256" }] },
    primaryType: "Withdraw",
    message: { seller: input.seller, listing: input.listing, chat: input.chat ?? "", signedAt: BigInt(signedAt) },
  });
  return post("/api/withdraw", { seller: input.seller, listing: input.listing, chat: input.chat ?? "", signedAt, signature });
}
