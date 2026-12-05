import "server-only";
import { createHash, randomUUID } from "node:crypto";
import {
  BaseError,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  isAddressEqual,
  isHex,
  maxUint64,
  parseAbi,
  toFunctionSelector,
  TransactionReceiptNotFoundError,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { SIGNATURE_MAX_AGE_SECONDS } from "@buymychat/vault";
import { claimSigner, type NameClaim } from "@buymychat/wallet/approval";
import { HttpError } from "./auth.ts";
import type { Row, Sql } from "./db.ts";
import {
  buildDeployUserRegistryCalldata,
  createEnsPublicClient,
  DEFAULT_ENS_PARENT_NAME,
  deriveDeterministicSalt,
  dnsEncodeEnsName,
  ETH_COIN_TYPE,
  parseEnsOwnerPrivateKey,
  REGISTRY_ROLES,
  RESOLVER_ROLES,
  resolveEnsRpcUrl,
  resolveSubregistryAddress,
  SEPOLIA_ENS_CONTRACTS,
  sepoliaFees,
} from "./ens.ts";
import { respond, type HandlerResult } from "./publish.ts";

// Free names (BMC-59, Agent context §7.16). Everyone onboards with their own <label>.buymychat.eth, claimed with one
// MetaMask signature. Our registrar key (ENS_REGISTRAR_PRIVATE_KEY) registers it and pays the gas. That key holds only
// the registrar role on buymychat.eth's registry, never the team wallet (names-registrar.ts grants it).

/** The name every user's name sits under. */
export const NAMES_PARENT = process.env.ENS_PARENT_NAME?.trim() || DEFAULT_ENS_PARENT_NAME;

/** Is this a user's own name, exactly one label under NAMES_PARENT? Expects a normalized name. */
export function isFreeName(name: string): boolean {
  const label = name.endsWith(`.${NAMES_PARENT}`) ? name.slice(0, -NAMES_PARENT.length - 1) : "";
  return label !== "" && !label.includes(".");
}

/** On the name's own resolver the wallet may set text records, and let others (its devices) do so. Nothing else. */
export const FREE_NAME_RESOLVER_ROLES = RESOLVER_ROLES.ROLE_SET_TEXT | RESOLVER_ROLES.ROLE_SET_TEXT_ADMIN;

/**
 * On the name itself the wallet may only change its subregistry. It gets no ROLE_SET_RESOLVER, because a new resolver
 * would bring a new ETH address, and every sale pays that address. No transfer or unregister either.
 */
export const FREE_NAME_ROLES = REGISTRY_ROLES.ROLE_SET_SUBREGISTRY | REGISTRY_ROLES.ROLE_SET_SUBREGISTRY_ADMIN;

const resolverAbi = parseAbi([
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
]);
const registryAbi = parseAbi([
  "function findOwner(string label) view returns (address)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
]);
const factoryAbi = parseAbi([
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
]);

/**
 * The name's resolver setup: its ETH address is the wallet, and the wallet gets text-record roles only.
 * PermissionedResolver.initialize skips role checks, so the address is set without anyone ever holding the address or
 * upgrade role. Nobody, us included, can change it afterwards.
 */
export function lockedResolverInit(name: string, wallet: Address): Hex {
  return encodeFunctionData({
    abi: resolverAbi,
    functionName: "initialize",
    args: [
      [{ account: wallet, roleBitmap: FREE_NAME_RESOLVER_ROLES }],
      [encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [dnsEncodeEnsName(name), ETH_COIN_TYPE, wallet] })],
    ],
  });
}

/** The name is an ERC-1155 token, so minting it calls the wallet's receiver hook if the wallet has code (EIP-7702). */
const ERC1155_INVALID_RECEIVER = toFunctionSelector("ERC1155InvalidReceiver(address)");

function revertData(error: unknown): Hex | undefined {
  const found = error instanceof BaseError ? error.walk((e) => typeof (e as { data?: unknown }).data === "string") : null;
  return (found as { data?: Hex } | null)?.data;
}

export type ChainTx = { to: Address; data: Hex };
export type TxStatus = "success" | "reverted" | "pending";

/** The chain side of a claim. Tests swap in a stand-in. */
export type NameChain = {
  /** The wallet that holds <label>.buymychat.eth, or null if the label is free. */
  ownerOf(label: string): Promise<Address | null>;
  /** The transactions that give the wallet its name, skipping any part an earlier try already put on chain. */
  plan(label: string, wallet: Address): Promise<ChainTx[]>;
  /** The registrar key's next nonce, counting transactions still in the mempool. */
  pendingNonce(): Promise<number>;
  send(tx: ChainTx, nonce: number): Promise<Hex>;
  /** A transaction the node doesn't know (yet) counts as pending: right after a send, a node may not have seen it. */
  status(hash: Hex): Promise<TxStatus>;
};

