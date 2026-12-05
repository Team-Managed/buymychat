"use client";

import { useCallback, useEffect, useState } from "react";
import { getAddress, isAddressEqual, toHex, type Address, type Hex } from "viem";
import { normalize } from "viem/ens";
import {
  accountActivity,
  browserPocketStatus,
  budgetCall,
  clearBrowserDevice,
  initializeBrowserPocket,
  pocketStatusForDevice,
  readBrowserDevice,
  saveBrowserDevice,
  sweepCall,
  type AccountActivity,
  type BrowserDevice,
  type BrowserPocketStatus,
} from "@buymychat/wallet/browser";
import { TxLink } from "@/components/ui/domain";
import { listWalletDevices } from "./actions";
import styles from "./buy.module.css";
import {
  authorizeBrowserDevice,
  BrowserDeviceRotationError,
  connectMetaMask,
  confirmBrowserDeviceRegistration,
  currentMetaMaskAccount,
  getEthereumProvider,
  revokeBrowserDevice,
  sendHederaTransaction,
  waitForHederaReceipt,
} from "@/lib/browser-wallet";

type RegisteredDevice = {
  device: Address;
  owner: Address;
  expiresAt: string;
  registeredAt: string;
  revokedAt: string | null;
};

type DeviceCardData = RegisteredDevice & {
  pocket: BrowserPocketStatus;
  activity: AccountActivity | null;
  activityError?: string;
};

type Sale = {
  id?: string;
  listing: string;
  kind: string;
  amount: number | string;
  asset: string;
  txId?: string;
  tx_id?: string;
  createdAt?: string;
  created_at?: string;
  team?: boolean;
};

