import {
  bytesToHex,
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  hexToBytes,
  http,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
  type Transport,
} from "viem";
import { sepolia, type Chain } from "viem/chains";
import {
  getEnsAddress,
  getEnsResolver,
  getEnsText,
  namehash,
  normalize,
  packetToBytes,
} from "viem/ens";

export const DEFAULT_ENS_PARENT_NAME = "buymychat.eth";
export const DEFAULT_SEPOLIA_RPC_URL = "https://ethereum-sepolia-rpc.publicnode.com";
export const DEFAULT_ENS_CACHE_TTL_MS = 60_000;
export const HEDERA_TESTNET_EVM_CHAIN_ID = 296;
export const ETH_COIN_TYPE = 60n;

/**
 * Verified live Sepolia ENSv2 contract addresses (queried from on-chain
 * `buymychat.eth` deployment and Sepolia UniversalResolver).
 */
export const SEPOLIA_ENS_CONTRACTS = {
  universalResolver: sepolia.contracts.ensUniversalResolver.address,
  ethRegistry: "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4" as Address,
  verifiableFactory: "0xDa70306C98E97eCe36F997a21368e53298572991" as Address,
  userRegistryImpl: "0x0822d199699f0a9D378617817a1439663234a126" as Address,
  permissionedResolverImpl: "0x115eb53F0c60696633855F90b138178Fb40b2b2C" as Address,
} as const;

export const ENS_TEXT_KEYS = {
  description: "description",
  url: "url",
  agentContext: "agent-context",
  mcpEndpoint: "agent-endpoint[mcp]",
  a2aEndpoint: "agent-endpoint[a2a]",
  feature: "eth.buymychat.feature",
  price: "eth.buymychat.price",
  packPrice: "eth.buymychat.pack_price",
  tags: "eth.buymychat.tags",
  synthetic: "eth.buymychat.synthetic",
  parent: "eth.buymychat.parent",
  listings: "eth.buymychat.listings",
  hederaAccount: "eth.buymychat.hedera_account",
  hederaAsset: "eth.buymychat.hedera_asset",
} as const;

export const STANDARD_READ_KEYS: readonly string[] = [
  ENS_TEXT_KEYS.description,
  ENS_TEXT_KEYS.url,
  ENS_TEXT_KEYS.agentContext,
  ENS_TEXT_KEYS.mcpEndpoint,
  ENS_TEXT_KEYS.a2aEndpoint,
  ENS_TEXT_KEYS.feature,
  ENS_TEXT_KEYS.price,
  ENS_TEXT_KEYS.packPrice,
  ENS_TEXT_KEYS.tags,
  ENS_TEXT_KEYS.synthetic,
  ENS_TEXT_KEYS.parent,
  ENS_TEXT_KEYS.listings,
  ENS_TEXT_KEYS.hederaAccount,
  ENS_TEXT_KEYS.hederaAsset,
];

const REGISTRY_READ_ABI = parseAbi([
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function findOwner(string label) view returns (address)",
  "function findExpiry(string label) view returns (uint64)",
  "function findTokenId(string label) view returns (uint256)",
  "event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)",
]);

const RESOLVE_ABI = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes)",
]);

const DATA_RESOLVER_ABI = parseAbi([
  "function data(bytes32 node, string key) view returns (bytes)",
]);

const UNIVERSAL_RESOLVER_ABI = parseAbi([
  "function resolveWithGateways(bytes name, bytes data, string[] gateways) view returns (bytes, address)",
]);

export type EnsClientOptions = {
  rpcUrl?: string;
  transport?: Transport;
  client?: PublicClient<Transport, Chain>;
};

export type EnsRecordSnapshot = {
  resolver: Address | null;
  address: Address | null;
  texts: Record<string, string | null>;
  datas?: Record<string, Hex | null>;
};

export type EnsListingRecord = {
  ens: string;
  featureId: string | null;
  summary: string | null;
  url: string | null;
  priceUsd: string | null;
  packPriceUsd: string | null;
  tags: string[];
  synthetic: boolean;
  parent: string | null;
  agentContext: string | null;
  mcpEndpoint: string | null;
  hederaAccountId: string | null;
  hederaAssetId: string | null;
  resolver: Address | null;
  address: Address | null;
};