/** The real chain: Sepolia, signed by ENS_REGISTRAR_PRIVATE_KEY. Reads nothing until a claim comes in. */
export function freeNameChain(options: { privateKey?: string; rpcUrl?: string } = {}): NameChain {
  const client = createEnsPublicClient(options);
  let registrar: PrivateKeyAccount | undefined;
  const account = () => {
    const key = options.privateKey ?? process.env.ENS_REGISTRAR_PRIVATE_KEY;
    if (!key?.trim()) throw new HttpError(503, "Free names aren't open yet. Try again later.");
    return (registrar ??= privateKeyToAccount(parseEnsOwnerPrivateKey(key)));
  };
  let parentRegistry: Promise<Address> | undefined;
  const registry = () =>
    (parentRegistry ??= resolveSubregistryAddress(NAMES_PARENT, { client })
      .then((address) => {
        if (!address) throw new Error(`${NAMES_PARENT} has no registry on Sepolia`);
        return address;
      })
      .catch((error: unknown) => {
        parentRegistry = undefined;
        throw error;
      }));
  const ownerOf = async (label: string) => {
    const owner = await client.readContract({ address: await registry(), abi: registryAbi, functionName: "findOwner", args: [label] });
    return owner === zeroAddress ? null : owner;
  };
  const hasCode = async (address: Address) => ((await client.getCode({ address })) ?? "0x") !== "0x";
  const factory = SEPOLIA_ENS_CONTRACTS.verifiableFactory;

  return {
    ownerOf,
    async plan(label, wallet) {
      const name = `${label}.${NAMES_PARENT}`;
      // The salts name the wallet, so contracts an unfinished claim left behind are only ever reused for that wallet.
      const salt = (part: string) => deriveDeterministicSalt(`buymychat:free-name-${part}:${wallet.toLowerCase()}`, name);
      const predict = (part: string) =>
        client.readContract({ address: factory, abi: factoryAbi, functionName: "predictProxyAddress", args: [account().address, salt(part)] });
      const deploy = (implementation: Address, part: string, init: Hex): ChainTx => ({
        to: factory,
        data: encodeFunctionData({ abi: factoryAbi, functionName: "deployProxy", args: [implementation, salt(part), init] }),
      });
      const [resolver, subregistry] = await Promise.all([predict("resolver"), predict("registry")]);
      const [resolverDone, subregistryDone, holder] = await Promise.all([hasCode(resolver), hasCode(subregistry), ownerOf(label)]);
      if (holder && !isAddressEqual(holder, wallet)) throw new HttpError(409, `${name} is taken.`);

      const txs: ChainTx[] = [];
      if (!resolverDone) txs.push(deploy(SEPOLIA_ENS_CONTRACTS.permissionedResolverImpl, "resolver", lockedResolverInit(name, wallet)));
      // The wallet's own registry for its listing and project names, with every role on it.
      if (!subregistryDone) txs.push(deploy(SEPOLIA_ENS_CONTRACTS.userRegistryImpl, "registry", buildDeployUserRegistryCalldata(wallet)));
      if (!holder) {
        // register stores the two addresses without calling them, so it can go in the same block as the deploys.
        const args = [label, wallet, subregistry, resolver, FREE_NAME_ROLES, maxUint64] as const;
        const register: ChainTx = { to: await registry(), data: encodeFunctionData({ abi: registryAbi, functionName: "register", args }) };
        // Simulated first, so a claim that can't succeed spends no gas on its contracts.
        await client.call({ account: account().address, ...register }).catch((error: unknown) => {
          if (revertData(error)?.startsWith(ERC1155_INVALID_RECEIVER)) {
            throw new HttpError(400, "This wallet can't hold an ENS name: its smart-account code refuses ERC-1155 tokens. Use a plain MetaMask account.");
          }
          throw error;
        });
        txs.push(register);
      }
      return txs;
    },
    pendingNonce: () => client.getTransactionCount({ address: account().address, blockTag: "pending" }),
    async send(tx, nonce) {
      const fees = await sepoliaFees(client).catch((error: Error) => {
        throw new HttpError(503, error.message);
      });
      const wallet = createWalletClient({ account: account(), chain: sepolia, transport: http(resolveEnsRpcUrl(options.rpcUrl)) });
      return wallet.sendTransaction({ ...tx, nonce, ...fees });
    },
    async status(hash) {
      try {
        const receipt = await client.getTransactionReceipt({ hash });
        return receipt.status === "success" ? "success" : "reverted";
      } catch (error) {
        if (error instanceof TransactionReceiptNotFoundError) return "pending";
        throw error;
      }
    },
  };
}

