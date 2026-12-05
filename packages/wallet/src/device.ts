import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Address, Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { DeviceApproval } from "./approval.ts";

// Each CLI or MCP install is a device with its own key (BMC-53, Agent context §7.15). The key lives outside the
// repo in ~/.config/buymychat/<device>.json, readable only by the user, and never goes in .env. The same
// secp256k1 key signs API requests (EIP-712) and owns the device's pocket account on Hedera.

export type DeviceFile = {
  privateKey: Hex;
  address: Address;
  createdAt: string;
  /** The ENS name this device acts for, set by vault login. */
  name?: string;
  /** The owner's MetaMask approval, set by vault login. */
  approval?: DeviceApproval;
  /** The pocket's Hedera account ID (0.0.x), once the owner has funded it. */
  pocket?: string;
};

/** The CLI is device "cli"; the buyer MCP (BMC-23) uses its own name, so each install has its own key and pocket. */
export type DeviceOptions = { device?: string; dir?: string };

export function deviceDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "buymychat");
}

export function devicePath({ device = "cli", dir = deviceDir() }: DeviceOptions = {}): string {
  if (!/^[a-z0-9-]+$/.test(device)) throw new Error(`Invalid device name: ${device}`);
  return path.join(dir, `${device}.json`);
}

/** This device's file, or null before its first key. Refuses a file other users can read. */
export function readDevice(options: DeviceOptions = {}): DeviceFile | null {
  const file = devicePath(options);
  let mode: number;
  try {
    mode = fs.statSync(file).mode;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (process.platform !== "win32" && (mode & 0o077) !== 0) {
    throw new Error(`${file} holds a private key and is readable by other users. Run: chmod 600 ${file}`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as DeviceFile;
}

/** Writes the file with mode 600 through a rename, so a crash never leaves half a key behind. */
export function saveDevice(data: DeviceFile, options: DeviceOptions = {}): void {
  const file = devicePath(options);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const tmp = `${file}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Loads this device's key, making one on first use. */
export function loadOrCreateDevice(options: DeviceOptions = {}): DeviceFile {
  const existing = readDevice(options);
  if (existing) return existing;
  const privateKey = generatePrivateKey();
  const data: DeviceFile = { privateKey, address: privateKeyToAccount(privateKey).address, createdAt: new Date().toISOString() };
  saveDevice(data, options);
  return data;
}

/**
 * Removing a device, last step: sets its key file aside (renamed, never deleted, still mode 600), so the next
 * vault login makes a new key. Our API never accepts a revoked key again.
 */
export function retireDevice(options: DeviceOptions = {}): string {
  const file = devicePath(options);
  const retired = file.replace(/\.json$/, `.removed-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.renameSync(file, retired);
  return retired;
}
