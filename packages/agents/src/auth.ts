import { createPublicClient, http, isAddressEqual, isHex, recoverTypedDataAddress, type Address, type Hex, type PublicClient } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import {
  contentHash,
  isListingOf,
  isNormalizedEnsName,
  listingName,
  publishChatContent,
  publishContent,
  SIGNATURE_MAX_AGE_SECONDS,
  SIGNED_TYPES,
  SIGNING_DOMAIN,
  type SignedModelCall,
  type SignedPublish,
  type SignedPublishChat,
  type SignedWithdraw,
} from "@buymychat/vault";

// One verifier for every signed seller request: POST /api/publish and the hosted model calls (BMC-47).

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Does this signer control this ENS name (a seller's, or a device owner's)? */
export type ControllerCheck = (name: string, signer: Address) => Promise<boolean>;
/** May this seller publish into a project they don't own? */
export type MembershipCheck = (project: string, seller: string) => Promise<boolean>;

export const PROJECT_MEMBERS_KEY = "eth.buymychat.members";

/** The two ENS reads the checks need. */
export type EnsReader = Pick<PublicClient, "getEnsAddress" | "getEnsText">;

export function sepoliaClient(rpcUrl = process.env.SEPOLIA_RPC_URL): EnsReader {
  return createPublicClient({ chain: sepolia, transport: http(rpcUrl) }) as PublicClient;
}

// shortcut: checks the name's ETH address record on Sepolia. Swap in BMC-16's verifySubtreePermissions
// (Enhanced Access Control rights on the subtree) once PR #7 is merged.
// Remembered for a minute per name: the vault signs many model calls in a row, and each lookup is an RPC call.
// shortcut: a changed address record takes up to a minute to apply here.
export function ensAddressCheck(client: EnsReader = sepoliaClient(), ttlMs = 60_000): ControllerCheck {
  const cache = new Map<string, { address: Address | null; until: number }>();
  return async (name, signer) => {
    const hit = cache.get(name);
    let address = hit && hit.until > Date.now() ? hit.address : undefined;
    if (address === undefined) {
      address = await client.getEnsAddress({ name: normalize(name) });
      if (cache.size >= 1_000) cache.clear(); // bounded memory per server instance
      cache.set(name, { address, until: Date.now() + ttlMs });
    }
    return Boolean(address) && isAddressEqual(address!, signer);
  };
}

/** The project's owner lists the sellers who may publish into it, comma-separated, in ENS. */
export function ensMembersCheck(client: EnsReader = sepoliaClient()): MembershipCheck {
  return async (project, seller) => {
    const members = await client.getEnsText({ name: normalize(project), key: PROJECT_MEMBERS_KEY });
    return (members ?? "").split(",").some((name) => name.trim() !== "" && name.trim().toLowerCase() === seller);
  };
}

export type VerifyOptions = { isController: ControllerCheck; isMember?: MembershipCheck; now?: Date };

const isString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function requireFields(request: Record<string, unknown>, fields: Record<string, (value: unknown) => boolean>): void {
  for (const [name, check] of Object.entries(fields)) {
    if (!check(request[name])) throw new HttpError(400, `Invalid or missing field: ${name}`);
  }
}

async function checkSigner(
  primaryType: keyof typeof SIGNED_TYPES,
  message: Record<string, unknown>,
  signature: Hex,
  seller: string,
  signedAt: number,
  options: VerifyOptions,
): Promise<void> {
  const age = Math.floor((options.now ?? new Date()).getTime() / 1000) - signedAt;
  if (age > SIGNATURE_MAX_AGE_SECONDS || age < -60) {
    throw new HttpError(403, "The signature is too old or from the future. Sign the request again.");
  }
  let signer: Address;
  try {
    signer = await recoverTypedDataAddress({
      domain: SIGNING_DOMAIN,
      types: SIGNED_TYPES,
      primaryType,
      message: { ...message, signedAt: BigInt(signedAt) } as never,
      signature,
    });
  } catch {
    throw new HttpError(403, "The signature is not valid.");
  }
  if (!(await options.isController(seller, signer))) {
    throw new HttpError(403, `The signing key does not control ${seller}.`);
  }
}

// Names must arrive in normalized ENS form: the store and the daily cap key on the exact string,
// so "Kunal.eth" and "kunal.eth" must not count as two sellers.
const isEnsName = (v: unknown): v is string => typeof v === "string" && isNormalizedEnsName(v);

const SIGNED_FIELDS = {
  seller: isEnsName,
  contentHash: (v: unknown) => isHex(v) && v.length === 66,
  signedAt: Number.isSafeInteger,
  signature: (v: unknown) => isHex(v),
};

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** The first malformed node, edge or quote, named like `nodes[2].createdAt`, or null when all are well formed. */
function malformedItem(r: Record<string, unknown>): string | null {
  const checks: Array<[string, Record<string, (v: unknown) => boolean>]> = [
    ["nodes", { id: isString, type: isString, title: (v) => typeof v === "string", body: (v) => typeof v === "string", data: isRecord, createdAt: (v) => typeof v === "string" && !Number.isNaN(Date.parse(v)) }],
    ["edges", { src: isString, dst: isString, type: isString }],
    ["provenance", { nodeId: isString, chatHash: isString, messageId: isString, quote: (v) => v === null || typeof v === "string" }],
  ];
  for (const [list, fields] of checks) {
    for (const [i, item] of (r[list] as unknown[]).entries()) {
      if (!isRecord(item)) return `${list}[${i}]`;
      for (const [field, check] of Object.entries(fields)) {
        if (!check(item[field])) return `${list}[${i}].${field}`;
      }
    }
  }
  return null;
}

