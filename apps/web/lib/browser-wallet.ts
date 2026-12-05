import { getAddress, type Address, type Hex } from "viem";
import { normalize } from "viem/ens";
import {
  DEVICE_DOMAIN,
  DEVICE_TYPES,
  clearBrowserDevice,
  loadOrCreateBrowserDevice,
  saveBrowserDevice,
  type BrowserDevice,
  type DeviceApproval,
} from "@buymychat/wallet/browser";

export type WalletTransaction = { to: Address; data?: Hex; value?: Hex };

type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: "accountsChanged" | "chainChanged", listener: (...args: unknown[]) => void): void;
  removeListener?(event: "accountsChanged" | "chainChanged", listener: (...args: unknown[]) => void): void;
};

declare global {
  interface Window {
    ethereum?: EthereumProvider;
  }
}

export class BrowserDeviceRotationError extends Error {
  constructor(message: string, readonly device: BrowserDevice) {
    super(message);
    this.name = "BrowserDeviceRotationError";
  }
}

export function getEthereumProvider(): EthereumProvider {
  if (!window.ethereum) throw new Error("Install MetaMask to connect a wallet.");
  return window.ethereum;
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

function typedData(primaryType: "AuthorizeDevice" | "RevokeDevice", message: Record<string, string>) {
  return {
    domain: DEVICE_DOMAIN,
    types: {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }],
      [primaryType]: DEVICE_TYPES[primaryType],
    },
    primaryType,
    message,
  };
}

export async function authorizeBrowserDevice(owner: Address, nameInput: string): Promise<BrowserDevice> {
  const name = normalize(nameInput.trim());
  if (!name) throw new Error("Enter the ENS name this browser device will act for.");
  const device = await loadOrCreateBrowserDevice();
  const expiresAt = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
  const data = typedData("AuthorizeDevice", {
    owner,
    device: device.address,
    expiresAt: String(expiresAt),
  });
  const signature = await getEthereumProvider().request({
    method: "eth_signTypedData_v4",
    params: [owner, JSON.stringify(data)],
  }) as Hex;
  const approval: DeviceApproval = { owner, device: device.address, expiresAt, signature };
  const response = await fetch("/api/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...approval, name }),
  });
  const body = await response.json().catch(() => ({})) as { error?: unknown };
  if (response.status === 409 || response.status === 410) {
    await clearBrowserDevice();
    const freshDevice = await loadOrCreateBrowserDevice();
    throw new BrowserDeviceRotationError(
      response.status === 410
        ? "This browser key was removed. A new key was created; approve it to continue."
        : "This browser key is already linked to another owner. A new key was created; approve it to continue.",
      freshDevice,
    );
  }
  if (!response.ok) {
    if (response.status === 403) throw new Error("That MetaMask account does not control this ENS name.");
    throw new Error(typeof body.error === "string" ? body.error : `Device approval failed (HTTP ${response.status}).`);
  }

  const saved: BrowserDevice = { ...device, name, approval };
  await saveBrowserDevice(saved);
  return saved;
}

/** Re-checks a saved approval with the API before the browser relies on it for wallet actions. */
export async function confirmBrowserDeviceRegistration(device: BrowserDevice): Promise<void> {
  if (!device.approval || !device.name) throw new Error("Approve this browser device before continuing.");
  const response = await fetch("/api/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...device.approval, name: device.name }),
  });
  const body = await response.json().catch(() => ({})) as { error?: unknown };
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : `BuyMyChat could not confirm this browser (HTTP ${response.status}).`);
  }
}

export async function revokeBrowserDevice(owner: Address, device: Address): Promise<void> {
  const signedAt = Math.floor(Date.now() / 1000);
  const data = typedData("RevokeDevice", { owner, device, signedAt: String(signedAt) });
  const signature = await getEthereumProvider().request({
    method: "eth_signTypedData_v4",
    params: [owner, JSON.stringify(data)],
  }) as Hex;
  const response = await fetch("/api/devices/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner, device, signedAt, signature }),
  });
  const body = await response.json().catch(() => ({})) as { error?: unknown };
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : `Device removal failed (HTTP ${response.status}).`);
}