// --- POST /api/names ---

/** Each claim costs us Sepolia gas. */
export const CLAIM_LIMITS = { perIpPerDay: 5, perDay: 200 };
const RESERVED_LABELS = new Set(["broker", "governed", "www", "api", "kunal", "tyra"]);
/** How long a claim waits for another claim's sends, and then for its own transactions to be mined. */
export const CLAIM_TIMING = { lockWaitMs: 20_000, settleMs: 60_000, pollMs: 3_000 };

export type ClaimDeps = { sql: Sql; chain: NameChain; ip: string; timing?: typeof CLAIM_TIMING };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseClaim(request: unknown): NameClaim {
  const r = (request ?? {}) as Record<string, unknown>;
  if (typeof r.owner !== "string" || !isAddress(r.owner) || !Number.isSafeInteger(r.signedAt) || !isHex(r.signature)) {
    throw new HttpError(400, "Expected { label, owner, signedAt, signature } from ClaimName");
  }
  const label = r.label;
  let normalized: string | undefined;
  try {
    normalized = typeof label === "string" ? normalize(label) : undefined;
  } catch {
    // not a valid ENS label
  }
  const length = typeof label === "string" ? [...label].length : 0;
  if (typeof label !== "string" || normalized !== label || label.includes(".") || length < 3 || length > 32) {
    throw new HttpError(400, "A label is one normalized ENS label of 3 to 32 characters, such as alice.");
  }
  if (RESERVED_LABELS.has(label)) throw new HttpError(400, `${label} is reserved. Pick another label.`);
  return { label, owner: getAddress(r.owner), signedAt: r.signedAt as number, signature: r.signature };
}

/** Waits until every transaction is mined, one reverts, or time runs out ("pending"). */
async function settle(chain: NameChain, hashes: Hex[], waitMs: number, pollMs: number): Promise<TxStatus> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const statuses = await Promise.all(hashes.map((hash) => chain.status(hash)));
    if (statuses.includes("reverted")) return "reverted";
    if (statuses.every((status) => status === "success")) return "success";
    if (Date.now() >= deadline) return "pending";
    await sleep(pollMs);
  }
}

/**
 * Sends a claim's transactions while holding the registrar lease (name_registrar), so two claims on two server
 * instances never use the same nonce. The lease is held only while sending, a second or two, not while mining.
 */
async function sendInTurn(sql: Sql, chain: NameChain, txs: ChainTx[], lockWaitMs: number): Promise<Hex[]> {
  const token = randomUUID();
  const deadline = Date.now() + lockWaitMs;
  let lease: Row | undefined;
  while (
    !([lease] = await sql.query(
      `UPDATE name_registrar SET locked_by = $1, locked_until = now() + interval '60 seconds'
       WHERE id = 1 AND locked_until <= now()
       RETURNING next_nonce, nonce_at > now() - interval '2 minutes' AS fresh`,
      [token],
    ))[0]
  ) {
    if (Date.now() >= deadline) throw new HttpError(503, "Busy registering other names. Try again in a minute.");
    await sleep(500);
  }
  const hashes: Hex[] = [];
  let nonce: number | null = null;
  try {
    // The node's pending count can lag right after the previous claim's sends, so a recent nonce we stored wins.
    // After two minutes the chain's count wins again, so a dropped transaction can't leave a gap forever.
    const pending = await chain.pendingNonce();
    nonce = lease!.fresh ? Math.max(pending, Number(lease!.next_nonce)) : pending;
    for (const tx of txs) {
      hashes.push(await chain.send(tx, nonce));
      nonce += 1;
    }
    return hashes;
  } finally {
    if (nonce === null) {
      await sql.query("UPDATE name_registrar SET locked_until = now() WHERE id = 1 AND locked_by = $1", [token]);
    } else {
      await sql.query("UPDATE name_registrar SET locked_until = now(), next_nonce = $2, nonce_at = now() WHERE id = 1 AND locked_by = $1", [token, nonce]);
    }
  }
}

/**
 * Registers <label>.buymychat.eth for the wallet that signed ClaimName. Answers { name, txHash } once it's on chain, or
 * { name, txHash, pending: true } if mining takes longer than this request may; posting the same claim again then
 * answers with its state. One name per wallet, a label is never issued twice, and claims are rate limited.
 */