export async function verifyPublish(request: unknown, options: VerifyOptions): Promise<SignedPublish> {
  if (!request || typeof request !== "object") throw new HttpError(400, "Expected a JSON object");
  const r = request as Record<string, unknown>;
  requireFields(r, {
    ...SIGNED_FIELDS,
    label: isString,
    project: (v) => typeof v === "string" && isNormalizedEnsName(v),
    listing: isEnsName,
    synthetic: (v) => typeof v === "boolean",
    nodes: (v) => Array.isArray(v) && v.length > 0,
    edges: Array.isArray,
    provenance: Array.isArray,
  });
  const malformed = malformedItem(r);
  if (malformed) throw new HttpError(400, `Invalid or missing field: ${malformed}`);
  const signed = r as SignedPublish;
  // The label is the listing's id, so its name is always <label>.<seller> (BMC-79).
  if (signed.listing !== listingName(signed.label, signed.seller)) {
    throw new HttpError(400, `The listing must be named <label>.<seller>: ${signed.label}.${signed.seller}`);
  }
  if (contentHash(publishContent(signed)) !== signed.contentHash) {
    throw new HttpError(400, "contentHash does not match the body");
  }
  await checkSigner(
    "Publish",
    { seller: signed.seller, label: signed.label, contentHash: signed.contentHash },
    signed.signature,
    signed.seller,
    signed.signedAt,
    options,
  );
  // A seller's own projects sit under their name; anyone else's project must list them as a member.
  const ownProject = signed.project === signed.seller || isListingOf(signed.project, signed.seller);
  if (!ownProject && !(await options.isMember?.(signed.project, signed.seller))) {
    throw new HttpError(403, `${signed.seller} is not a member of the project ${signed.project}.`);
  }
  return signed;
}

/** POST /api/publish/chat's signed body (Agent context 7.14). The chat's own checks run in handlePublishChat. */
export async function verifyPublishChat(request: unknown, options: VerifyOptions): Promise<SignedPublishChat> {
  if (!request || typeof request !== "object") throw new HttpError(400, "Expected a JSON object");
  const r = request as Record<string, unknown>;
  requireFields(r, {
    ...SIGNED_FIELDS,
    listing: isEnsName,
    chatHash: (v) => typeof v === "string" && /^[0-9a-f]{16}$/.test(v),
    sha256: (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v),
    jsonl: isString,
  });
  const signed = r as SignedPublishChat;
  if (!isListingOf(signed.listing, signed.seller)) {
    throw new HttpError(400, `The listing ${signed.listing} must be a subname of ${signed.seller}`);
  }
  if (contentHash(publishChatContent(signed)) !== signed.contentHash) {
    throw new HttpError(400, "contentHash does not match the body");
  }
  await checkSigner(
    "PublishChat",
    { seller: signed.seller, listing: signed.listing, chatHash: signed.chatHash, contentHash: signed.contentHash },
    signed.signature,
    signed.seller,
    signed.signedAt,
    options,
  );
  return signed;
}

export async function verifyModelCall(request: unknown, options: VerifyOptions): Promise<SignedModelCall> {
  if (!request || typeof request !== "object") throw new HttpError(400, "Expected a JSON object");
  const r = request as Record<string, unknown>;
  requireFields(r, { ...SIGNED_FIELDS, task: (v) => v === "redact" || v === "extract", input: (v) => v !== undefined });
  const signed = r as SignedModelCall;
  if (contentHash(signed.input) !== signed.contentHash) {
    throw new HttpError(400, "contentHash does not match the input");
  }
  await checkSigner(
    "ModelCall",
    { seller: signed.seller, task: signed.task, contentHash: signed.contentHash },
    signed.signature,
    signed.seller,
    signed.signedAt,
    options,
  );
  return signed;
}

/** POST /api/withdraw (BMC-80): signed by the seller's name's address, or a connected device of it. */
export async function verifyWithdraw(request: unknown, options: VerifyOptions): Promise<SignedWithdraw> {
  if (!request || typeof request !== "object") throw new HttpError(400, "Expected a JSON object");
  const r = request as Record<string, unknown>;
  requireFields(r, {
    seller: isEnsName,
    listing: isEnsName,
    chat: (v) => v === undefined || (typeof v === "string" && v.length <= 200),
    signedAt: Number.isSafeInteger,
    signature: (v: unknown) => isHex(v),
  });
  const signed = { seller: r.seller, listing: r.listing, chat: r.chat ?? "", signedAt: r.signedAt, signature: r.signature } as SignedWithdraw;
  if (!isListingOf(signed.listing, signed.seller)) {
    throw new HttpError(400, `The listing ${signed.listing} must be a subname of ${signed.seller}`);
  }
  // The ticket's contract: a stale withdraw is 401, so clients know to sign again.
  if (Math.floor((options.now ?? new Date()).getTime() / 1000) - signed.signedAt > SIGNATURE_MAX_AGE_SECONDS) {
    throw new HttpError(401, "The signature is too old. Sign the request again.");
  }
  await checkSigner("Withdraw", { seller: signed.seller, listing: signed.listing, chat: signed.chat }, signed.signature, signed.seller, signed.signedAt, options);
  return signed;
}
