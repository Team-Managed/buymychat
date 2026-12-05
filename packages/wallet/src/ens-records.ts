import { bytesToHex, encodeFunctionData, isAddressEqual, parseAbi, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { normalize, packetToBytes } from "viem/ens";

// A listing's and a project's ENS records (BMC-60, Agent context §7.8), built in one place for the web, the CLI and
// the MCP. It sits in the wallet package because all three (and agents) depend on it; the vault CLI can't depend on
// agents. Browser-safe: no key, no env, no Node. It returns plain { to, data } transactions for the seller's own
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

export type ProjectRecordInput = CommonInput & {
  description: string;
  /** Sellers allowed to publish into the project. The seller is always added as its first member. */
  members: string[];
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

/** The members record: the creator first, then each other name once. */
export function membersValue(seller: string, members: string[]): string {
  const names = [checkName(seller, "Seller"), ...members.filter((m) => m.trim()).map((m) => checkName(m, "Member"))];
  return [...new Set(names)].join(",");
}

/** A project's text records, checked. */
export function projectTexts(input: ProjectRecordInput): { project: string; texts: Record<string, string> } {
  const seller = checkName(input.seller, "Seller");
  const project = `${checkLabel(input.label)}.${seller}`;
  const description = input.description.trim();
  if (!description) throw new RecordError("The project needs a description.");
  return {
    project,
    texts: {
      [RECORD_KEYS.description]: description,
      [RECORD_KEYS.url]: `${apiOrigin(input.apiUrl)}/api/p/${project}`,
      [RECORD_KEYS.members]: membersValue(seller, input.members),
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

/** Where a name sits in ENSv2: its parent's registry, and what that registry holds for it. Zero address when unset. */
export type NameLocation = { registry: Address; label: string; owner: Address; resolver: Address; subregistry: Address; expiry: bigint };

/**
 * Walks the registries from .eth down. Don't use getEnsResolver to ask whether a name exists: on Sepolia it returns
 * the Universal Resolver for unregistered names too. A zero owner means the name doesn't exist.
 */
export async function locateName(client: EnsChain, name: string): Promise<NameLocation> {
  const labels = name.split(".");
  let registry = ETH_REGISTRY;
  for (let i = labels.length - 2; i >= 1; i--) {
    const next = await client.readContract({ address: registry, abi: registryAbi, functionName: "getSubregistry", args: [labels[i]!] });
    if (next === zeroAddress) throw new RecordError(`${labels.slice(i).join(".")} isn't registered on Sepolia.`);
    registry = next;
  }
  const label = labels[0]!;
  const read = (functionName: "findOwner" | "getResolver" | "getSubregistry") =>
    client.readContract({ address: registry, abi: registryAbi, functionName, args: [label] } as never) as Promise<Address>;
  const [owner, resolver, subregistry, expiry] = await Promise.all([
    read("findOwner"),
    read("getResolver"),
    read("getSubregistry"),
    client.readContract({ address: registry, abi: registryAbi, functionName: "findExpiry", args: [label] }),
  ]);
  return { registry, label, owner, resolver, subregistry, expiry };
}

/**
 * The transactions that create <label>.<seller> under the seller's name when it's missing, give it the seller's
 * resolver when it has none, and set its records in one multicall. The seller's name needs its own subregistry
 * (every free name gets one at claim, BMC-59) and the wallet must be its registrar.
 */
async function nameRecordCalls(client: EnsChain, wallet: Address, seller: string, name: string, texts: Record<string, string>) {
  const parent = await locateName(client, seller);
  if (parent.owner === zeroAddress) throw new RecordError(`${seller} isn't registered on Sepolia.`);
  if (parent.subregistry === zeroAddress || parent.resolver === zeroAddress) {
    throw new RecordError(`${seller} has no registry or resolver for its listings yet. Claim it from BuyMyChat's onboarding.`);
  }
  const label = name.slice(0, name.indexOf("."));
  const read = (functionName: "findOwner" | "getResolver") =>
    client.readContract({ address: parent.subregistry, abi: registryAbi, functionName, args: [label] } as never) as Promise<Address>;
  const [owner, current] = await Promise.all([read("findOwner"), read("getResolver")]);
  const calls: EnsCall[] = [];
  let resolver = current;
  if (owner === zeroAddress) {
    const registrar = await client.readContract({ address: parent.subregistry, abi: registryAbi, functionName: "hasRootRoles", args: [ROLE_REGISTRAR, wallet] });
    if (!registrar) throw new RecordError(`${wallet} can't create names under ${seller}. Connect the wallet that holds ${seller}.`);
    resolver = parent.resolver;
    const args = [label, wallet, zeroAddress, resolver, NAME_ROLES, parent.expiry] as const;
    calls.push({ to: parent.subregistry, data: encodeFunctionData({ abi: registryAbi, functionName: "register", args }) });
  } else if (!isAddressEqual(owner, wallet)) {
    throw new RecordError(`${name} belongs to another wallet (${owner}). Pick another label, or connect that wallet.`);
  } else if (resolver === zeroAddress) {
    resolver = parent.resolver;
    const tokenId = await client.readContract({ address: parent.subregistry, abi: registryAbi, functionName: "findTokenId", args: [label] });
    calls.push({ to: parent.subregistry, data: encodeFunctionData({ abi: registryAbi, functionName: "setResolver", args: [tokenId, resolver] }) });
  }
  calls.push(setTextsCall(resolver, name, texts));
  return { resolver, calls };
}

/** Everything a listing needs on ENS, signed by the seller's wallet. Check the input first: it throws RecordError. */
export async function listingRecordCalls(input: ListingRecordInput, chain: { client: EnsChain; wallet: Address }) {
  const { listing, texts } = listingTexts(input);
  return { listing, texts, ...(await nameRecordCalls(chain.client, chain.wallet, checkName(input.seller), listing, texts)) };
}

export type Prices = { askPriceUsd?: string; packPriceUsd?: string; chatsPriceUsd?: string };

/** "Change price": rewrites only the price records given on a published listing. "" takes that product off sale. */
export async function priceCalls(listing: string, prices: Prices, chain: { client: EnsChain }): Promise<EnsCall[]> {
  const name = checkName(listing, "Listing");
  // Only the prices given change: undefined leaves that record as it is, "" clears it (not for sale).
  const given = [
    [RECORD_KEYS.askPrice, prices.askPriceUsd, "Ask"],
    [RECORD_KEYS.packPrice, prices.packPriceUsd, "Pack"],
    [RECORD_KEYS.chatsPrice, prices.chatsPriceUsd, "Chats"],
  ] as const;
  const texts = Object.fromEntries(given.filter(([, usd]) => usd !== undefined).map(([key, usd, product]) => [key, checkPrice(usd, product)]));
  if (Object.keys(texts).length === 0) throw new RecordError("Give at least one price to change: Ask, Pack or Chats.");
  const { owner, resolver } = await locateName(chain.client, name);
  if (owner === zeroAddress || resolver === zeroAddress) throw new RecordError(`${name} has no ENS records yet. Publish it first.`);
  return [setTextsCall(resolver, name, texts)];
}

/** Empties every record a listing may carry, retired keys included, for "Also clear the ENS records" after a withdraw (BMC-80). */
export async function clearListingCalls(listing: string, chain: { client: EnsChain }): Promise<EnsCall[]> {
  const name = checkName(listing, "Listing");
  const { owner, resolver } = await locateName(chain.client, name);
  if (owner === zeroAddress || resolver === zeroAddress) return [];
  const keys = [...Object.values(RECORD_KEYS).filter((k) => k !== RECORD_KEYS.members), ...RETIRED_KEYS];
  return [setTextsCall(resolver, name, Object.fromEntries(keys.map((key) => [key, ""])))];
}

/**
 * A project name, <label>.<seller>, created when missing, with its members (the seller first), description and url.
 * `isListing` asks our API whether the name is already a listing (GET /api/l/<name>): a project can't take it.
 */
export async function projectRecordCalls(
  input: ProjectRecordInput,
  chain: { client: EnsChain; wallet: Address; isListing: (name: string) => Promise<boolean> },
) {
  const { project, texts } = projectTexts(input);
  if (await chain.isListing(project)) throw new RecordError(`${project} is already a listing, so it can't be a project. Pick another name.`);
  return { project, texts, ...(await nameRecordCalls(chain.client, chain.wallet, checkName(input.seller), project, texts)) };
}

/**
 * Rewrites a project's members list. Any owner of the project may sign it: its holder, or a wallet given the right
 * to change its records. Being a member pays nothing; each sale pays its listing's own seller.
 */
export async function membersCalls(project: string, members: string[], chain: { client: EnsChain }): Promise<EnsCall[]> {
  const name = checkName(project, "Project");
  const { owner, resolver } = await locateName(chain.client, name);
  if (owner === zeroAddress || resolver === zeroAddress) throw new RecordError(`${name} isn't a project on ENS yet. Create it first.`);
  const value = [...new Set(members.filter((m) => m.trim()).map((m) => checkName(m, "Member")))].join(",");
  if (!value) throw new RecordError("A project needs at least one member.");
  return [setTextsCall(resolver, name, { [RECORD_KEYS.members]: value })];
}

/** The API URL a listing reads at: GET /api/l/<name> answers 200 for a published listing. */
export function listingExistsVia(apiUrl?: string, fetchFn: typeof fetch = fetch): (name: string) => Promise<boolean> {
  return async (name) => {
    const response = await fetchFn(`${apiOrigin(apiUrl)}/api/l/${encodeURIComponent(name)}`);
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(`Can't check whether ${name} is a listing: HTTP ${response.status}`);
    return true;
  };
}