function shortAddress(address: string) {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

function formatHbar(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? `${value.toFixed(4)} HBAR` : "—";
}

function formatSaleAmount(sale: Sale) {
  const amount = Number(sale.amount);
  if (!Number.isFinite(amount)) return "—";
  return sale.asset === "0.0.0" ? formatHbar(amount / 1e8) : `${amount} ${sale.asset}`;
}

function hbarValue(value: number): Hex {
  const tinybars = BigInt(Math.round(value * 1e8));
  return toHex(tinybars * BigInt(10_000_000_000));
}

function prettyDate(value: string | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function errorText(error: unknown) {
  const code = (error as { code?: number })?.code;
  if (code === 4001) return "MetaMask request declined. Retry and approve the requested connection, signature, or transaction.";
  if (code === 4100) return "MetaMask has not authorized this account or request. Connect the approving account in step 1, then retry.";
  return error instanceof Error ? error.message : "The wallet action failed.";
}

export default function WalletDashboard() {
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [walletAddress, setWalletAddress] = useState<Address | null>(null);
  const [name, setName] = useState("");
  const [fundAmount, setFundAmount] = useState("");
  const [budgetAmounts, setBudgetAmounts] = useState<Record<string, string>>({});
  const [devices, setDevices] = useState<DeviceCardData[]>([]);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);
  const [purchases, setPurchases] = useState<Sale[] | null>(null);
  const [purchaseHistoryUnavailable, setPurchaseHistoryUnavailable] = useState(false);
  const [busy, setBusy] = useState("");
  const [serverRegistered, setServerRegistered] = useState(false);
  const [notice, setNotice] = useState("");
  const [lastTx, setLastTx] = useState("");
  const [recoveryTx, setRecoveryTx] = useState("");
  const [removeTarget, setRemoveTarget] = useState<DeviceCardData | null>(null);

  const loadInventory = useCallback(async (activeDevice: BrowserDevice) => {
    if (!activeDevice.approval || !activeDevice.name) {
      setDevices([]);
      setPocket(await browserPocketStatus(activeDevice).catch(() => null));
      setPurchases(null);
      return;
    }

    const registered = await listWalletDevices(activeDevice.approval, activeDevice.name);
    const enriched = await Promise.all(registered.map(async (entry) => {
      const isUnfundedCurrentDevice = !activeDevice.pocket && isAddressEqual(entry.device, activeDevice.address);
      if (isUnfundedCurrentDevice) {
        return {
          ...entry,
          pocket: { device: entry.device, pocket: null, balanceHbar: 0, owner: entry.owner },
          activity: null,
        } satisfies DeviceCardData;
      }
      const [pocketStatus, activity] = await Promise.allSettled([
        pocketStatusForDevice(entry.device, entry.owner),
        accountActivity(entry.device),
      ]);
      return {
        ...entry,
        pocket: pocketStatus.status === "fulfilled"
          ? pocketStatus.value
          : { device: entry.device, pocket: null, balanceHbar: 0, owner: entry.owner },
        activity: activity.status === "fulfilled" ? activity.value : null,
        ...(activity.status === "rejected" ? { activityError: errorText(activity.reason) } : {}),
      } satisfies DeviceCardData;
    }));
    setDevices(enriched);

    const ownPocket = await browserPocketStatus(activeDevice).catch(() => null);
    setPocket(ownPocket);
    if (!ownPocket?.pocket) {
      setPurchaseHistoryUnavailable(false);
      setPurchases(null);
      return;
    }
    if (activeDevice.pocket !== ownPocket.pocket) {
      const updated = { ...activeDevice, pocket: ownPocket.pocket };
      await saveBrowserDevice(updated);
      setDevice(updated);
    }
    const response = await fetch(`/api/sales?payer=${encodeURIComponent(ownPocket.pocket)}`, { cache: "no-store" });
    if (response.status === 404) {
      setPurchaseHistoryUnavailable(true);
      setPurchases(null);
      return;
    }
    if (!response.ok) throw new Error(`Purchase history is unavailable (HTTP ${response.status}).`);
    const body = await response.json() as { sales?: Sale[] };
    setPurchaseHistoryUnavailable(false);
    setPurchases(body.sales ?? []);
  }, []);

  const refresh = useCallback(async () => {
    const saved = await readBrowserDevice();
    setDevice(saved);
    setName((current) => current || saved?.name || "");
    if (!saved) {
      setDevices([]);
      setPocket(null);
      setPurchases(null);
      return;
    }
    await loadInventory(saved);
  }, [loadInventory]);

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      readBrowserDevice().catch(() => null),
      currentMetaMaskAccount().catch(() => null),
    ]).then(async ([saved, account]) => {
      if (!mounted) return;
      setDevice(saved);
      setWalletAddress(account);
      setName(saved?.name ?? "");
      if (saved) {
        let registrationError: unknown;
        try {
          await confirmBrowserDeviceRegistration(saved);
          if (mounted) setServerRegistered(true);
        } catch (error) {
          registrationError = error;
          if (mounted) {
            setServerRegistered(false);
            setNotice(`BuyMyChat could not confirm this browser approval: ${errorText(error)}`);
          }
        }
        try {
          await loadInventory(saved);
        } catch (error) {
          if (mounted && !registrationError) setNotice(`Device details are unavailable: ${errorText(error)}`);
        }
      } else {
        setServerRegistered(false);
      }
    });

    const ethereum = window.ethereum;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = args[0];
      const account = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : null;
      setWalletAddress(account ? getAddress(account) : null);
    };
    const onChainChanged = (..._args: unknown[]) => {
      void currentMetaMaskAccount().then(setWalletAddress).catch(() => setWalletAddress(null));
    };
    ethereum?.on?.("accountsChanged", onAccountsChanged);
    ethereum?.on?.("chainChanged", onChainChanged);

    return () => {
      mounted = false;
      ethereum?.removeListener?.("accountsChanged", onAccountsChanged);
      ethereum?.removeListener?.("chainChanged", onChainChanged);
    };
  }, [loadInventory]);

  async function run(action: string, operation: () => Promise<void>) {
    setBusy(action);
    setNotice("");
    try {
      await operation();
    } catch (error) {
      if (error instanceof BrowserDeviceRotationError) {
        setDevice(error.device);
        setNotice(error.message);
      } else {
        setNotice(errorText(error));
      }
    } finally {
      setBusy("");
    }
  }

  async function connect() {
    await run("connect", async () => {
      setWalletAddress(await connectMetaMask());
      setNotice("MetaMask is connected to Hedera testnet.");
    });
  }

  async function approveDevice() {
    await run("approve", async () => {
      if (!walletAddress) throw new Error("Connect MetaMask before approving this browser.");
      const approved = await authorizeBrowserDevice(walletAddress, name);
      setDevice(approved);
      setServerRegistered(true);
      setName(approved.name ?? name);
      setNotice(`Browser device approved for ${approved.name}.`);
      try {
        await loadInventory(approved);
      } catch (error) {
        setNotice(`Browser approved. Device details are unavailable: ${errorText(error)}`);
      }
    });
  }

  function assertOwner(expected: Address) {
    if (!walletAddress) throw new Error("Connect MetaMask to Hedera testnet first.");
    if (!isAddressEqual(walletAddress, expected)) throw new Error("Reconnect the MetaMask account that approved this device.");
    if (!device?.approval || !isAddressEqual(device.approval.owner, expected)) throw new Error("Approve this browser device first.");
    if (device.approval.expiresAt <= Math.floor(Date.now() / 1000)) throw new Error("This approval expired. Approve the browser again.");
    if (device.name !== normalize(name.trim())) throw new Error("Use the ENS name that approved this browser device.");
  }

  async function fundPocket() {
    await run("fund", async () => {
      if (!device) throw new Error("Create the browser device first.");
      if (!device.approval) throw new Error("Approve this browser before funding its pocket.");
      assertOwner(device.approval.owner);
      try {
        await confirmBrowserDeviceRegistration(device);
        setServerRegistered(true);
      } catch (error) {
        setServerRegistered(false);
        throw new Error(`BuyMyChat must confirm this browser before funding: ${errorText(error)}`);
      }
      const amount = Number(fundAmount);
      if (!(amount >= 2)) throw new Error("Fund at least 2 HBAR so the pocket can cover account creation and recovery setup.");
      const hash = await sendHederaTransaction(walletAddress!, { to: device.address, value: hbarValue(amount) });
      setLastTx(hash);
      setNotice("Transfer submitted. Waiting for Hedera to create the pocket…");
      await waitForHederaReceipt(hash);
      const setup = await initializeBrowserPocket(device);
      setDevice(setup.device);
      setRecoveryTx(setup.recoveryTx ?? "");
      setNotice(setup.recoveryTx
        ? "Pocket funded and recovery allowance granted. Waiting for the mirror node to catch up…"
        : "Pocket funded. Its recovery allowance was already in place.");
      await refresh();
    });
  }

  async function finishRecoverySetup() {
    await run("recovery", async () => {
      if (!device?.approval) throw new Error("Approve this browser before setting up pocket recovery.");
      assertOwner(device.approval.owner);
      const setup = await initializeBrowserPocket(device);
      setDevice(setup.device);
      setRecoveryTx(setup.recoveryTx ?? "");
      setNotice(setup.recoveryTx ? "Recovery allowance granted. Waiting for the mirror node to catch up…" : "Pocket recovery allowance is already in place.");
      await refresh();
    });
  }

  async function setBudget(target: DeviceCardData) {
    await run(`budget:${target.device}`, async () => {
      assertOwner(target.owner);
      const amount = Number(budgetAmounts[target.device] ?? target.pocket.budgetHbar ?? 0);
      if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter a refill budget of zero or more HBAR.");
      const call = budgetCall(target.owner, target.device, amount);
      const hash = await sendHederaTransaction(target.owner, call);
      setLastTx(hash);
      await waitForHederaReceipt(hash);
      setNotice(amount === 0 ? "Refill budget revoked." : `Refill budget set to ${amount} HBAR.`);
      await refresh();
    });
  }

  async function removeDevice(target: DeviceCardData) {
    await run(`remove:${target.device}`, async () => {
      assertOwner(target.owner);
      const currentPocket = await pocketStatusForDevice(target.device, target.owner);
      if (currentPocket.balanceHbar > 0 && (currentPocket.recoveryHbar ?? 0) <= 0) {
        throw new Error("This pocket has no recovery allowance, so it cannot be swept safely. Leave the device active and contact support.");
      }
      if (currentPocket.pocket && (currentPocket.budgetHbar ?? 0) > 0) {
        const revokeBudget = budgetCall(target.owner, target.device, 0);
        const budgetTx = await sendHederaTransaction(target.owner, revokeBudget);
        setLastTx(budgetTx);
        await waitForHederaReceipt(budgetTx);
      }
      if (currentPocket.balanceHbar > 0) {
        const sweep = sweepCall(target.device, target.owner, currentPocket.balanceHbar);
        const sweepTx = await sendHederaTransaction(target.owner, sweep);
        setLastTx(sweepTx);
        await waitForHederaReceipt(sweepTx);
      }
      if (!target.revokedAt) await revokeBrowserDevice(target.owner, target.device);
      if (device && isAddressEqual(device.address, target.device)) {
        await clearBrowserDevice();
        setDevice(null);
        setServerRegistered(false);
      }
      setRemoveTarget(null);
      setNotice("Device removed. Its refill budget was revoked and the available pocket balance was returned.");
      await refresh();
    });
  }

  const approvalCurrent = Boolean(
    device?.approval &&
    device.name &&
    device.approval.expiresAt > Math.floor(Date.now() / 1000),
  );
  const ownerConnected = Boolean(walletAddress && device?.approval && isAddressEqual(walletAddress, device.approval.owner));
  const nameMatchesDevice = Boolean(device?.name && device.name === normalize(name.trim()));
  const approved = approvalCurrent && ownerConnected && nameMatchesDevice && serverRegistered;
  const pocketReady = approved && Boolean(pocket?.pocket);
  const activeStep = !walletAddress || (approvalCurrent && !ownerConnected) ? 1 : !approved ? 2 : !pocketReady ? 3 : 4;

  return (
    <main className={styles.page}>
      

      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}><span /> BUY / BROWSER SETUP</p>
          <h1>Buy from your<br /><em>browser.</em></h1>
          <p className={styles.lede}>Connect once, add testnet HBAR, then review a price before any purchase. MetaMask is used for setup and recovery.</p>
        </div>
        <div className={styles.heroCard}>
          <span className={styles.cardLabel}>YOUR NEXT STEP</span>
          <strong>{pocketReady ? "Ready to buy" : !walletAddress ? "Connect MetaMask" : approvalCurrent && !ownerConnected ? "Switch to the approved account" : !approved ? "Approve this browser" : "Add HBAR to continue"}</strong>
          <span className={pocketReady ? styles.stateGood : styles.stateWaiting}>{pocketReady ? "READY" : "STEP " + Math.min(activeStep, 3) + " OF 3"}</span>
          <small>{pocketReady ? formatHbar(pocket?.balanceHbar) + " available in your browser pocket" : "You can stop after any step. Setup does not buy anything."}</small>
        </div>
      </section>

      <section className={styles.steps} aria-label="Buy setup steps">
        <div className={walletAddress && (!approvalCurrent || ownerConnected) ? styles.stepDone : activeStep === 1 ? styles.stepCurrent : styles.step}><b>01</b><span>Connect</span><small>MetaMask</small></div>
        <div className={approved ? styles.stepDone : activeStep === 2 ? styles.stepCurrent : styles.step}><b>02</b><span>Approve</span><small>one signature</small></div>
        <div className={pocketReady ? styles.stepDone : activeStep === 3 ? styles.stepCurrent : styles.step}><b>03</b><span>Add HBAR</span><small>to your pocket</small></div>
      </section>
      <div className={styles.grid}>
        <section className={styles.panel}>
          <div className={styles.panelTitle}><div><p className={styles.kicker}>STEP 1 OF 3</p><h2>Connect MetaMask</h2></div><span className={styles.index}>01</span></div>
          <p className={styles.intro}>Connect the account that controls your ENS name. MetaMask handles the network switch.</p>
          <button className={styles.buttonSecondary} onClick={() => void connect()} disabled={Boolean(busy)}>{busy === "connect" ? "Connecting…" : walletAddress ? "Change MetaMask account" : "Connect MetaMask"}</button>
          {walletAddress ? <div className={styles.connected}><span className={styles.dot} /> MetaMask connected <small>Hedera testnet</small></div> : <p className={styles.smallNote}>Choose the MetaMask account that controls your ENS name.</p>}
          {approvalCurrent && walletAddress && !ownerConnected ? <p className={styles.errorInline}>This browser was approved with a different MetaMask account. Reconnect the approving account to continue.</p> : null}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelTitle}><div><p className={styles.kicker}>STEP 2 OF 3</p><h2>Approve this browser</h2></div><span className={styles.index}>02</span></div>
          <p className={styles.intro}>Authorize this browser for an ENS name you control. This is one signature and does not move HBAR.</p>
          {walletAddress ? (
            <>
              <label className={styles.label} htmlFor="owner-name">ENS name you control</label>
              <input id="owner-name" className={styles.input} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" disabled={approvalCurrent && !ownerConnected} />
              <button className={styles.buttonPrimary} onClick={() => void approveDevice()} disabled={!name.trim() || Boolean(busy) || (approvalCurrent && !ownerConnected)}>{busy === "approve" ? "Waiting for MetaMask…" : approved ? "Renew approval" : "Approve this browser"}</button>
              {device?.approval ? <p className={styles.expiry}>Approved for {device.name} until {prettyDate(new Date(device.approval.expiresAt * 1000).toISOString())}.</p> : null}
              {approvalCurrent && !ownerConnected ? <p className={styles.errorInline}>Reconnect the MetaMask account that approved this device.</p> : null}
            </>
          ) : (
            <div className={styles.setupHold}>
              <strong>Connect MetaMask first</strong>
              <p>Then enter the ENS name you control and approve this browser.</p>
            </div>
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelTitle}><div><p className={styles.kicker}>STEP 3 OF 3</p><h2>Add HBAR</h2></div><span className={styles.index}>03</span></div>
          {!approved ? (
            <div className={styles.setupHold}>
              <strong>{approvalCurrent && !ownerConnected ? "Reconnect the approving account" : "Approve this browser first"}</strong>
              <p>{approvalCurrent && !ownerConnected ? "Switch MetaMask to the account shown in step 1." : "After approval, you can move testnet HBAR into a pocket controlled by this browser."}</p>
            </div>
          ) : (
            <>
              <div className={styles.balance}><span>Available balance</span><strong>{formatHbar(pocket?.balanceHbar)}</strong><small>{pocket?.pocket ? "Pocket account " + pocket.pocket : "The pocket account is created on the first transfer."}</small></div>
              <label className={styles.label} htmlFor="fund-amount">Amount to move from MetaMask</label>
              <div className={styles.amountInput}><input id="fund-amount" type="number" min="2" step="0.1" value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} /><span>HBAR</span></div>
              <p className={styles.smallNote}>Minimum 2 HBAR for account setup and recovery. This goes to your own browser pocket; it does not buy anything.</p>
              <button className={styles.buttonPrimary} onClick={() => void fundPocket()} disabled={Boolean(busy) || !(Number(fundAmount) >= 2)}>{busy === "fund" ? "Setting up pocket…" : pocket?.pocket ? "Add HBAR" : "Create pocket and add HBAR"}</button>
              <div className={styles.fundLinks}><a href="https://portal.hedera.com/faucet" target="_blank" rel="noreferrer">Get free testnet HBAR ↗</a><span>Hedera testnet</span></div>
              {pocket?.pocket && (pocket.recoveryHbar ?? 0) <= 0 ? <button className={styles.buttonQuiet} onClick={() => void finishRecoverySetup()} disabled={Boolean(busy)}>{busy === "recovery" ? "Setting up…" : "Finish pocket recovery setup"}</button> : null}
              {lastTx ? <p className={styles.txRow}>Latest transaction <TxLink txId={lastTx} /></p> : null}
              {recoveryTx ? <p className={styles.txRow}>Recovery setup <TxLink txId={recoveryTx} /></p> : null}
              {pocketReady ? <p className={styles.readyNote}>Setup complete. Every purchase still shows a price and asks you to confirm.</p> : null}
            </>
          )}
        </section>
        {approved ? (
        <section className={styles.panel}>
          <div className={styles.panelTitle}><div><p className={styles.kicker}>DEVICES / MIRROR NODE</p><h2>Connected devices</h2></div><span className={styles.index}>{devices.length.toString().padStart(2, "0")}</span></div>
          <p className={styles.intro}>Balances, outbound and inbound HBAR transfers, and allowances come from Hedera's mirror node. Inbound totals include funding and refunds, so they are not a sales total. Device keys remain on their own devices.</p>
          <div className={styles.deviceList}>
            {devices.length ? devices.map((entry, index) => (
              <article className={styles.deviceCard} key={entry.device}>
                <div className={styles.deviceHead}><div><strong>{device && isAddressEqual(entry.device, device.address) ? "This browser" : "Other browser " + (index + 1)}</strong><small>Approved {prettyDate(entry.registeredAt)}</small></div>
                  <span className={entry.revokedAt ? styles.stateOff : entry.expiresAt <= new Date().toISOString() ? styles.stateWaiting : styles.stateGood}>{entry.revokedAt ? "REVOKED" : entry.expiresAt <= new Date().toISOString() ? "EXPIRED" : "ACTIVE"}</span>
                </div>
                <div className={styles.stats}>
                  <div><span>Balance</span><b>{formatHbar(entry.pocket.balanceHbar)}</b></div>
                  <div><span>Spent</span><b>{formatHbar(entry.activity?.spentHbar)}</b></div>
                  <div><span>Received</span><b>{formatHbar(entry.activity?.receivedHbar)}</b></div>
                  <div><span>Refill budget</span><b>{formatHbar(entry.pocket.budgetHbar)}</b></div>
                </div>
                <p className={styles.deviceMeta}>{entry.pocket.pocket ? `Pocket ${entry.pocket.pocket}` : "Pocket not funded"} · approved {prettyDate(entry.registeredAt)}</p>
                {entry.activity?.truncated ? <p className={styles.smallNote}>Activity totals cover the latest {entry.activity.transactions} mirror transactions.</p> : null}
                {entry.activityError ? <p className={styles.errorInline}>Activity unavailable: {entry.activityError}</p> : null}
                {!entry.revokedAt ? (
                  <div className={styles.deviceActions}>
                    <label className={styles.budgetField}>
                      <span>Refill allowance · 0 revokes</span>
                      <input type="number" min="0" step="0.1" value={budgetAmounts[entry.device] ?? String(entry.pocket.budgetHbar ?? 0)} onChange={(event) => setBudgetAmounts((current) => ({ ...current, [entry.device]: event.target.value }))} />
                    </label>
                    <button className={styles.buttonSecondary} onClick={() => void setBudget(entry)} disabled={Boolean(busy) || !entry.pocket.pocket || !walletAddress || !isAddressEqual(walletAddress, entry.owner)}>{busy === `budget:${entry.device}` ? "Saving…" : "Save budget"}</button>
                    <button className={styles.buttonDanger} onClick={() => setRemoveTarget(entry)} disabled={Boolean(busy) || !walletAddress || !isAddressEqual(walletAddress, entry.owner)}>Remove device</button>
                  </div>
                ) : (
                  <div className={styles.deviceActions}>
                    <button className={styles.buttonSecondary} onClick={() => setRemoveTarget(entry)} disabled={Boolean(busy) || !walletAddress || !isAddressEqual(walletAddress, entry.owner)}>Recover pocket</button>
                    <p className={styles.smallNote}>Revoked {prettyDate(entry.revokedAt)}. The recovery allowance can still return its balance.</p>
                  </div>
                )}
              </article>
            )) : <div className={styles.empty}>{device?.approval ? "No registered devices were returned for this owner." : "Approve this browser to load its owner's device inventory."}</div>}
          </div>
          <button className={styles.buttonQuiet} onClick={() => void run("refresh", refresh)} disabled={!device?.approval || Boolean(busy)}>{busy === "refresh" ? "Refreshing…" : "Refresh device balances"}</button>
        </section>

        ) : null}
        {pocketReady ? (
        <section className={styles.panel}>
          <div className={styles.panelTitle}><div><p className={styles.kicker}>BUY HISTORY</p><h2>Browser purchases</h2></div></div>
          {purchases?.length ? (
            <ul className={styles.purchaseList}>{purchases.map((sale, index) => (
              <li key={sale.id ?? `${sale.txId ?? sale.tx_id ?? sale.listing}-${index}`}>
                <div><b>{sale.listing}</b><small>{sale.kind} · {formatSaleAmount(sale)} · {prettyDate(sale.createdAt ?? sale.created_at)}</small>{sale.team ? <span className={styles.teamBadge}>TEAM TEST BUY</span> : null}</div>
                {(sale.txId ?? sale.tx_id) ? <TxLink txId={sale.txId ?? sale.tx_id!} /> : <span className={styles.smallNote}>Awaiting HashScan transaction id</span>}
              </li>
            ))}</ul>
          ) : <div className={styles.empty}>{purchaseHistoryUnavailable ? "Purchase history will appear here when the sales index is available." : "Paid browser purchases will appear here with their HashScan receipts."}</div>}
          <button className={styles.buttonQuiet} onClick={() => void run("refresh", refresh)} disabled={!pocket?.pocket || Boolean(busy)}>Refresh purchase history</button>
        </section>
        ) : null}
      </div>

      <div className={notice ? styles.notice : styles.noticeHidden} role="status">{notice}</div>
      

      {removeTarget ? (
        <div className={styles.modalBackdrop} role="presentation">
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="remove-title">
            <p className={styles.kicker}>DEVICE RECOVERY</p>
            <h2 id="remove-title">Remove this device?</h2>
            <p>The refill allowance will be revoked, the available balance ({formatHbar(removeTarget.pocket.balanceHbar)}) will be swept to your MetaMask account, then the device approval will be revoked.</p>
            <p className={styles.smallNote}>MetaMask may ask you to confirm two transactions and one signature. No funds are moved until you continue.</p>
            <div className={styles.modalActions}><button className={styles.buttonSecondary} onClick={() => setRemoveTarget(null)} disabled={Boolean(busy)}>Cancel</button><button className={styles.buttonDanger} onClick={() => void removeDevice(removeTarget)} disabled={Boolean(busy)}>{busy.startsWith("remove:") ? "Removing…" : "Revoke and recover"}</button></div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
