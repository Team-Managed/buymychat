import { bytesToHex, encodeFunctionData, isAddressEqual, parseAbi, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { normalize, packetToBytes } from "viem/ens";

// A listing's and a project's ENS records (BMC-60, Agent context §7.8), built in one place for the web, the CLI and
// the MCP. Browser-safe: no key, no env, no Node. It returns plain { to, data } transactions for the seller's own
// wallet to sign (MetaMask in the browser, or the local signing page for the CLI and MCP), so the same calls could
// also go through BMC-55's governed account.

/** Every record key a listing or project carries. The paid routes read the price keys (paid.ts). */
export const RECORD_KEYS = {
  description: "description",
  url: "url",
  /** ENSIP-5: the GitHub repo as https://github.com/<owner>/<repo>. */
  github: "com.github",
  /** Up to 5 more links, JSON [{"label","url"}]. */
  links: "eth.buymychat.links",
  askPrice: "eth.buymychat.ask_price",
  packPrice: "eth.buymychat.pack_price",
  chatsPrice: "eth.buymychat.chats_price",
  tags: "eth.buymychat.tags",
  synthetic: "eth.buymychat.synthetic",
  /** On a listing: the project it names. Pages never trust it; they show the project our store checked (§6). */
  project: "eth.buymychat.project",
  /** On a project: the comma-separated names of the sellers who may publish into it. */
  members: "eth.buymychat.members",
} as const;

/** Keys new code never writes (Agent context §9): a clear removes them from older listings too. */
export const RETIRED_KEYS = ["eth.buymychat.feature", "eth.buymychat.price", "eth.buymychat.hedera_account", "eth.buymychat.parent"] as const;

export const DEFAULT_API_URL = "https://buymychat.vercel.app";
export const MAX_LINKS = 5;
export const MAX_LINK_LABEL_CHARS = 40;
export const MAX_LINKS_BYTES = 1024;

/** ENSv2 on Sepolia (Agent context §7.8). */
export const ETH_REGISTRY: Address = "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4";
const ROLE_REGISTRAR = 1n;
/** A listing or project name's holder may unregister, renew and change its subregistry and resolver, and transfer it. */
const NAME_ROLES = [12n, 16n, 20n, 24n].reduce((roles, bit) => roles | (1n << bit) | ((1n << bit) << 128n), (1n << 28n) << 128n);

const registryAbi = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function findOwner(string label) view returns (address)",
  "function findExpiry(string label) view returns (uint64)",
  "function findTokenId(string label) view returns (uint256)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setResolver(uint256 anyId, address resolver)",
]);
const resolverAbi = parseAbi(["function setText(bytes name, string key, string value)", "function multicall(bytes[] calls) returns (bytes[])"]);

/** One transaction for the wallet to send. */
export type EnsCall = { to: Address; data: Hex };
/** The chain reads the builders need: any viem public client on Sepolia. */
export type EnsChain = Pick<PublicClient, "readContract">;

/** A record value the seller typed that can't be written. The message says what to fix. */
export class RecordError extends Error {}

export type Link = { label: string; url: string };

/** Shared by listings and projects. */
type CommonInput = {
  /** The seller's own name, such as alice.buymychat.eth. */
  seller: string;
  /** One ENS label: the listing's id from its first import, or the project's name. */
  label: string;
  /** Our API's origin; the url record points at it. */
  apiUrl?: string;
  /** owner/repo or https://github.com/owner/repo. */
  github?: string;
  links?: Link[];
};

export type ListingRecordInput = CommonInput & {
  /** The listing's title, written as description. */
  title: string;
  /** USD decimals. A missing price means that product isn't for sale. */
  askPriceUsd?: string;
  packPriceUsd?: string;
  chatsPriceUsd?: string;
  tags?: string[] | string;
  synthetic: boolean;
  project?: string;
};

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function checkLabel(raw: string): string {
  const label = raw.trim().toLowerCase();
  if (!LABEL.test(label)) throw new RecordError(`"${raw}" isn't one ENS label: use letters, digits and inner hyphens, up to 63.`);
  return label;
}

/** An ENS name in normalized form, or a RecordError. */
export function checkName(raw: string, what = "name"): string {
  try {
    const name = normalize(raw.trim());
    if (name.split(".").length >= 2 && name.endsWith(".eth")) return name;
  } catch {
    // falls through to the error below
  }
  throw new RecordError(`${what} "${raw}" isn't a .eth name.`);
}

