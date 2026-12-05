import { AccountAllowanceApproveTransaction, AccountId, Client, Hbar, HbarUnit, PrivateKey } from "@hiero-ledger/sdk";
import type { Address } from "viem";
import type { BrowserDevice } from "./device-browser.ts";
import { saveBrowserDevice } from "./device-browser.ts";
import { accountOf, MIRROR_URL, mirrorGet, TINYBARS_PER_HBAR, type MirrorOptions } from "./mirror.ts";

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

export type AccountActivity = { spentHbar: number; receivedHbar: number; transactions: number; truncated: boolean };

/** Sums visible HBAR transfers for an account, following mirror pagination up to a bounded recent-history window. */
export async function accountActivity(
  idOrAddress: string,
  options: MirrorOptions & { maxTransactions?: number } = {},
): Promise<AccountActivity> {
  const fetchFn = options.fetchFn ?? fetch;
  const account = await accountOf(idOrAddress, { fetchFn });
  if (!account) return { spentHbar: 0, receivedHbar: 0, transactions: 0, truncated: false };

  const maxTransactions = options.maxTransactions ?? 1000;
  let nextUrl: string | null = `${MIRROR_URL}/transactions?account.id=${encodeURIComponent(account.id)}&order=desc&limit=100`;
  let spentTinybars = 0;
  let receivedTinybars = 0;
  let transactions = 0;
  let truncated = false;

  while (nextUrl && transactions < maxTransactions) {
    const response = await fetchFn(nextUrl);
    if (!response.ok) throw new Error(`The mirror node returned HTTP ${response.status} for account activity`);
    const page = await response.json() as {
      transactions?: Array<{ transfers?: Array<{ account: string; amount: number }> }>;
      links?: { next?: string | null };
    };
    const rows = page.transactions ?? [];
    for (const row of rows) {
      transactions++;
      for (const transfer of row.transfers ?? []) {
        if (transfer.account !== account.id) continue;
        if (transfer.amount < 0) spentTinybars += -transfer.amount;
        else receivedTinybars += transfer.amount;
      }
    }
    const next = page.links?.next;
    if (next && transactions >= maxTransactions) {
      truncated = true;
      nextUrl = null;
    } else {
      nextUrl = next ? new URL(next, `${MIRROR_URL}/transactions`).toString() : null;
    }
  }

  return {
    spentHbar: spentTinybars / TINYBARS_PER_HBAR,
    receivedHbar: receivedTinybars / TINYBARS_PER_HBAR,
    transactions,
    truncated,
  };
}
