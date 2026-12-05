import type { Address, Hex } from "viem";
import { bytesToHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { DeviceApproval } from "./approval.ts";

export type BrowserDevice = {
  privateKey: Hex;
  address: Address;
  createdAt: string;
  name?: string;
  approval?: DeviceApproval;
  pocket?: string;
  /** MetaMask account that funded this browser pocket; buyers may use a pocket without an ENS device registration. */
  pocketOwner?: Address;
};

type StoredDevice = Omit<BrowserDevice, "privateKey"> & { privateKeyBytes: Uint8Array };
const DB_NAME = "buymychat-device";
const STORE_NAME = "devices";
const DEVICE_ID = "browser";

function openDeviceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the browser device key store"));
  });
}

async function withDeviceStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDeviceDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = action(tx.objectStore(STORE_NAME));
      let result: T;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error ?? new Error("Browser device key storage failed"));
      tx.onabort = () => reject(tx.error ?? new Error("Browser device key transaction aborted"));
      tx.onerror = () => reject(tx.error ?? new Error("Browser device key transaction failed"));
      tx.oncomplete = () => resolve(result!);
    });
  } finally {
    db.close();
  }
}

function toDevice(stored: StoredDevice): BrowserDevice {
  const bytes = stored.privateKeyBytes instanceof Uint8Array
    ? stored.privateKeyBytes
    : new Uint8Array(stored.privateKeyBytes as unknown as ArrayBuffer);
  const { privateKeyBytes: _raw, ...metadata } = stored;
  return { ...metadata, privateKey: bytesToHex(bytes) };
}

/** Reads the local browser device. The private key stays in IndexedDB and is never sent to a server. */
export async function readBrowserDevice(): Promise<BrowserDevice | null> {
  const stored = await withDeviceStore<StoredDevice | undefined>("readonly", (store) => store.get(DEVICE_ID));
  return stored ? toDevice(stored) : null;
}

/** Stores the device key as raw bytes alongside its public metadata in IndexedDB. */
export async function saveBrowserDevice(device: BrowserDevice): Promise<void> {
  const { privateKey, ...metadata } = device;
  const stored: StoredDevice = { ...metadata, privateKeyBytes: hexToBytes(privateKey) };
  await withDeviceStore<IDBValidKey>("readwrite", (store) => store.put(stored, DEVICE_ID));
}

/** Removes the current browser key after the API says it was permanently revoked or belongs to another owner. */
export async function clearBrowserDevice(): Promise<void> {
  await withDeviceStore<undefined>("readwrite", (store) => store.delete(DEVICE_ID));
}

/** Creates a browser device on first use; its key remains in this browser's IndexedDB. */
export async function loadOrCreateBrowserDevice(): Promise<BrowserDevice> {
  const existing = await readBrowserDevice();
  if (existing) return existing;
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  const device: BrowserDevice = { privateKey, address: account.address, createdAt: new Date().toISOString() };
  await saveBrowserDevice(device);
  return device;
}

function hexToBytes(hex: Hex): Uint8Array {
  const bytes = new Uint8Array((hex.length - 2) / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(2 + i * 2, 4 + i * 2), 16);
  return bytes;
}
