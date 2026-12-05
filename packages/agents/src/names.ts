import "server-only";
import {
  BaseError,
  createWalletClient,
  encodeFunctionData,
  http,
  isAddressEqual,
  maxUint64,
  parseAbi,
  toFunctionSelector,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { HttpError } from "./auth.ts";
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

// Free names (BMC-59, Agent context §7.16). Everyone onboards with their own <label>.buymychat.eth, claimed with one
// MetaMask signature. Our registrar key (ENS_REGISTRAR_PRIVATE_KEY) registers it and pays the gas. That key holds only
// the registrar role on buymychat.eth's registry, never the team wallet (names-registrar.ts grants it).

/** The name every user's name sits under. */
export const NAMES_PARENT = process.env.ENS_PARENT_NAME?.trim() || DEFAULT_ENS_PARENT_NAME;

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
  /** A transaction the network dropped counts as reverted. */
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
        if (!(error instanceof TransactionReceiptNotFoundError)) throw error;
      }
      try {
        await client.getTransaction({ hash });
        return "pending";
      } catch (error) {
        if (error instanceof TransactionNotFoundError) return "reverted";
        throw error;
      }
    },
  };
}
