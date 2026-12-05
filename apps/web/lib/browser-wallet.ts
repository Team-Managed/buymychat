import { getAddress, isAddressEqual, isHex, type Address, type Hex } from "viem";
import { normalize } from "viem/ens";
import type { TypedDataSigner } from "@buymychat/vault/core";
import {
  DEVICE_DOMAIN,
  DEVICE_TYPES,
  loadOrCreateBrowserDevice,
  saveBrowserDevice,
  type BrowserDevice,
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

/** Stores a local browser approval without registering the buyer or seller device with an API route. */
export async function approveBrowserDeviceLocally(owner: Address, nameInput: string): Promise<BrowserDevice> {
  const name = normalize(nameInput.trim());
  if (!name) throw new Error("Enter the ENS name this browser device will act for.");
  const device = await loadOrCreateBrowserDevice();
  const existingOwner = device.approval?.owner ?? device.pocketOwner;
  if (existingOwner && !isAddressEqual(existingOwner, owner)) {
    throw new Error("This browser pocket belongs to another MetaMask account.");
  }
  const expiresAt = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
  const signature = await getEthereumProvider().request({
    method: "eth_signTypedData_v4",
    params: [owner, serializeTypedData(typedData({ owner, device: device.address, expiresAt: String(expiresAt) }))],
  });
  if (!isHex(signature)) throw new Error("MetaMask did not return a valid browser approval signature.");
  const saved: BrowserDevice = {
    ...device,
    name,
    pocketOwner: device.pocketOwner ?? owner,
    approval: { owner, device: device.address, expiresAt, signature },
  };
  await saveBrowserDevice(saved);
  return saved;
}

/** Uses the connected MetaMask owner for seller API signatures; no device registration route is involved. */
export function metaMaskTypedDataSigner(owner: Address): TypedDataSigner {
  return {
    async signTypedData(parameters: unknown) {
      if (await currentMetaMaskAccount().catch(() => null) !== owner) {
        throw new Error("Reconnect the MetaMask account that controls this ENS name.");
      }
      const value = parameters as { domain: unknown; types: Record<string, unknown>; primaryType: string; message: unknown };
      const types = {
        EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }],
        ...value.types,
      };
      const signature = await getEthereumProvider().request({
        method: "eth_signTypedData_v4",
        params: [owner, serializeTypedData({ domain: value.domain, types, primaryType: value.primaryType, message: value.message })],
      });
      if (!isHex(signature)) throw new Error("MetaMask did not return a valid request signature.");
      return signature;
    },
  } as TypedDataSigner;
}