async function registerClaim(request: unknown, deps: ClaimDeps): Promise<Record<string, unknown>> {
  const { sql, chain } = deps;
  const timing = deps.timing ?? CLAIM_TIMING;
  const claim = parseClaim(request);
  const name = `${claim.label}.${NAMES_PARENT}`;
  const age = Math.floor(Date.now() / 1000) - claim.signedAt;
  if (age > SIGNATURE_MAX_AGE_SECONDS || age < -60) {
    throw new HttpError(403, "The signature is too old or from the future. Sign the claim again.");
  }
  const signer = await claimSigner(claim);
  if (!signer || !isAddressEqual(signer, claim.owner)) throw new HttpError(403, "The claim is not signed by the wallet it names.");
  const owner = claim.owner.toLowerCase();

  // A claim that died before it sent anything holds its label and wallet for five minutes at most.
  await sql.query("DELETE FROM name_claims WHERE tx_hash IS NULL AND created_at < now() - interval '5 minutes'");
  const rows = await sql.query(
    "SELECT label, owner, tx_hash, created_at < now() - interval '10 minutes' AS stale FROM name_claims WHERE label = $1 OR owner = $2",
    [claim.label, owner],
  );
  const mine = rows.find((row) => row.label === claim.label && row.owner === owner);
  if (mine?.tx_hash) {
    const txHash = String(mine.tx_hash) as Hex;
    const status = await chain.status(txHash);
    if (status === "success") return { name, txHash };
    if (status === "pending" && !mine.stale) return { name, txHash, pending: true };
    // Reverted, or still unknown after ten minutes, so the network dropped it: start over. Contracts already on chain
    // are reused, and anything left in flight fails harmlessly.
    await sql.query("DELETE FROM name_claims WHERE label = $1 AND owner = $2", [claim.label, owner]);
  } else if (mine) {
    throw new HttpError(409, `${name} is being registered for this wallet. Try again in a minute.`);
  } else {
    const held = rows.find((row) => row.owner === owner);
    if (held) throw new HttpError(409, `${claim.owner} already has ${String(held.label)}.${NAMES_PARENT}. Connect with that name.`);
    if (rows.length > 0) throw new HttpError(409, `${name} is taken.`);
  }

  const ipHash = createHash("sha256").update(`buymychat:name-claim:${deps.ip}`).digest("hex");
  // shortcut: counted before the insert, so a burst of parallel claims can pass a limit by a few; the lease queue and
  // the registrar key's small balance bound the cost. Count inside the insert if claims ever cost real money.
  const [counts] = await sql.query(
    `SELECT count(*) FILTER (WHERE ip_hash = $1) AS ip, count(*) AS total FROM name_claims WHERE created_at > now() - interval '1 day'`,
    [ipHash],
  );
  if (Number(counts?.ip) >= CLAIM_LIMITS.perIpPerDay) throw new HttpError(429, "Too many names claimed from this network today. Try again tomorrow.");
  if (Number(counts?.total) >= CLAIM_LIMITS.perDay) throw new HttpError(429, "Today's free names are all claimed. Try again tomorrow.");

  const holder = await chain.ownerOf(claim.label);
  if (holder) {
    throw new HttpError(409, isAddressEqual(holder, claim.owner) ? `${name} is already yours. Connect with it.` : `${name} is taken.`);
  }
  const inserted = await sql.query(
    "INSERT INTO name_claims (label, owner, ip_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING label",
    [claim.label, owner, ipHash],
  );
  if (inserted.length === 0) throw new HttpError(409, `${name}, or a name for this wallet, was just claimed.`);

  try {
    const hashes = await sendInTurn(sql, chain, await chain.plan(claim.label, claim.owner), timing.lockWaitMs);
    const txHash = hashes.at(-1)!;
    await sql.query("UPDATE name_claims SET tx_hash = $1 WHERE label = $2", [txHash, claim.label]);
    const status = await settle(chain, hashes, timing.settleMs, timing.pollMs);
    if (status === "reverted") throw new Error(`a transaction for ${name} reverted`);
    console.log(`name claim ${status} name=${name} tx=${txHash}`);
    return status === "pending" ? { name, txHash, pending: true } : { name, txHash };
  } catch (error) {
    await sql.query("DELETE FROM name_claims WHERE label = $1 AND owner = $2", [claim.label, owner]);
    if (error instanceof HttpError) throw error;
    // viem's full message can carry the RPC URL and its key; log the short one.
    console.error(`name claim failed name=${name}:`, error instanceof BaseError ? error.shortMessage : error instanceof Error ? error.message : "unknown error");
    throw new HttpError(502, "Registering the name on Sepolia failed. Try again in a minute.");
  }
}

/** POST /api/names: 200 when the name is on chain, 202 while its transactions are still being mined. */
export async function handleClaimName(request: unknown, deps: ClaimDeps): Promise<HandlerResult> {
  const result = await respond("claim name", () => registerClaim(request, deps));
  return result.body.pending ? { ...result, status: 202 } : result;
}
