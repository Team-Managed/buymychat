import { getAddress, isAddressEqual, isHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize } from "viem/ens";
import {
  claimName,
  ClaimRefused,
  clearBrowserDevice,
  DEVICE_DOMAIN,
  DEVICE_TYPES,
  loadOrCreateBrowserDevice,
  saveBrowserDevice,
  type BrowserDevice,
  type ClaimStage,
  type DeviceApproval,
} from "@buymychat/wallet/browser";

export type WalletTransaction = { to: Address; data?: Hex; value?: Hex };

export type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: "accountsChanged" | "chainChanged", listener: (...args: unknown[]) => void): void;
  removeListener?(event: "accountsChanged" | "chainChanged", listener: (...args: unknown[]) => void): void;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}
export function getEthereumProvider(): EthereumProvider {
  if (!window.ethereum) throw new Error("Install MetaMask to connect a wallet.");
  return window.ethereum;
}

export async function switchMetaMaskToSepolia(): Promise<EthereumProvider> {
  const ethereum = getEthereumProvider();
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
  } catch (error) {
    const code = (error as { code?: number }).code;
    const message = error instanceof Error ? error.message : String(error);
    if (code !== 4902 && !/unrecognized chain id/i.test(message)) throw error;
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: "0xaa36a7",
        chainName: "Sepolia",
        nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
        blockExplorerUrls: ["https://sepolia.etherscan.io"],
      }],
    });
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
  }
  return ethereum;
}

export async function connectMetaMask(): Promise<Address> {
  const ethereum = getEthereumProvider();
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x128" }] });
  } catch (error) {
    const code = (error as { code?: number }).code;
    const message = error instanceof Error ? error.message : String(error);
    if (code !== 4902 && !/unrecognized chain id/i.test(message)) throw error;
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: "0x128",
        chainName: "Hedera Testnet",
        nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
        rpcUrls: ["https://testnet.hashio.io/api"],
        blockExplorerUrls: ["https://hashscan.io/testnet"],
      }],
    });
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x128" }] });
  }
  const accounts = await ethereum.request({ method: "eth_requestAccounts" }) as string[];
  if (!accounts[0]) throw new Error("MetaMask did not return an account.");
  return getAddress(accounts[0]);
}

export async function currentMetaMaskAccount(): Promise<Address | null> {
  const ethereum = getEthereumProvider();
  const chainId = await ethereum.request({ method: "eth_chainId" });
  if (String(chainId).toLowerCase() !== "0x128") return null;
  const accounts = await ethereum.request({ method: "eth_accounts" }) as string[];
  return accounts[0] ? getAddress(accounts[0]) : null;
}

/** Hedera's relay needs its exact fixed gas price and estimate; MetaMask's padded fee reserve can otherwise fail. */
export async function sendHederaTransaction(from: Address, transaction: WalletTransaction): Promise<string> {
  const ethereum = getEthereumProvider();
  const rpcTransaction = { from, ...transaction };
  const [gas, maxFeePerGas] = await Promise.all([
    ethereum.request({ method: "eth_estimateGas", params: [rpcTransaction] }),
    ethereum.request({ method: "eth_gasPrice" }),
  ]);
  const hash = await ethereum.request({
    method: "eth_sendTransaction",
    params: [{ ...rpcTransaction, gas, maxFeePerGas, maxPriorityFeePerGas: "0x0" }],
  });
  if (typeof hash !== "string") throw new Error("MetaMask did not return a transaction hash.");
  return hash;
}

export async function waitForHederaReceipt(hash: string): Promise<void> {
  const ethereum = getEthereumProvider();
  for (let attempt = 0; attempt < 40; attempt++) {
    const receipt = await ethereum.request({ method: "eth_getTransactionReceipt", params: [hash] }) as { status?: string } | null;
    if (receipt) {
      if (receipt.status !== "0x1") throw new Error("The Hedera transaction failed. Check MetaMask's activity tab.");
      return;
    }
    if (attempt < 39) await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error("No transaction receipt after two minutes. Check MetaMask's activity tab.");
}

function typedData(message: Record<string, string>) {
  return {
    domain: DEVICE_DOMAIN,
    types: {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }],
      AuthorizeDevice: DEVICE_TYPES.AuthorizeDevice,
    },
    primaryType: "AuthorizeDevice",
    message,
  };
}