export type EnsAgentRecord = {
  ens: string;
  summary: string | null;
  url: string | null;
  agentContext: string | null;
  mcpEndpoint: string | null;
  a2aEndpoint: string | null;
  synthetic: boolean;
  listings: string[];
  hederaAccountId: string | null;
  hederaAssetId: string | null;
  resolver: Address | null;
  address: Address | null;
};

export type EnsPaymentPreferenceEntry = {
  chainId: number;
  address: Address | null;
};

export type EnsPaymentPreferenceInput = {
  chainId: number;
  address?: Address | null;
};

export type EnsCacheEntry<T> = {
  value: T;
  expiresAt: number;
};

export type EnsReadCache<T> = {
  getOrLoad: (key: string, loader: () => Promise<T>) => Promise<T>;
  delete: (key: string) => void;
  clear: () => void;
};

export function createEnsReadCache<T>(
  ttlMs: number = DEFAULT_ENS_CACHE_TTL_MS,
  now: () => number = () => Date.now(),
): EnsReadCache<T> {
  const entries = new Map<string, EnsCacheEntry<T>>();
  return {
    async getOrLoad(key: string, loader: () => Promise<T>): Promise<T> {
      const currentTime = now();
      const cached = entries.get(key);
      if (cached && currentTime < cached.expiresAt) {
        return cached.value;
      }
      const value = await loader();
      entries.set(key, { value, expiresAt: currentTime + ttlMs });
      return value;
    },
    delete(key: string): void {
      entries.delete(key);
    },
    clear(): void {
      entries.clear();
    },
  };
}

export function resolveEnsRpcUrl(configured?: string): string {
  const trimmed = configured?.trim();
  if (trimmed) return trimmed;
  const fromEnv = process.env.SEPOLIA_RPC_URL?.trim();
  return fromEnv || DEFAULT_SEPOLIA_RPC_URL;
}

export function createEnsPublicClient(options: EnsClientOptions = {}): PublicClient<Transport, Chain> {
  if (options.client) {
    return options.client;
  }
  return createPublicClient({
    chain: sepolia,
    transport: options.transport ?? http(resolveEnsRpcUrl(options.rpcUrl)),
  });
}

export function normalizeEnsName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("ENS name must not be empty.");
  }
  return normalize(trimmed);
}

export function splitParentAndLabel(fullName: string): { label: string; parent: string } {
  const normalized = normalizeEnsName(fullName);
  const dotIndex = normalized.indexOf(".");
  if (dotIndex <= 0 || dotIndex === normalized.length - 1) {
    throw new Error(`ENS name "${fullName}" must include a label and a parent domain.`);
  }
  return {
    label: normalized.slice(0, dotIndex),
    parent: normalized.slice(dotIndex + 1),
  };
}

export function dnsEncodeEnsName(name: string): Hex {
  return bytesToHex(packetToBytes(normalizeEnsName(name)));
}

