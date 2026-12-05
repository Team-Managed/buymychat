import { AccountAllowanceApproveTransaction, AccountDeleteTransaction, AccountId, Client, Hbar, HbarUnit, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import type { Address } from "viem";
import { saveDevice, type DeviceFile, type DeviceOptions } from "./device.ts";

// A device's pocket is a small Hedera account at the device key's EVM address (BMC-53, Agent context §7.15).
// The owner creates it by sending HBAR from MetaMask, and Hedera makes the account on that first transfer.
// shortcut: Hedera testnet only, like the rest of the hackathon build; add mainnet once BMC-33 decides it.
export const MIRROR_URL = "https://testnet.mirrornode.hedera.com/api/v1";
export const HASHSCAN_URL = "https://hashscan.io/testnet";

/** Large enough that the owner can always pull the whole pocket back, however much they add later. */
const RECOVERY_ALLOWANCE_HBAR = 1_000_000;
const TINYBARS_PER_HBAR = 1e8;

export type FetchFn = typeof fetch;
export type MirrorOptions = { fetchFn?: FetchFn };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function mirror<T>(path: string, fetchFn: FetchFn = fetch): Promise<T | null> {
  const response = await fetchFn(`${MIRROR_URL}${path}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The mirror node returned HTTP ${response.status} for ${path}`);
  return (await response.json()) as T;
}

/** A live Hedera account by ID or EVM address, or null if there is none (or it was deleted). */
export async function accountOf(idOrAddress: string, { fetchFn }: MirrorOptions = {}) {
  const account = await mirror<{ account: string; balance: { balance: number }; deleted?: boolean }>(`/accounts/${idOrAddress}`, fetchFn);
  return account && !account.deleted ? { id: account.account, balanceHbar: account.balance.balance / TINYBARS_PER_HBAR } : null;
}

/** What `owner` still lets `spender` move, in HBAR. */
export async function allowanceHbar(owner: string, spender: string, { fetchFn }: MirrorOptions = {}): Promise<number> {
  const reply = await mirror<{ allowances?: Array<{ amount: number }> }>(`/accounts/${owner}/allowances/crypto?spender.id=${spender}`, fetchFn);
  return (reply?.allowances?.[0]?.amount ?? 0) / TINYBARS_PER_HBAR;
}

export type PocketStatus = {
  device: Address;
  pocket: string | null;
  balanceHbar: number;
  owner?: Address;
  ownerAccount?: string | null;
  /** The refill budget the owner approved for this pocket. */
  budgetHbar?: number;
  /** What the owner can pull back from the pocket. */
  recoveryHbar?: number;
};

export async function pocketStatus(device: DeviceFile, options: MirrorOptions = {}): Promise<PocketStatus> {
  const pocket = await accountOf(device.address, options);
  const owner = device.approval?.owner;
  const status: PocketStatus = { device: device.address, pocket: pocket?.id ?? null, balanceHbar: pocket?.balanceHbar ?? 0, owner };
  if (!pocket || !owner) return status;
  const ownerAccount = (await accountOf(owner, options))?.id ?? null;
  if (!ownerAccount) return { ...status, ownerAccount };
  const [budgetHbar, recoveryHbar] = await Promise.all([
    allowanceHbar(ownerAccount, pocket.id, options),
    allowanceHbar(pocket.id, ownerAccount, options),
  ]);
  return { ...status, ownerAccount, budgetHbar, recoveryHbar };
}

/** Polls the mirror node until the account exists, which takes a few seconds after the funding transfer. */
export async function waitForAccount(idOrAddress: string, { fetchFn, tries = 20, delayMs = 3000 }: MirrorOptions & { tries?: number; delayMs?: number } = {}): Promise<string> {
  for (let attempt = 0; attempt < tries; attempt++) {
    const account = await accountOf(idOrAddress, { fetchFn });
    if (account) return account.id;
    await sleep(delayMs);
  }
  throw new Error(`There is no Hedera account at ${idOrAddress} yet. Fund it from MetaMask first.`);
}

/** A Hedera client that pays and signs as the pocket, with the device key alone. Close it when done. */
export function deviceClient(device: DeviceFile): Client {
  if (!device.pocket) throw new Error("This device has no pocket yet. Run vault login.");
  return Client.forTestnet().setOperator(AccountId.fromString(device.pocket), PrivateKey.fromStringECDSA(device.privateKey.slice(2)));
}

export type SetupOptions = DeviceOptions & MirrorOptions & { tries?: number; delayMs?: number; settleMs?: number };

/**
 * Runs once the owner has funded the device. The device's first transaction grants the owner a recovery allowance
 * over the pocket, so the owner can always take the money back, even if this key is lost. Running it again skips
 * the grant when the owner already holds one.
 */
export async function setupPocket(device: DeviceFile, options: SetupOptions = {}) {
  const owner = device.approval?.owner;
  if (!owner) throw new Error("This device has no owner approval yet. Run vault login.");
  const pocket = await waitForAccount(device.address, options);
  const ownerAccount = await waitForAccount(owner, options);
  const saved: DeviceFile = { ...device, pocket };
  saveDevice(saved, options);
  if ((await allowanceHbar(pocket, ownerAccount, options)) > 0) return { device: saved, pocket, ownerAccount, recoveryTx: null };

  const client = deviceClient(saved);
  let recoveryTx: string;
  try {
    const response = await new AccountAllowanceApproveTransaction()
      .approveHbarAllowance(pocket, ownerAccount, Hbar.from(RECOVERY_ALLOWANCE_HBAR, HbarUnit.Hbar))
      .execute(client);
    await response.getReceipt(client);
    recoveryTx = response.transactionId.toString();
  } finally {
    client.close();
  }
  // Blocky402 reads the payer's key from the mirror node, so give it time to catch up before the first payment.
  await sleep(options.settleMs ?? 10_000);
  return { device: saved, pocket, ownerAccount, recoveryTx };
}

/**
 * Tops the pocket up from the owner's refill budget. The ledger enforces the cap; checking first gives the device a
 * clear message instead of a failed, fee-charging transaction.
 */
export async function refill(device: DeviceFile, hbar: number, options: MirrorOptions = {}): Promise<{ txId: string; budgetLeftHbar: number }> {
  if (!(hbar > 0)) throw new Error("Refill a positive amount of HBAR.");
  const status = await pocketStatus(device, options);
  if (!status.pocket || !status.ownerAccount) throw new Error("This device has no pocket yet. Run vault login.");
  const budget = status.budgetHbar ?? 0;
  if (budget === 0) throw new Error("There's no refill budget. The owner can set one in MetaMask during vault login.");
  if (hbar > budget) throw new Error(`Only ${budget} HBAR is left in the refill budget.`);
  const client = deviceClient({ ...device, pocket: status.pocket });
  try {
    const response = await new TransferTransaction()
      .addApprovedHbarTransfer(status.ownerAccount, Hbar.from(-hbar, HbarUnit.Hbar))
      .addHbarTransfer(status.pocket, Hbar.from(hbar, HbarUnit.Hbar))
      .execute(client);
    await response.getReceipt(client);
    return { txId: response.transactionId.toString(), budgetLeftHbar: budget - hbar };
  } finally {
    client.close();
  }
}

/** What `account` received in a transaction, from the mirror node, which lags consensus by a few seconds. */
export async function creditFrom(txId: string, account: string, { fetchFn, tries = 10, delayMs = 1500 }: MirrorOptions & { tries?: number; delayMs?: number } = {}): Promise<number | null> {
  const [payer, validStart] = txId.split("@");
  const id = `${payer}-${validStart!.replace(".", "-")}`;
  for (let attempt = 0; attempt < tries; attempt++) {
    const reply = await mirror<{ transactions?: Array<{ transfers: Array<{ account: string; amount: number }> }> }>(`/transactions/${id}`, fetchFn);
    const transfer = reply?.transactions?.[0]?.transfers.find((t) => t.account === account);
    if (transfer) return transfer.amount / TINYBARS_PER_HBAR;
    await sleep(delayMs);
  }
  return null;
}

/**
 * Removing a device, step one: the device deletes its pocket and everything left goes to the owner. Already closed
 * pockets are skipped, so vault logout can be run again after a failure. A lost device is swept by the owner
 * instead, with the recovery allowance (sweepCall).
 */
export async function closePocket(device: DeviceFile, options: MirrorOptions = {}): Promise<{ txId: string | null; returnedHbar: number | null }> {
  if (!device.pocket) return { txId: null, returnedHbar: 0 };
  const pocket = await accountOf(device.pocket, options);
  if (!pocket) return { txId: null, returnedHbar: 0 };
  const owner = device.approval?.owner;
  const ownerAccount = owner ? (await accountOf(owner, options))?.id : undefined;
  if (!ownerAccount) throw new Error("The pocket's owner has no Hedera account, so there's nowhere to return the money.");
  const client = deviceClient(device);
  try {
    const response = await new AccountDeleteTransaction().setAccountId(device.pocket).setTransferAccountId(ownerAccount).execute(client);
    await response.getReceipt(client);
    const txId = response.transactionId.toString();
    // The deletion fee comes out of the pocket, so report what the owner actually received (null if the mirror is slow).
    return { txId, returnedHbar: await creditFrom(txId, ownerAccount, options) };
  } finally {
    client.close();
  }
}