function serializeTypedData(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => typeof item === "bigint" ? item.toString() : item);
}

/** POST /api/devices refused this browser's connection (Agent context §7.15, step 2). */
export class DeviceRefused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const REFUSALS: Record<number, string> = {
  403: "Your ENS name's ETH address isn't this MetaMask account. Use the buymychat name you claimed with it.",
  409: "This browser is connected to another MetaMask account. Switch to that account, or disconnect this browser with it first.",
  410: "This browser's key was disconnected. Connect again to make a new one.",
};

// Same-origin on purpose: the route has no CORS, and the app serves it itself.
// Without a name the reply names the wallet's own <label>.buymychat.eth, or null (BMC-90).
async function registerApproval(approval: DeviceApproval, name?: string): Promise<{ name?: string | null }> {
  const response = await fetch("/api/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...approval, ...(name ? { name } : {}) }),
  });
  if (response.ok) return await response.json().catch(() => ({})) as { name?: string | null };
  const body = await response.json().catch(() => ({})) as { error?: string };
  throw new DeviceRefused(response.status, REFUSALS[response.status] ?? body.error ?? `Connecting failed (HTTP ${response.status}).`);
}

/** A <label>.buymychat.eth name as the API takes it. */
function buymychatName(nameInput: string): string {
  const name = normalize(nameInput.trim());
  if (!/^[a-z0-9-]+\.buymychat\.eth$/.test(name)) throw new Error("Use your <name>.buymychat.eth name.");
  return name;
}

/**
 * Connects this browser as a device: MetaMask signs AuthorizeDevice once, and POST /api/devices registers it. A name is
 * needed only to sell (BMC-90): without one the browser connects for the wallet and picks up the wallet's own name if it
 * has one. A key the server says was disconnected (410) is replaced by a new one, which takes one more signature.
 */
export async function connectBrowserDevice(owner: Address, nameInput?: string): Promise<BrowserDevice> {
  const name = nameInput?.trim() ? buymychatName(nameInput) : undefined;
  for (let attempt = 0; ; attempt++) {
    const device = await loadOrCreateBrowserDevice();
    if (device.pocketOwner && !isAddressEqual(device.pocketOwner, owner)) throw new DeviceRefused(409, REFUSALS[409]!);
    const expiresAt = Math.floor(Date.now() / 1000) + 364 * 24 * 60 * 60; // under the server's one-year cap
    const signature = await getEthereumProvider().request({
      method: "eth_signTypedData_v4",
      params: [owner, serializeTypedData(typedData({ owner, device: device.address, expiresAt: String(expiresAt) }))],
    });
    if (!isHex(signature)) throw new Error("MetaMask did not return a valid signature.");
    const approval: DeviceApproval = { owner, device: device.address, expiresAt, signature };
    let registered: { name?: string | null };
    try {
      registered = await registerApproval(approval, name);
    } catch (error) {
      if (error instanceof DeviceRefused && error.status === 410 && attempt === 0) {
        await clearBrowserDevice();
        continue;
      }
      throw error;
    }
    const actsFor = name ?? registered.name ?? device.name;
    const saved: BrowserDevice = { ...device, ...(actsFor ? { name: actsFor } : {}), pocketOwner: device.pocketOwner ?? owner, approval };
    await saveBrowserDevice(saved);
    return saved;
  }
}

export type ConnectionState = "connected" | "not-connected" | "refused";

/**
 * There's no device read API, so this re-sends the saved approval: the server answers 200 for the same wallet and
 * changes nothing, 410 when the key was disconnected and 409 when another wallet holds it.
 */
