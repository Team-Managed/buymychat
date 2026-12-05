import { keccak256, toBytes, type Hex } from "viem";
import type { LocalAccount } from "viem/accounts";
import type { PublishBody } from "./publish.ts";

// Requests from a seller's laptop to our API are signed with EIP-712 by the computer's device key, which the
// seller's wallet approved with vault login (BMC-54). The server recovers the signer and checks that it, or the
// wallet that approved it, controls the seller's ENS name.
// Publish, chat uploads and model calls use different struct types, so a signature for one can't be replayed as another.

export const SIGNATURE_MAX_AGE_SECONDS = 300;

export const SIGNING_DOMAIN = { name: "BuyMyChat", version: "1" } as const;

export const SIGNED_TYPES = {
  // BMC-79: seller and the listing's label, which is its id. Clients signing owner and featureId stopped working.
  Publish: [
    { name: "seller", type: "string" },
    { name: "label", type: "string" },
    { name: "contentHash", type: "bytes32" },
    { name: "signedAt", type: "uint256" },
  ],
  // One approved chat for a listing's Chats (BMC-49, Agent context 7.14). New, so it says seller from the start.
  PublishChat: [
    { name: "seller", type: "string" },
    { name: "listing", type: "string" },
    { name: "chatHash", type: "string" },
    { name: "contentHash", type: "bytes32" },
    { name: "signedAt", type: "uint256" },
  ],
  ModelCall: [
    { name: "seller", type: "string" },
    { name: "task", type: "string" },
    { name: "contentHash", type: "bytes32" },
    { name: "signedAt", type: "uint256" },
  ],
  // A seller takes a listing, or one chat of it, off sale (BMC-80). An empty chat means the whole listing.
  Withdraw: [
    { name: "seller", type: "string" },
    { name: "listing", type: "string" },
    { name: "chat", type: "string" },
    { name: "signedAt", type: "uint256" },
  ],
  // A buyer's device asks for a Pack or Chats its wallet already bought (BMC-76). No contentHash: a GET has no body.
  Download: [
    { name: "listing", type: "string" },
    { name: "product", type: "string" },
    { name: "signedAt", type: "uint256" },
  ],
} as const;

export type ModelTask = "redact" | "extract";
export type TypedDataSigner = Pick<LocalAccount, "signTypedData">;

export type Signed = { contentHash: Hex; signedAt: number; signature: Hex };
export type SignedPublish = PublishBody & Signed;
export type SignedModelCall = { seller: string; task: ModelTask; input: unknown } & Signed;
/** `jsonl` is the approved export file's exact text, and `sha256` the hash its approval recorded. */
export type PublishChatBody = { seller: string; listing: string; chatHash: string; sha256: string; jsonl: string };
export type SignedPublishChat = PublishChatBody & Signed;

/** JSON with object keys sorted at every level, so both sides hash the same bytes. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function contentHash(value: unknown): Hex {
  return keccak256(toBytes(canonicalJson(value)));
}

/** The publish body without its signature fields, as it was hashed. */
export function publishContent(request: PublishBody & Partial<Signed>): PublishBody {
  const { contentHash: _hash, signedAt: _at, signature: _sig, ...body } = request;
  return body;
}

/** The chat upload without its signature fields, as it was hashed. */
export function publishChatContent({ seller, listing, chatHash, sha256, jsonl }: PublishChatBody): PublishChatBody {
  return { seller, listing, chatHash, sha256, jsonl };
}

function nowSeconds(now: Date): number {
  return Math.floor(now.getTime() / 1000);
}

export async function signPublish(body: PublishBody, account: TypedDataSigner, now = new Date()): Promise<SignedPublish> {
  const hash = contentHash(body);
  const signedAt = nowSeconds(now);
  const signature = await account.signTypedData({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Publish",
    message: { seller: body.seller, label: body.label, contentHash: hash, signedAt: BigInt(signedAt) },
  });
  return { ...body, contentHash: hash, signedAt, signature };
}

export async function signPublishChat(body: PublishChatBody, account: TypedDataSigner, now = new Date()): Promise<SignedPublishChat> {
  const content = publishChatContent(body);
  const hash = contentHash(content);
  const signedAt = nowSeconds(now);
  const signature = await account.signTypedData({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "PublishChat",
    message: { seller: content.seller, listing: content.listing, chatHash: content.chatHash, contentHash: hash, signedAt: BigInt(signedAt) },
  });
  return { ...content, contentHash: hash, signedAt, signature };
}

export async function signModelCall(
  seller: string,
  task: ModelTask,
  input: unknown,
  account: TypedDataSigner,
  now = new Date(),
): Promise<SignedModelCall> {
  const hash = contentHash(input);
  const signedAt = nowSeconds(now);
  const signature = await account.signTypedData({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "ModelCall",
    message: { seller, task, contentHash: hash, signedAt: BigInt(signedAt) },
  });
  return { seller, task, input, contentHash: hash, signedAt, signature };
}

export type DownloadProduct = "pack" | "chats";

/** The headers that carry a download signature: `signedAt` in seconds, and the device's EIP-712 signature. */
export const DOWNLOAD_HEADERS = { signedAt: "BUYMYCHAT-SIGNED-AT", signature: "BUYMYCHAT-SIGNATURE" } as const;

/**
 * Headers for `GET /api/l/<listing>/pack` or `/chats` that ask for a product the device's wallet already bought, free
 * and at its current version (BMC-76). The server recovers the device from the signature. Without a purchase, or from
 * a disconnected device or after 5 minutes, the route answers with its normal 402.
 */
export async function signDownload(
  listing: string,
  product: DownloadProduct,
  account: TypedDataSigner,
  now = new Date(),
): Promise<Record<string, string>> {
  const signedAt = nowSeconds(now);
  const signature = await account.signTypedData({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Download",
    message: { listing: listing.toLowerCase(), product, signedAt: BigInt(signedAt) },
  });
  return { [DOWNLOAD_HEADERS.signedAt]: String(signedAt), [DOWNLOAD_HEADERS.signature]: signature };
}

/** POST /api/withdraw's body (BMC-80). `chat` is a chat id (its chat hash); empty or missing withdraws the listing. */
export type WithdrawBody = { seller: string; listing: string; chat?: string };
export type SignedWithdraw = { seller: string; listing: string; chat: string; signedAt: number; signature: Hex };

/**
 * The signed body for `POST /api/withdraw`, signed by the seller's wallet or a connected device of it. Withdrawing
 * a listing deletes it for everyone, earlier buyers included, so clients ask the user to confirm first.
 */
export async function signWithdraw(body: WithdrawBody, account: TypedDataSigner, now = new Date()): Promise<SignedWithdraw> {
  const signedAt = nowSeconds(now);
  const message = { seller: body.seller, listing: body.listing.toLowerCase(), chat: body.chat ?? "" };
  const signature = await account.signTypedData({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Withdraw",
    message: { ...message, signedAt: BigInt(signedAt) },
  });
  return { ...message, signedAt, signature };
}
