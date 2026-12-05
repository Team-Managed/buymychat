import type { Address, Hex } from "viem";
import { bytesToHex, hexToBytes } from "viem";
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

function toStored(device: BrowserDevice): StoredDevice {
  const { privateKey, ...metadata } = device;
  return { ...metadata, privateKeyBytes: hexToBytes(privateKey) };
}

/** Stores the device key as raw bytes alongside its public metadata in IndexedDB. */
export async function saveBrowserDevice(device: BrowserDevice): Promise<void> {
  await withDeviceStore<IDBValidKey>("readwrite", (store) => store.put(toStored(device), DEVICE_ID));
}

/** Removes the current browser key after the API says it was permanently revoked or belongs to another owner. */
export async function clearBrowserDevice(): Promise<void> {
  await withDeviceStore<undefined>("readwrite", (store) => store.delete(DEVICE_ID));
}

/** Creates a browser device on first use; its key remains in this browser's IndexedDB. */
export async function loadOrCreateBrowserDevice(): Promise<BrowserDevice> {
  const db = await openDeviceDb();
  try {
    // Get and put in one readwrite transaction: IndexedDB runs them one at a time, so two tabs opening the app at
    // the same moment end up with the same key instead of each keeping its own.
    return await new Promise<BrowserDevice>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      let device: BrowserDevice;
      const read = store.get(DEVICE_ID);
      read.onsuccess = () => {
        if (read.result) {
          device = toDevice(read.result as StoredDevice);
          return;
        }
        const privateKey = generatePrivateKey();
        device = { privateKey, address: privateKeyToAccount(privateKey).address, createdAt: new Date().toISOString() };
        store.put(toStored(device), DEVICE_ID);
      };
      tx.oncomplete = () => resolve(device);
      tx.onabort = () => reject(tx.error ?? new Error("Browser device key transaction aborted"));
      tx.onerror = () => reject(tx.error ?? new Error("Browser device key transaction failed"));
    });
  } finally {
    db.close();
  }
}
