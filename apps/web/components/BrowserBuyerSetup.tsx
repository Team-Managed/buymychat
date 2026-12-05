"use client";

import { useEffect, useState } from "react";
import { createPublicClient, isAddressEqual, toHex, http, type Address } from "viem";
import { normalize } from "viem/ens";
import { sepolia } from "viem/chains";
import type { BrowserDevice, BrowserPocketStatus } from "@buymychat/wallet/browser";
import { TxLink } from "@/components/ui/domain";
import { shortenAddress } from "@/lib/format-address";
import { approveBrowserDeviceLocally, connectMetaMask, currentMetaMaskAccount, sendHederaTransaction, waitForHederaReceipt } from "@/lib/browser-wallet";
import styles from "./browser-buyer-setup.module.css";

const ensClient = createPublicClient({ chain: sepolia, transport: http(process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || undefined) });

function hbarValue(value: number) {
  const tinybars = BigInt(Math.round(value * 100_000_000));
  return toHex(tinybars * BigInt(10_000_000_000));
}

function formatHbar(value: number) {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value)} HBAR`;
}

function errorText(error: unknown) {
  const code = (error as { code?: number })?.code;
  if (code === 4001) return "MetaMask request declined. Retry when you are ready.";
  return error instanceof Error ? error.message : "Wallet setup failed.";
}

export default function BrowserBuyerSetup({ onReady, onCancel, requiredHbar = null }: { onReady: () => void; onCancel: () => void; requiredHbar?: number | null }) {
  const [walletAddress, setWalletAddress] = useState<Address | null>(null);
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);
  const [ensName, setEnsName] = useState("");
  const [fundAmount, setFundAmount] = useState("2");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [lastTx, setLastTx] = useState("");
  const [recoveryTx, setRecoveryTx] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      import("@buymychat/wallet/browser").then(({ readBrowserDevice }) => readBrowserDevice()).catch(() => null),
      currentMetaMaskAccount().catch(() => null),
    ]).then(async ([saved, account]) => {
      if (!active) return;
      setDevice(saved);
      setWalletAddress(account);
      setEnsName(saved?.name ?? "");
      if (saved) {
        const { browserPocketStatus } = await import("@buymychat/wallet/browser");
        const status = await browserPocketStatus(saved).catch(() => null);
        if (active) setPocket(status);
      }
    });
    return () => { active = false; };
  }, []);

  const approval = device?.approval;
  const pocketOwner = approval?.owner ?? device?.pocketOwner;
  const ownerMatches = Boolean(walletAddress && approval?.owner && isAddressEqual(walletAddress, approval.owner));
  const approved = Boolean(device?.name && approval && isAddressEqual(approval.device, device.address) && approval.expiresAt > Math.floor(Date.now() / 1000) && ownerMatches);
  const currentBalanceHbar = pocket?.balanceHbar ?? 0;
  const enoughForQuote = requiredHbar === null || currentBalanceHbar + 1e-8 >= requiredHbar;
  const ready = Boolean(approved && pocket?.pocket && (pocket.recoveryHbar ?? 0) > 0 && enoughForQuote);

  async function connect() {
    setBusy("connect");
    setNotice("");
    try {
      setWalletAddress(await connectMetaMask());
      setNotice("MetaMask is connected to Hedera testnet.");
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy("");
    }
  }

  async function approveBrowser() {
    setBusy("approve");
    setNotice("");
    try {
      if (!walletAddress) throw new Error("Connect MetaMask first.");
      const name = normalize(ensName.trim());
      const resolvedAddress = await ensClient.getEnsAddress({ name });
      if (!resolvedAddress || !isAddressEqual(resolvedAddress, walletAddress)) {
        throw new Error("That ENS name's ETH address does not match the connected MetaMask account.");
      }

      const saved = await approveBrowserDeviceLocally(walletAddress, name);
      setDevice(saved);
      setEnsName(name);
      setNotice(`This browser is approved for ${name}. Approval stays in this browser.`);
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy("");
    }
  }

  async function fundPocket() {
    setBusy("fund");
    setNotice("");
    try {
      if (!walletAddress) throw new Error("Connect MetaMask first.");
      if (!approved || !device?.approval) throw new Error("Approve this browser with an ENS name first.");
      const amount = Number(fundAmount);
      if (!(amount >= 2)) throw new Error("Fund at least 2 HBAR for pocket creation and recovery setup.");

      const { loadOrCreateBrowserDevice, browserPocketStatus, initializeBrowserPocket } = await import("@buymychat/wallet/browser");
      let activeDevice = device ?? await loadOrCreateBrowserDevice();
      if (!isAddressEqual(activeDevice.approval?.owner ?? activeDevice.pocketOwner ?? walletAddress, walletAddress)) {
        throw new Error("This browser pocket belongs to another MetaMask account. Reconnect that account before adding funds.");
      }
      setDevice(activeDevice);

      setNotice(`Sending ${amount} HBAR to this browser’s pocket…`);
      const hash = await sendHederaTransaction(walletAddress, { to: activeDevice.address, value: hbarValue(amount) });
      setLastTx(hash);
      await waitForHederaReceipt(hash);

      const setup = await initializeBrowserPocket(activeDevice);
      activeDevice = setup.device;
      setDevice(activeDevice);
      setRecoveryTx(setup.recoveryTx ?? "");
      const status = await browserPocketStatus(activeDevice).catch(() => null);
      setPocket(status);
      setNotice("Pocket funded. Its recovery allowance is being confirmed on the mirror node.");
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy("");
    }
  }

  async function finishRecovery() {
    setBusy("recovery");
    setNotice("");
    try {
      if (!device || !walletAddress) throw new Error("Connect the MetaMask account that funded this pocket.");
      if (!approved) throw new Error("Approve this browser with its ENS name before setting up recovery.");
      const { initializeBrowserPocket, browserPocketStatus } = await import("@buymychat/wallet/browser");
      const setup = await initializeBrowserPocket(device);
      setDevice(setup.device);
      setRecoveryTx(setup.recoveryTx ?? "");
      setPocket(await browserPocketStatus(setup.device));
      setNotice("Pocket recovery setup is complete.");
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={styles.setup} aria-labelledby="buyer-setup-title">
      <div className={styles.heading}>
        <div><p className={styles.kicker}>FIRST PURCHASE SETUP</p><h3 id="buyer-setup-title">Connect and fund this browser</h3></div>
        <button type="button" className={styles.cancel} onClick={onCancel}>Close</button>
      </div>
      <p className={styles.intro}>Approve this browser with an ENS name whose ETH address resolves to your connected MetaMask account. The signed approval stays in this browser; buyer setup does not register a device with an API. MetaMask then funds a small Hedera pocket. No purchase is made during setup.</p>
      {requiredHbar !== null ? <p className={styles.lowBalance}>This quote needs {formatHbar(requiredHbar)}. Your pocket has {formatHbar(currentBalanceHbar)}. Add HBAR here to continue.</p> : null}

      <div className={styles.steps}>
        <div className={walletAddress ? styles.stepDone : styles.step}><b>01</b><span>Connect</span><small>MetaMask</small></div>
        <div className={approved ? styles.stepDone : styles.step}><b>02</b><span>Approve</span><small>ENS identity</small></div>
        <div className={ready ? styles.stepDone : styles.step}><b>03</b><span>Fund</span><small>your pocket</small></div>
      </div>

      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={() => void connect()} disabled={Boolean(busy)}>{busy === "connect" ? "Connecting…" : walletAddress ? "Reconnect MetaMask" : "Connect MetaMask"}</button>
        <label className={styles.ensName}>
          <span>ENS name</span>
          <input type="text" autoComplete="off" spellCheck={false} placeholder="you.eth" value={ensName} onChange={(event) => setEnsName(event.target.value)} disabled={!walletAddress || Boolean(busy)} />
        </label>
        <button type="button" className={styles.secondary} onClick={() => void approveBrowser()} disabled={!walletAddress || !ensName.trim() || Boolean(busy)}>{busy === "approve" ? "Approving…" : approved ? "Approve another ENS name" : "Approve browser"}</button>
        <label className={styles.amount}>
          <span>Amount to add</span>
          <input type="number" min="2" step="0.1" value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} disabled={!approved || Boolean(busy)} />
          <b>HBAR</b>
        </label>
        <button type="button" className={styles.primary} onClick={() => void fundPocket()} disabled={!approved || Boolean(busy) || Number(fundAmount) < 2}>
          {busy === "fund" ? "Setting up pocket…" : pocket?.pocket ? "Add HBAR" : "Create pocket and add HBAR"}
        </button>
      </div>

      {walletAddress ? <p className={styles.wallet}>Connected <code>{shortenAddress(walletAddress)}</code> · Hedera testnet</p> : null}
      {approved ? <p className={styles.wallet}>Approved as <strong>{device?.name}</strong> · {shortenAddress(device?.approval?.owner)}</p> : null}
      {pocket?.pocket ? <p className={styles.balance}>Pocket balance <strong>{formatHbar(pocket.balanceHbar)}</strong>{pocketOwner ? <span> · recovery wallet {shortenAddress(pocketOwner)}</span> : null}</p> : null}
      {ownerMatches && pocket?.pocket && (pocket.recoveryHbar ?? 0) <= 0 ? <button type="button" className={styles.secondary} onClick={() => void finishRecovery()} disabled={Boolean(busy)}>{busy === "recovery" ? "Setting up recovery…" : "Finish pocket recovery setup"}</button> : null}
      {lastTx ? <p className={styles.tx}>Funding transaction <TxLink txId={lastTx} /></p> : null}
      {recoveryTx ? <p className={styles.tx}>Recovery allowance <TxLink txId={recoveryTx} /></p> : null}
      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      {ready ? <button type="button" className={styles.continue} onClick={onReady}>Continue to this listing’s price <span aria-hidden="true">→</span></button> : null}
      <a className={styles.faucet} href="https://portal.hedera.com/faucet" target="_blank" rel="noreferrer">Get free testnet HBAR ↗</a>
    </section>
  );
}