/** A price as the paid routes read it: a positive decimal with at most 4 places. Empty means not for sale. */
export function checkPrice(raw: string | undefined, product: string): string {
  const price = raw?.trim() ?? "";
  if (price === "") return "";
  if (!/^\d{1,9}(?:\.\d{1,4})?$/.test(price) || Number(price) <= 0) {
    throw new RecordError(`The ${product} price "${raw}" must be a positive USD amount with at most 4 decimals, like 0.05.`);
  }
  return price;
}

/** The repo as https://github.com/<owner>/<repo>, from that URL or owner/repo. Empty stays empty. */
export function checkGithub(raw: string | undefined): string {
  const value = raw?.trim().replace(/\.git$/, "").replace(/\/$/, "") ?? "";
  if (value === "") return "";
  const match = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(value);
  if (!match) throw new RecordError(`"${raw}" isn't a GitHub repo: use owner/repo or https://github.com/owner/repo.`);
  return `https://github.com/${match[1]}/${match[2]}`;
}

/** eth.buymychat.links' JSON: at most 5 https links, labels of at most 40 characters, 1 KB in all. Empty stays empty. */
export function checkLinks(links: Link[] | undefined): string {
  if (!links || links.length === 0) return "";
  if (links.length > MAX_LINKS) throw new RecordError(`At most ${MAX_LINKS} links, not ${links.length}.`);
  const clean = links.map(({ label, url }) => {
    const text = label.trim();
    if (!text || text.length > MAX_LINK_LABEL_CHARS) throw new RecordError(`Link label "${label}" must be 1 to ${MAX_LINK_LABEL_CHARS} characters.`);
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      throw new RecordError(`The link "${url}" isn't a URL.`);
    }
    if (parsed.protocol !== "https:") throw new RecordError(`The link "${url}" must start with https://.`);
    return { label: text, url: parsed.href };
  });
  const json = JSON.stringify(clean);
  if (new TextEncoder().encode(json).length > MAX_LINKS_BYTES) throw new RecordError(`The links take more than ${MAX_LINKS_BYTES} bytes; shorten them.`);
  return json;
}

const apiOrigin = (apiUrl?: string) => (apiUrl?.trim() || DEFAULT_API_URL).replace(/\/+$/, "");

/**
 * The text records of one listing, checked. Every key it owns is written, so a price, project or link the seller
 * removed is cleared (an empty record reads as missing: not for sale). Never writes a retired key.
 */
export function listingTexts(input: ListingRecordInput): { listing: string; texts: Record<string, string> } {
  const seller = checkName(input.seller, "Seller");
  const listing = `${checkLabel(input.label)}.${seller}`;
  const title = input.title.trim();
  if (!title) throw new RecordError("The listing needs a title.");
  const tags = (typeof input.tags === "string" ? input.tags.split(",") : (input.tags ?? [])).map((t) => t.trim()).filter(Boolean);
  return {
    listing,
    texts: {
      [RECORD_KEYS.description]: title,
      [RECORD_KEYS.url]: `${apiOrigin(input.apiUrl)}/api/l/${listing}`,
      [RECORD_KEYS.askPrice]: checkPrice(input.askPriceUsd, "Ask"),
      [RECORD_KEYS.packPrice]: checkPrice(input.packPriceUsd, "Pack"),
      [RECORD_KEYS.chatsPrice]: checkPrice(input.chatsPriceUsd, "Chats"),
      [RECORD_KEYS.tags]: tags.join(","),
      [RECORD_KEYS.synthetic]: String(input.synthetic),
      [RECORD_KEYS.project]: input.project?.trim() ? checkName(input.project, "Project") : "",
      [RECORD_KEYS.github]: checkGithub(input.github),
      [RECORD_KEYS.links]: checkLinks(input.links),
    },
  };
}

/** One multicall on the resolver that sets every text record of one name. */
export function setTextsCall(resolver: Address, name: string, texts: Record<string, string>): EnsCall {
  const dnsName = bytesToHex(packetToBytes(name));
  const calls = Object.entries(texts).map(([key, value]) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [dnsName, key, value] }));
  return { to: resolver, data: encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] }) };
}