export async function checkBrowserConnection(device: BrowserDevice | null): Promise<{ state: ConnectionState; reason?: string; device?: BrowserDevice }> {
  const approval = device?.approval;
  if (!device || !approval || approval.expiresAt <= Math.floor(Date.now() / 1000) || !isAddressEqual(approval.device, device.address)) {
    return { state: "not-connected" };
  }
  try {
    const registered = await registerApproval(approval, device.name);
    // A browser connected without a name picks up the one its wallet claimed since, in any client (BMC-90).
    if (!device.name && registered.name) {
      const named = { ...device, name: registered.name };
      await saveBrowserDevice(named);
      return { state: "connected", device: named };
    }
    return { state: "connected" };
  } catch (error) {
    if (!(error instanceof DeviceRefused)) throw error;
    if (error.status === 410) await clearBrowserDevice();
    return { state: "refused", reason: error.message };
  }
}

/**
 * Gives a browser connected without a name the wallet's name, to sell (BMC-90). It re-sends the saved approval with the
 * name, so MetaMask asks for nothing; the API checks that the name's ETH address is the approving wallet.
 */
export async function nameBrowserDevice(device: BrowserDevice, nameInput: string): Promise<BrowserDevice> {
  if (!device.approval) throw new Error("Connect this browser first.");
  const name = buymychatName(nameInput);
  await registerApproval(device.approval, name);
  const named = { ...device, name };
  await saveBrowserDevice(named);
  return named;
}

const CLAIM_REFUSALS: Record<number, string> = {
  400: "That name can't be claimed. Use 3 or more lowercase letters, numbers or hyphens, and avoid reserved names.",
  403: "The claim signature was refused. Try again.",
  409: "That name is taken, or this wallet already has a buymychat name. Use the one you have.",
  429: "Too many claims right now. Wait a minute and try again.",
  502: "The name couldn't be registered on Sepolia. Try again.",
  503: "Free names can't be claimed right now.",
};

/**
 * Claims <label>.buymychat.eth for this wallet with one MetaMask signature, through BMC-59's claimName: our server
 * registers it, pays the gas and locks the name's ETH address to the wallet. It takes about 15 to 30 seconds.
 */
export async function claimBuymychatName(label: string, owner: Address, onProgress?: (stage: ClaimStage) => void): Promise<{ name: string; txHash: string }> {
  try {
    return await claimName({
      apiUrl: "", // same origin
      label,
      owner,
      onProgress,
      sign: async (typedData) => {
        const signature = await getEthereumProvider().request({ method: "eth_signTypedData_v4", params: [owner, serializeTypedData(typedData)] });
        if (!isHex(signature)) throw new Error("MetaMask did not return a valid signature.");
        return signature;
      },
    });
  } catch (error) {
    if (error instanceof ClaimRefused && CLAIM_REFUSALS[error.status]) throw new Error(CLAIM_REFUSALS[error.status]);
    throw error;
  }
}

/**
 * Disconnecting, last step: this browser signs RevokeDevice with its own key, the API refuses the key from then on,
 * and the key is deleted here. The browser version of vault logout's revokeThisDevice, which is Node-only.
 */
export async function revokeBrowserDevice(device: BrowserDevice): Promise<void> {
  if (device.approval) {
    const revocation = { owner: device.approval.owner, device: device.address, signedAt: Math.floor(Date.now() / 1000) };
    const signature = await privateKeyToAccount(device.privateKey).signTypedData({
      domain: DEVICE_DOMAIN,
      types: DEVICE_TYPES,
      primaryType: "RevokeDevice",
      message: { ...revocation, signedAt: BigInt(revocation.signedAt) },
    });
    const response = await fetch("/api/devices/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...revocation, signature }),
    });
    // 404: the server never had this device, so there's nothing to revoke.
    if (!response.ok && response.status !== 404) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(body.error ?? `Disconnecting failed (HTTP ${response.status}).`);
    }
  }
  await clearBrowserDevice();
}