function uintToMinimalBytes(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Chain ID must be a non-negative integer, got: ${value}`);
  }
  if (value === 0) return new Uint8Array([0]);
  let hex = value.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;
  return hexToBytes(`0x${hex}`);
}

export function hederaEntityToEvmAddress(accountId: string): Address {
  const match = accountId.trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) {
    throw new Error(`Invalid Hedera entity ID: "${accountId}"`);
  }
  const shard = BigInt(match[1]!);
  const realm = BigInt(match[2]!);
  const num = BigInt(match[3]!);
  if (shard >= 2n ** 32n || realm >= 2n ** 64n || num >= 2n ** 64n) {
    throw new Error(`Hedera entity ID out of 20-byte EVM range: "${accountId}"`);
  }
  const shardHex = shard.toString(16).padStart(8, "0");
  const realmHex = realm.toString(16).padStart(16, "0");
  const numHex = num.toString(16).padStart(16, "0");
  return getAddress(`0x${shardHex}${realmHex}${numHex}`);
}

/**
 * Encodes an ERC-7930 Chain Identifier (`eip155:<chainId>`, zero address length).
 */
export function encodeErc7930ChainId(chainId: number): Hex {
  const chainRef = uintToMinimalBytes(chainId);
  const out = new Uint8Array(6 + chainRef.length);
  // Version 1 (0x0001), ChainType EVM (0x0000)
  out[0] = 0x00;
  out[1] = 0x01;
  out[2] = 0x00;
  out[3] = 0x00;
  out[4] = chainRef.length;
  out.set(chainRef, 5);
  out[5 + chainRef.length] = 0x00;
  return bytesToHex(out);
}

/**
 * Encodes an ERC-7930 Interoperable Address for an EVM chain and 20-byte address.
 */
export function encodeErc7930EvmAddress(chainId: number, address: Address): Hex {
  const normalizedAddr = getAddress(address);
  const addrBytes = hexToBytes(normalizedAddr);
  const chainRef = uintToMinimalBytes(chainId);
  const out = new Uint8Array(6 + chainRef.length + addrBytes.length);
  out[0] = 0x00;
  out[1] = 0x01;
  out[2] = 0x00;
  out[3] = 0x00;
  out[4] = chainRef.length;
  out.set(chainRef, 5);
  out[5 + chainRef.length] = addrBytes.length;
  out.set(addrBytes, 6 + chainRef.length);
  return bytesToHex(out);
}

export function formatEnsip25Key(registryInteroperableOrAddress: string, agentId: string): string {
  const registry = registryInteroperableOrAddress.trim();
  const id = agentId.trim();
  if (!registry || !id) {
    throw new Error("ENSIP-25 key requires both registry and agentId.");
  }
  return `agent-registration[${registry}][${id}]`;
}

export function formatEnsip28AccountKey(chainId: number, index = 0): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error(`ENSIP-28 account index must be a non-negative integer, got: ${index}`);
  }
  return `account[${encodeErc7930ChainId(chainId)}][${index}]`;
}

export function encodeEnsip31PaymentPreference(entries: EnsPaymentPreferenceInput[]): Hex {
  if (entries.length === 0) return "0x";
  const parts = entries.map((entry) =>
    hexToBytes(
      entry.address
        ? encodeErc7930EvmAddress(entry.chainId, entry.address)
        : encodeErc7930ChainId(entry.chainId),
    ),
  );
  const totalLen = parts.reduce((sum, part) => sum + part.length, 0);
  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of parts) {
    combined.set(part, offset);
    offset += part.length;
  }
  return bytesToHex(combined);
}

export function decodeEnsip31PaymentPreference(encoded: Hex): EnsPaymentPreferenceEntry[] {
  const bytes = hexToBytes(encoded);
  const entries: EnsPaymentPreferenceEntry[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 6 > bytes.length) {
      throw new Error("Truncated ERC-7930 entry in payment-preference data.");
    }
    const version = (bytes[offset]! << 8) | bytes[offset + 1]!;
    const chainType = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (version !== 1 || chainType !== 0) {
      throw new Error(`Unsupported ERC-7930 entry version=${version} chainType=${chainType}`);
    }
    const chainRefLen = bytes[offset + 4]!;
    const chainRefEnd = offset + 5 + chainRefLen;
    if (chainRefEnd >= bytes.length) {
      throw new Error("Truncated ERC-7930 chain reference.");
    }
    let chainId = 0;
    for (let i = offset + 5; i < chainRefEnd; i++) {
      chainId = chainId * 256 + bytes[i]!;
    }
    const addrLen = bytes[chainRefEnd]!;
    const addrEnd = chainRefEnd + 1 + addrLen;
    if (addrEnd > bytes.length) {
      throw new Error("Truncated ERC-7930 address payload.");
    }
    const address =
      addrLen === 0 ? null : getAddress(bytesToHex(bytes.slice(chainRefEnd + 1, addrEnd)));
    entries.push({ chainId, address });
    offset = addrEnd;
  }
  return entries;
}

export function parseUsdDecimalString(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid USD decimal price: "${raw}"`);
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid USD decimal price: "${raw}"`);
  }
  return value;
}

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseCommaList(value: string | null | undefined): string[] {
  const cleaned = cleanText(value);
  if (!cleaned) return [];
  return cleaned
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseSyntheticFlag(value: string | null | undefined): boolean {
  const cleaned = cleanText(value);
  if (!cleaned) return false;
  if (cleaned === "true") return true;
  if (cleaned === "false") return false;
  throw new Error(`Invalid eth.buymychat.synthetic value: "${value}"`);
}

export function parseListingRecords(name: string, snapshot: EnsRecordSnapshot): EnsListingRecord {
  const ens = normalizeEnsName(name);
  const t = snapshot.texts;
  const priceRaw = cleanText(t[ENS_TEXT_KEYS.price]);
  const packPriceRaw = cleanText(t[ENS_TEXT_KEYS.packPrice]);
  if (priceRaw !== null) parseUsdDecimalString(priceRaw);
  if (packPriceRaw !== null) parseUsdDecimalString(packPriceRaw);

  return {
    ens,
    featureId: cleanText(t[ENS_TEXT_KEYS.feature]),
    summary: cleanText(t[ENS_TEXT_KEYS.description]),
    url: cleanText(t[ENS_TEXT_KEYS.url]),
    priceUsd: priceRaw,
    packPriceUsd: packPriceRaw,
    tags: parseCommaList(t[ENS_TEXT_KEYS.tags]),
    synthetic: parseSyntheticFlag(t[ENS_TEXT_KEYS.synthetic]),
    parent: cleanText(t[ENS_TEXT_KEYS.parent]),
    agentContext: cleanText(t[ENS_TEXT_KEYS.agentContext]),
    mcpEndpoint: cleanText(t[ENS_TEXT_KEYS.mcpEndpoint]),
    hederaAccountId: cleanText(t[ENS_TEXT_KEYS.hederaAccount]),
    hederaAssetId: cleanText(t[ENS_TEXT_KEYS.hederaAsset]),
    resolver: snapshot.resolver,
    address: snapshot.address,
  };
}

export function parseAgentRecords(name: string, snapshot: EnsRecordSnapshot): EnsAgentRecord {
  const ens = normalizeEnsName(name);
  const t = snapshot.texts;
  return {
    ens,
    summary: cleanText(t[ENS_TEXT_KEYS.description]),
    url: cleanText(t[ENS_TEXT_KEYS.url]),
    agentContext: cleanText(t[ENS_TEXT_KEYS.agentContext]),
    mcpEndpoint: cleanText(t[ENS_TEXT_KEYS.mcpEndpoint]),
    a2aEndpoint: cleanText(t[ENS_TEXT_KEYS.a2aEndpoint]),
    synthetic: parseSyntheticFlag(t[ENS_TEXT_KEYS.synthetic]),
    listings: parseCommaList(t[ENS_TEXT_KEYS.listings]),
    hederaAccountId: cleanText(t[ENS_TEXT_KEYS.hederaAccount]),
    hederaAssetId: cleanText(t[ENS_TEXT_KEYS.hederaAsset]),
    resolver: snapshot.resolver,
    address: snapshot.address,
  };
}

const defaultTextCache = createEnsReadCache<string | null>(DEFAULT_ENS_CACHE_TTL_MS);

export async function readResolverAddress(
  name: string,
  options: EnsClientOptions = {},
): Promise<Address | null> {
  const client = createEnsPublicClient(options);
  const resolver = await getEnsResolver(client, { name: normalizeEnsName(name) });
  return resolver && resolver !== zeroAddress ? resolver : null;
}

export async function readAddressRecord(
  name: string,
  options: EnsClientOptions = {},
): Promise<Address | null> {
  const client = createEnsPublicClient(options);
  return getEnsAddress(client, { name: normalizeEnsName(name) });
}

export async function readTextRecord(
  name: string,
  key: string,
  options: EnsClientOptions & { cache?: EnsReadCache<string | null> | false } = {},
): Promise<string | null> {
  const normalized = normalizeEnsName(name);
  const load = async (): Promise<string | null> => {
    const client = createEnsPublicClient(options);
    return getEnsText(client, { name: normalized, key });
  };

  if (options.cache === false) {
    return load();
  }
  const cache = options.cache ?? defaultTextCache;
  return cache.getOrLoad(`${normalized}\0${key}`, load);
}

export async function readDataRecord(
  name: string,
  key: string,
  options: EnsClientOptions = {},
): Promise<Hex | null> {
  const client = createEnsPublicClient(options);
  const normalized = normalizeEnsName(name);
  const calldata = encodeFunctionData({
    abi: DATA_RESOLVER_ABI,
    functionName: "data",
    args: [namehash(normalized), key],
  });
  const dnsName = dnsEncodeEnsName(normalized);
  const resolver = await readResolverAddress(normalized, { client });
  if (!resolver) return null;

  let rawResult: Hex;
  try {
    rawResult = await client.readContract({
      address: resolver,
      abi: RESOLVE_ABI,
      functionName: "resolve",
      args: [dnsName, calldata],
    });
  } catch {
    const [urResult] = await client.readContract({
      address: SEPOLIA_ENS_CONTRACTS.universalResolver,
      abi: UNIVERSAL_RESOLVER_ABI,
      functionName: "resolveWithGateways",
      args: [dnsName, calldata, ["x-batch-gateway:true"]],
    });
    rawResult = urResult;
  }

  if (!rawResult || rawResult === "0x") return null;
  const decoded = decodeFunctionResult({
    abi: DATA_RESOLVER_ABI,
    functionName: "data",
    data: rawResult,
  });
  return decoded === "0x" ? null : decoded;
}

export async function readRawRecords(
  name: string,
  keys: readonly string[] = STANDARD_READ_KEYS,
  options: EnsClientOptions & { dataKeys?: readonly string[]; useCache?: boolean } = {},
): Promise<EnsRecordSnapshot> {
  const client = createEnsPublicClient(options);
  const normalized = normalizeEnsName(name);
  const cacheOpt = options.useCache ? defaultTextCache : false;

  const [resolver, address, textValues, dataValues] = await Promise.all([
    readResolverAddress(normalized, { client }),
    readAddressRecord(normalized, { client }),
    Promise.all(
      keys.map(async (key) => [key, await readTextRecord(normalized, key, { client, cache: cacheOpt })] as const),
    ),
    Promise.all(
      (options.dataKeys ?? []).map(
        async (key) => [key, await readDataRecord(normalized, key, { client })] as const,
      ),
    ),
  ]);

  const texts: Record<string, string | null> = {};
  for (const [key, val] of textValues) {
    texts[key] = val;
  }
  const datas: Record<string, Hex | null> = {};
  for (const [key, val] of dataValues) {
    datas[key] = val;
  }

  return {
    resolver,
    address,
    texts,
    ...(options.dataKeys && options.dataKeys.length > 0 ? { datas } : {}),
  };
}

export async function readListing(
  name: string,
  options: EnsClientOptions & { useCache?: boolean } = {},
): Promise<EnsListingRecord | null> {
  const normalized = normalizeEnsName(name);
  const snapshot = await readRawRecords(normalized, STANDARD_READ_KEYS, options);
  const parsed = parseListingRecords(normalized, snapshot);
  const hasListingData =
    parsed.featureId !== null ||
    parsed.priceUsd !== null ||
    parsed.packPriceUsd !== null ||
    parsed.summary !== null ||
    parsed.url !== null;
  if (!parsed.resolver && !parsed.address && !hasListingData) {
    return null;
  }
  return parsed;
}

export async function readAgent(
  name: string,
  options: EnsClientOptions & { useCache?: boolean } = {},
): Promise<EnsAgentRecord | null> {
  const normalized = normalizeEnsName(name);
  const snapshot = await readRawRecords(normalized, STANDARD_READ_KEYS, options);
  const parsed = parseAgentRecords(normalized, snapshot);
  if (!parsed.resolver && !parsed.address && !parsed.agentContext && !parsed.summary) {
    return null;
  }
  return parsed;
}

export async function readListingPrices(
  name: string,
  options: EnsClientOptions = {},
): Promise<{ askPriceUsd: number | null; packPriceUsd: number | null }> {
  const [askRaw, packRaw] = await Promise.all([
    readTextRecord(name, ENS_TEXT_KEYS.price, options),
    readTextRecord(name, ENS_TEXT_KEYS.packPrice, options),
  ]);
  return {
    askPriceUsd: parseUsdDecimalString(askRaw),
    packPriceUsd: parseUsdDecimalString(packRaw),
  };
}

/**
 * Resolves the ENSv2 `UserRegistry` managing direct subnames of `name`
 * by walking from `ETHRegistry` down through each label's `getSubregistry`.
 */
export async function resolveSubregistryAddress(
  name: string,
  options: EnsClientOptions & { ethRegistry?: Address } = {},
): Promise<Address | null> {
  const client = createEnsPublicClient(options);
  const normalized = normalizeEnsName(name);
  const labels = normalized.split(".");
  if (labels.length < 2 || labels[labels.length - 1] !== "eth") {
    throw new Error(`Only .eth names are supported on Sepolia ETHRegistry, got: "${name}"`);
  }

  let registry: Address = options.ethRegistry ?? SEPOLIA_ENS_CONTRACTS.ethRegistry;
  for (let i = labels.length - 2; i >= 0; i--) {
    const label = labels[i]!;
    const subregistry = await client.readContract({
      address: registry,
      abi: REGISTRY_READ_ABI,
      functionName: "getSubregistry",
      args: [label],
    });
    if (!subregistry || subregistry === zeroAddress) {
      return null;
    }
    registry = subregistry;
  }
  return registry;
}

async function readRegisteredLabelsFromRegistry(
  client: PublicClient<Transport, Chain>,
  registry: Address,
  fromBlock?: bigint,
): Promise<string[]> {
  const event = REGISTRY_READ_ABI.find(
    (item): item is Extract<(typeof REGISTRY_READ_ABI)[number], { type: "event"; name: "LabelRegistered" }> =>
      item.type === "event" && item.name === "LabelRegistered",
  );
  if (!event) return [];
  const latestBlock = await client.getBlockNumber();
  const startBlock = fromBlock ?? (latestBlock > 40_000n ? latestBlock - 40_000n : 0n);
  const logs = await client.getLogs({
    address: registry,
    event,
    fromBlock: startBlock,
    toBlock: latestBlock,
  });
  const labels = new Set<string>();
  for (const log of logs) {
    const label = log.args.label;
    if (typeof label === "string" && label.trim().length > 0) {
      labels.add(label.trim());
    }
  }
  return [...labels];
}

export async function discoverSubnames(
  parentName: string = process.env.ENS_PARENT_NAME?.trim() || DEFAULT_ENS_PARENT_NAME,
  options: EnsClientOptions & { fromBlock?: bigint; recursive?: boolean } = {},
): Promise<string[]> {
  const client = createEnsPublicClient(options);
  const parent = normalizeEnsName(parentName);
  const discovered = new Set<string>();

  const indexed = parseCommaList(
    await readTextRecord(parent, ENS_TEXT_KEYS.listings, { client, cache: false }).catch(() => null),
  );
  for (const candidate of indexed) {
    discovered.add(normalizeEnsName(candidate));
  }

  const subregistry = await resolveSubregistryAddress(parent, { client }).catch(() => null);
  if (subregistry) {
    const labels = await readRegisteredLabelsFromRegistry(client, subregistry, options.fromBlock).catch(
      () => [],
    );
    for (const label of labels) {
      const child = normalizeEnsName(`${label}.${parent}`);
      discovered.add(child);
      if (options.recursive !== false) {
        const nested = await discoverSubnames(child, {
          client,
          fromBlock: options.fromBlock,
          recursive: true,
        });
        for (const nestedName of nested) {
          discovered.add(nestedName);
        }
      }
    }
  }

  return [...discovered].sort();
}

export async function listListings(
  options: EnsClientOptions & { parentName?: string; fromBlock?: bigint; useCache?: boolean } = {},
): Promise<EnsListingRecord[]> {
  const client = createEnsPublicClient(options);
  const parentName =
    options.parentName?.trim() ||
    process.env.ENS_PARENT_NAME?.trim() ||
    DEFAULT_ENS_PARENT_NAME;
  const candidates = await discoverSubnames(parentName, {
    client,
    fromBlock: options.fromBlock,
    recursive: true,
  });
  const records = await Promise.all(
    candidates.map((name) => readListing(name, { client, useCache: options.useCache })),
  );
  return records.filter(
    (rec): rec is EnsListingRecord =>
      rec !== null && (rec.featureId !== null || rec.priceUsd !== null || rec.packPriceUsd !== null),
  );
}
