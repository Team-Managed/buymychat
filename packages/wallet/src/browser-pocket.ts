import { AccountAllowanceApproveTransaction, AccountDeleteTransaction, AccountId, Client, Hbar, HbarUnit, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import type { Address } from "viem";
import type { BrowserDevice } from "./device-browser.ts";
import { saveBrowserDevice } from "./device-browser.ts";
import { accountOf, mirrorGet, TINYBARS_PER_HBAR, type MirrorOptions } from "./mirror.ts";
import { deviceClient } from "./x402.ts";

const RECOVERY_ALLOWANCE_HBAR = 1_000_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type BrowserPocketStatus = {
  device: Address;
  pocket: string | null;
  balanceHbar: number;
  owner?: Address;
  ownerAccount?: string | null;
  budgetHbar?: number;
  recoveryHbar?: number;
};

type BrowserPocketOptions = MirrorOptions & { tries?: number; delayMs?: number; settleMs?: number; owner?: Address };

async function waitForAccount(idOrAddress: string, options: BrowserPocketOptions): Promise<string> {
  const fetchFn = options.fetchFn ?? fetch;
  const tries = options.tries ?? 20;
  for (let attempt = 0; attempt < tries; attempt++) {
    const account = await accountOf(idOrAddress, { fetchFn });
    if (account) return account.id;
    if (attempt + 1 < tries) await sleep(options.delayMs ?? 3000);
  }
  throw new Error(`There is no Hedera account at ${idOrAddress} yet. Fund it from MetaMask first.`);
}

async function allowanceHbar(owner: string, spender: string, options: MirrorOptions): Promise<number> {
  const reply = await mirrorGet<{ allowances?: Array<{ amount: number }> }>(
    `/accounts/${owner}/allowances/crypto?spender.id=${encodeURIComponent(spender)}`,
    options.fetchFn ?? fetch,
  );
  return (reply?.allowances?.[0]?.amount ?? 0) / TINYBARS_PER_HBAR;
}

/** Reads the browser pocket's mirror-node balance and owner allowances without importing Node-only wallet code. */
export async function pocketStatusForDevice(
  device: Address,
  owner?: Address,
  options: MirrorOptions = {},
): Promise<BrowserPocketStatus> {
  const pocket = await accountOf(device, options);
  const status: BrowserPocketStatus = {
    device,
    pocket: pocket?.id ?? null,
    balanceHbar: pocket?.balanceHbar ?? 0,
    ...(owner ? { owner } : {}),
  };
  if (!pocket || !owner) return status;

  const ownerAccount = (await accountOf(owner, options))?.id ?? null;
  if (!ownerAccount) return { ...status, ownerAccount };
  const [budgetHbar, recoveryHbar] = await Promise.all([
    allowanceHbar(ownerAccount, pocket.id, options),
    allowanceHbar(pocket.id, ownerAccount, options),
  ]);
  return { ...status, ownerAccount, budgetHbar, recoveryHbar };
}

export function browserPocketStatus(device: BrowserDevice, options: MirrorOptions = {}): Promise<BrowserPocketStatus> {
  const owner = device.approval?.owner ?? device.pocketOwner;
  if (!device.pocket) {
    return Promise.resolve({
      device: device.address,
      pocket: null,
      balanceHbar: 0,
      ...(owner ? { owner } : {}),
    });
  }
  return pocketStatusForDevice(device.address, owner, options);
}

/**
 * After MetaMask creates the pocket, the browser device grants its owner the recovery allowance as its first
 * Hedera transaction. The device key stays in IndexedDB and is used only to sign this transaction locally.
 */
export async function initializeBrowserPocket(
  device: BrowserDevice,
  options: BrowserPocketOptions = {},
): Promise<{ device: BrowserDevice; pocket: string; ownerAccount: string; recoveryTx: string | null }> {
  const owner = device.approval?.owner ?? options.owner;
  if (!owner) throw new Error("Connect the MetaMask account that should recover this pocket.");
  if (device.pocketOwner && device.pocketOwner.toLowerCase() !== owner.toLowerCase()) {
    throw new Error("This browser pocket was created for another MetaMask account. Reconnect that account before continuing.");
  }
  const pocket = await waitForAccount(device.address, options);
  const ownerAccount = await waitForAccount(owner, options);
  const saved: BrowserDevice = { ...device, pocket, pocketOwner: owner };
  await saveBrowserDevice(saved);

  if ((await allowanceHbar(pocket, ownerAccount, options)) > 0) {
    return { device: saved, pocket, ownerAccount, recoveryTx: null };
  }

  const client = Client.forTestnet().setOperator(
    AccountId.fromString(pocket),
    PrivateKey.fromStringECDSA(device.privateKey.slice(2)),
  );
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

  // Blocky402 reads the payer's public key from the mirror node before the first x402 payment.
  await sleep(options.settleMs ?? 10_000);
  return { device: saved, pocket, ownerAccount, recoveryTx };
}

/**
 * Tops the pocket up from the spending budget the wallet approved (budgetCall), signed by this browser's own key, so
 * there's no MetaMask popup. The ledger enforces the budget; checking first avoids a failed, fee-charging transaction.
 */
export async function topUpFromBudget(device: BrowserDevice, hbar: number, options: MirrorOptions = {}): Promise<string> {
  const status = await pocketStatusForDevice(device.address, device.approval?.owner, options);
  if (!status.pocket || !status.ownerAccount) throw new Error("Top up this browser's pocket from MetaMask first.");
  const budget = status.budgetHbar ?? 0;
  if (!(hbar > 0) || hbar > budget) throw new Error(`The spending budget has ${budget} HBAR left.`);
  const client = deviceClient({ ...device, pocket: status.pocket });
  try {
    const response = await new TransferTransaction()
      .addApprovedHbarTransfer(status.ownerAccount, Hbar.from(-hbar, HbarUnit.Hbar))
      .addHbarTransfer(status.pocket, Hbar.from(hbar, HbarUnit.Hbar))
      .execute(client);
    await response.getReceipt(client);
    return response.transactionId.toString();
  } finally {
    client.close();
  }
}

/**
 * Disconnecting, step one: this browser deletes its pocket and everything left goes back to the wallet, signed with its
 * own key (as vault logout does). A pocket that's already gone is skipped, so a failed disconnect can be run again.
 */
export async function closeBrowserPocket(device: BrowserDevice, options: MirrorOptions = {}): Promise<string | null> {
  const pocket = await accountOf(device.address, options);
  if (!pocket) return null;
  const owner = device.approval?.owner ?? device.pocketOwner;
  const ownerAccount = owner ? (await accountOf(owner, options))?.id : undefined;
  if (!ownerAccount) throw new Error("The wallet has no Hedera account, so there's nowhere to return the HBAR.");
  const client = deviceClient({ ...device, pocket: pocket.id });
  try {
    const response = await new AccountDeleteTransaction().setAccountId(pocket.id).setTransferAccountId(ownerAccount).execute(client);
    await response.getReceipt(client);
    return response.transactionId.toString();
  } finally {
    client.close();
  }
}
