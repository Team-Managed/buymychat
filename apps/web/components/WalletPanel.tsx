"use client";

import { useEffect, useState } from "react";
import { isAddressEqual, toHex, type Address } from "viem";
import type { BrowserDevice, BrowserPocketStatus } from "@buymychat/wallet/browser";
import { TxLink } from "@/components/ui/domain";
import { PartnerLogo, type PartnerName } from "./PartnerLogo";
import { shortenAddress } from "@/lib/format-address";
import { publicApiUrl } from "@/lib/public-api";
import {
  checkBrowserConnection,
  claimBuymychatName,
  connectBrowserDevice,
  connectMetaMask,
  currentMetaMaskAccount,
  DeviceRefused,
  revokeBrowserDevice,
  sendHederaTransaction,
  waitForHederaReceipt,
} from "@/lib/browser-wallet";
import styles from "./wallet-panel.module.css";

/** Fired on window whenever the panel changes this browser's connection or pocket, so the header button refreshes. */
export const WALLET_CHANGED = "buymychat:wallet-changed";

// The first top-up creates the pocket's Hedera account and pays for its recovery allowance.
const MIN_FIRST_TOP_UP_HBAR = 2;
const FAUCET = "https://portal.hedera.com/faucet";

function hbarValue(hbar: number) {
  return toHex(BigInt(Math.round(hbar * 1e8)) * BigInt(1e10));
}

export function formatHbar(value: number) {
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value)} HBAR`;
}

function errorText(error: unknown) {
  if ((error as { code?: number })?.code === 4001) return "You declined in MetaMask. Try again when you're ready.";
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

type Purchase = { id: string; listing: string; kind: string; amount: string; asset: string; txId: string | null; createdAt: string };

/** This browser's purchases: the sales its pocket paid for, newest first (GET /api/sales?payer=). */
function Purchases({ pocket }: { pocket: string }) {
  const [rows, setRows] = useState<Purchase[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(publicApiUrl(`/api/sales?payer=${encodeURIComponent(pocket)}`), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Purchases are unavailable (HTTP ${response.status}).`);
        const body = await response.json() as { sales?: Purchase[] };
        setRows(body.sales ?? []);
      })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Purchases are unavailable."); });
    return () => controller.abort();
  }, [pocket]);

  if (error) return <p className={styles.fine}>{error}</p>;
  if (!rows) return <p className={styles.fine}>Loading this browser&apos;s purchases…</p>;
  if (!rows.length) return <p className={styles.fine}>No purchases from this browser yet.</p>;
  return (
    <ul className={styles.purchases} aria-label="This browser's purchases">
      {rows.slice(0, 10).map((row) => (
        <li key={row.id}>
          <a href={`/l/${encodeURIComponent(row.listing)}`}>{row.listing}</a>
          <span>{row.kind === "dataset" ? "chats" : row.kind}{row.asset === "0.0.0" && /^\d+$/.test(row.amount) ? ` · ${formatHbar(Number(row.amount) / 1e8)}` : ""}</span>
          {row.txId ? <span><PartnerLogo name="hedera" size={12} decorative /> <TxLink txId={row.txId} /></span> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The wallet panel: everyone's onboarding, buyers and sellers alike (Agent context §7.12, §7.16). Connect MetaMask,
 * claim or reuse a <label>.buymychat.eth name, connect this browser, top up its pocket. Each step is skipped once done.
 */
export default function WalletPanel({
  onClose,
  onReady,
  requiredHbar = null,
}: {
  onClose: () => void;
  onReady?: () => void;
  requiredHbar?: number | null;
}) {
  const [wallet, setWallet] = useState<Address | null>(null);
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [connected, setConnected] = useState(false);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);
  const [nameMode, setNameMode] = useState<"claim" | "have">("claim");
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState(String(MIN_FIRST_TOP_UP_HBAR));
  const [budget, setBudget] = useState("1");
  const [busy, setBusy] = useState("loading");
  const [notice, setNotice] = useState("");
  const [lastTx, setLastTx] = useState("");

  async function load(saved?: BrowserDevice | null) {
    const { readBrowserDevice, pocketStatusForDevice } = await import("@buymychat/wallet/browser");
    const current = saved === undefined ? await readBrowserDevice() : saved;
    const check = await checkBrowserConnection(current);
    const stillThere = check.state === "refused" ? await readBrowserDevice() : current;
    setDevice(stillThere);
    setConnected(check.state === "connected");
    if (check.reason) setNotice(check.reason);
    // Look the pocket up by the device address: it exists as soon as the first top-up lands, even if setup stopped there.
    const pocketOwner = stillThere?.approval?.owner ?? stillThere?.pocketOwner;
    setPocket(stillThere ? await pocketStatusForDevice(stillThere.address, pocketOwner).catch(() => null) : null);
    window.dispatchEvent(new Event(WALLET_CHANGED));
  }

  useEffect(() => {
    void (async () => {
      try {
        setWallet(await currentMetaMaskAccount().catch(() => null));
        await load();
      } catch (error) {
        setNotice(errorText(error));
      } finally {
        setBusy("");
      }
    })();
  }, []);

  async function run(step: string, action: () => Promise<void>) {
    setBusy(step);
    setNotice("");
    try {
      await action();
    } catch (error) {
      if (error instanceof DeviceRefused && error.status === 403) setName("");
      setNotice(errorText(error));
    } finally {
      setBusy("");
    }
  }

  const owner = device?.approval?.owner;
  const walletMatches = Boolean(wallet && owner && isAddressEqual(wallet, owner));
  const hasRecovery = (pocket?.recoveryHbar ?? 0) > 0;
  const balance = pocket?.balanceHbar ?? 0;
  const enough = requiredHbar === null || balance + 1e-8 >= requiredHbar;
  const ready = connected && Boolean(pocket?.pocket) && hasRecovery && enough;
  const minTopUp = pocket?.pocket ? 0.1 : MIN_FIRST_TOP_UP_HBAR;
  const steps: Array<{ label: string; detail: string; done: boolean; logo?: PartnerName }> = [
    { label: "Connect", detail: "MetaMask", done: Boolean(wallet), logo: "metamask" },
    { label: "Your ENS name", detail: "buymychat.eth", done: connected || Boolean(name), logo: "ens" },
    { label: "Connect", detail: "this browser", done: connected },
    { label: "Top up", detail: "its pocket, on Hedera", done: connected && Boolean(pocket?.pocket) && hasRecovery, logo: "hedera" },
  ];

  const connectWallet = () => run("wallet", async () => setWallet(await connectMetaMask()));

  const claim = () => run("claim", async () => {
    const claimed = await claimBuymychatName(label, wallet!, (stage) => setNotice(
      stage === "signing" ? "Sign the claim in MetaMask. There's no fee." : "Registering your name on Sepolia… about 15 to 30 seconds.",
    ));
    setName(claimed.name);
    setNotice(`${claimed.name} is yours. Now connect this browser.`);
  });

  const useExisting = () => run("name", async () => {
    const value = label.trim().toLowerCase().replace(/\.buymychat\.eth$/, "");
    if (!/^[a-z0-9-]+$/.test(value)) throw new Error("Enter the label of your buymychat name, like alice for alice.buymychat.eth.");
    setName(`${value}.buymychat.eth`);
  });

  const connectBrowser = () => run("browser", async () => {
    const saved = await connectBrowserDevice(wallet!, name);
    await load(saved);
  });

  const topUp = () => run("topup", async () => {
    if (!device || !walletMatches) throw new Error(`Switch MetaMask to ${shortenAddress(owner)}, the wallet this browser is connected with.`);
    const hbar = Number(amount);
    if (!(hbar >= minTopUp)) throw new Error(`Top up at least ${minTopUp} HBAR.`);
    setNotice(`Sending ${hbar} HBAR to this browser's pocket…`);
    const hash = await sendHederaTransaction(wallet!, { to: device.address, value: hbarValue(hbar) });
    setLastTx(hash);
    await waitForHederaReceipt(hash);
    await finishPocket();
  });

  const setBudgetTo = (hbar: number) => run("budget", async () => {
    if (!device || !walletMatches) throw new Error(`Switch MetaMask to ${shortenAddress(owner)}, the wallet this browser is connected with.`);
    if (!(hbar >= 0)) throw new Error("Enter a budget in HBAR.");
    const { budgetCall } = await import("@buymychat/wallet/browser");
    const hash = await sendHederaTransaction(wallet!, budgetCall(wallet!, device.address, hbar));
    setLastTx(hash);
    await waitForHederaReceipt(hash);
    await load(device);
    setNotice(hbar > 0 ? `Spending budget set to ${hbar} HBAR.` : "Spending budget revoked.");
  });

  const topUpFromBudget = () => run("topup", async () => {
    const { topUpFromBudget: draw } = await import("@buymychat/wallet/browser");
    setLastTx(await draw(device!, Number(amount)));
    await load(device);
    setNotice("Pocket topped up from your spending budget.");
  });

  const disconnect = () => run("disconnect", async () => {
    if (!device) return;
    const { closeBrowserPocket } = await import("@buymychat/wallet/browser");
    if ((pocket?.budgetHbar ?? 0) > 0) {
      if (!walletMatches) throw new Error(`Switch MetaMask to ${shortenAddress(owner)} first, to revoke this browser's spending budget.`);
      setNotice("Revoking the spending budget in MetaMask…");
      const { budgetCall } = await import("@buymychat/wallet/browser");
      await waitForHederaReceipt(await sendHederaTransaction(wallet!, budgetCall(wallet!, device.address, 0)));
    }
    setNotice("Returning the pocket's HBAR to your wallet…");
    const closeTx = await closeBrowserPocket(device);
    await revokeBrowserDevice(device);
    if (closeTx) setLastTx(closeTx);
    setName("");
    await load(null);
    setNotice("This browser is disconnected, and its pocket's HBAR went back to your wallet.");
  });

  async function finishPocket() {
    const { initializeBrowserPocket } = await import("@buymychat/wallet/browser");
    let current = device!;
    if (!hasRecovery) {
      setNotice("Setting up the pocket's recovery allowance, so your wallet can always take the HBAR back…");
      current = (await initializeBrowserPocket(current)).device;
    }
    await load(current);
    setNotice("Pocket topped up.");
  }

  return (
    <div className={styles.backdrop} role="presentation">
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="wallet-panel-title">
        <div className={styles.heading}>
          <div>
            <p className={styles.kicker}>WALLET</p>
            <h3 id="wallet-panel-title">{connected && device?.name ? <><PartnerLogo name="ens" size={24} /> <em>{device.name}</em></> : <>Set up your <em>wallet.</em></>}</h3>
          </div>
          <button type="button" className={styles.cancel} onClick={onClose}>Close</button>
        </div>

        <ol className={styles.steps}>
          {steps.map((step, index) => (
            <li key={index} className={step.done ? styles.stepDone : styles.step}>
              <b>{String(index + 1).padStart(2, "0")}</b><span>{step.logo ? <><PartnerLogo name={step.logo} size={13} decorative /> </> : null}{step.label}</span><small>{step.detail}</small>
            </li>
          ))}
        </ol>

        {busy === "loading" ? <p className={styles.intro}>Checking this browser…</p> : !wallet ? (
          <div className={styles.block}>
            <p className={styles.intro}>Everyone starts here, buyers and sellers alike. MetaMask connects on Hedera testnet.</p>
            <button type="button" className={styles.primary} onClick={connectWallet} disabled={Boolean(busy)}><PartnerLogo name="metamask" decorative /> {busy === "wallet" ? "Connecting…" : "Connect MetaMask"}</button>
          </div>
        ) : !connected && !name ? (
          <div className={styles.block}>
            <div className={styles.tabs} role="group" aria-label="Your ENS name">
              <button type="button" aria-pressed={nameMode === "claim"} onClick={() => setNameMode("claim")}>Claim a free name</button>
              <button type="button" aria-pressed={nameMode === "have"} onClick={() => setNameMode("have")}>I already have one</button>
            </div>
            <label className={styles.ensName}>
              <span><PartnerLogo name="ens" size={12} decorative /> Your ENS name</span>
              <span className={styles.nameInput}>
                <input type="text" autoComplete="off" spellCheck={false} placeholder="alice" value={label} onChange={(event) => setLabel(event.target.value)} disabled={Boolean(busy)} />
                <b>.buymychat.eth</b>
              </span>
            </label>
            {nameMode === "claim" ? (
              <>
                <p className={styles.warning}>The name&apos;s address is set to this wallet, {shortenAddress(wallet)}, and can&apos;t be changed later. Every sale of your listings is paid to this name, so to this wallet. A lost wallet means a lost name.</p>
                <button type="button" className={styles.primary} onClick={claim} disabled={Boolean(busy) || !label.trim()}>{busy === "claim" ? "Claiming…" : "Claim this name"}</button>
                <p className={styles.fine}>One MetaMask signature, no fee: our server registers the name on Sepolia and pays the gas.</p>
              </>
            ) : (
              <button type="button" className={styles.primary} onClick={useExisting} disabled={Boolean(busy) || !label.trim()}>Use this name</button>
            )}
          </div>
        ) : !connected ? (
          <div className={styles.block}>
            <p className={styles.intro}>Connect this browser as <PartnerLogo name="ens" size={14} /> <strong>{name}</strong>. MetaMask asks for one signature, with no fee. After that, this browser signs and pays by itself, without a popup each time.</p>
            <button type="button" className={styles.primary} onClick={connectBrowser} disabled={Boolean(busy)}>{busy === "browser" ? "Connecting…" : "Connect this browser"}</button>
            <button type="button" className={styles.link} onClick={() => setName("")} disabled={Boolean(busy)}>Use another name</button>
          </div>
        ) : (
          <div className={styles.block}>
            {requiredHbar !== null && !enough ? <p className={styles.lowBalance}>This purchase needs {formatHbar(requiredHbar)}. The pocket has {formatHbar(balance)}.</p> : null}
            <p className={styles.intro}>Top up this browser&apos;s pocket from MetaMask. It pays for your Asks, Packs and Chats. Keep it small: its key lives in this browser.</p>
            {pocket?.pocket && !hasRecovery ? (
              <button type="button" className={styles.secondary} onClick={() => run("topup", finishPocket)} disabled={Boolean(busy) || !walletMatches}>{busy === "topup" ? "Setting up…" : "Finish pocket setup"}</button>
            ) : null}
            <div className={styles.actions}>
              <label className={styles.amount}>
                <span>Top-up amount</span>
                <input type="number" min={minTopUp} step="0.1" value={amount} onChange={(event) => setAmount(event.target.value)} disabled={Boolean(busy)} />
                <b>HBAR</b>
              </label>
              <button type="button" className={styles.primary} onClick={topUp} disabled={Boolean(busy) || Number(amount) < minTopUp}><PartnerLogo name="hedera" decorative /> {busy === "topup" ? "Topping up…" : "Top up"}</button>
            </div>
            {(pocket?.budgetHbar ?? 0) > 0 && hasRecovery ? (
              <button type="button" className={styles.secondary} onClick={topUpFromBudget} disabled={Boolean(busy) || !(Number(amount) > 0)}>Top up from your spending budget ({formatHbar(pocket?.budgetHbar ?? 0)} left), no MetaMask</button>
            ) : null}
            <a className={styles.faucet} href={FAUCET} target="_blank" rel="noreferrer">Get free testnet HBAR ↗</a>
          </div>
        )}

        {connected && device ? (
          <div className={styles.summary}>
            <p>Sales are paid to this name: <code>{owner}</code></p>
            <p>This browser <code>{shortenAddress(device.address)}</code> · <PartnerLogo name="hedera" size={13} /> pocket {pocket?.pocket ? <><code>{pocket.pocket}</code> · <strong>{formatHbar(balance)}</strong></> : "not topped up yet"}</p>
            {pocket?.pocket && hasRecovery && walletMatches ? (
              <div className={styles.actions}>
                <label className={styles.amount}>
                  <span>Spending budget</span>
                  <input type="number" min="0" step="0.5" value={budget} onChange={(event) => setBudget(event.target.value)} disabled={Boolean(busy)} />
                  <b>HBAR</b>
                </label>
                <button type="button" className={styles.secondary} onClick={() => setBudgetTo(Number(budget))} disabled={Boolean(busy)}>{busy === "budget" ? "Waiting for MetaMask…" : "Set budget"}</button>
              </div>
            ) : null}
            {pocket?.pocket && hasRecovery ? (
              <p className={styles.fine}>
                Budget: {formatHbar(pocket.budgetHbar ?? 0)}. This browser may top up its pocket from your wallet by itself, up to the budget. Each change costs about 1.5 testnet HBAR.
                {(pocket.budgetHbar ?? 0) > 0 && walletMatches ? <> <button type="button" className={styles.link} onClick={() => setBudgetTo(0)} disabled={Boolean(busy)}>Revoke the budget</button></> : null}
              </p>
            ) : null}
            {pocket?.pocket ? <><p className={styles.kicker}>PURCHASES</p><Purchases pocket={pocket.pocket} /></> : null}
            <button type="button" className={styles.link} onClick={disconnect} disabled={Boolean(busy)}>{busy === "disconnect" ? "Disconnecting…" : "Disconnect this browser"}</button>
            {wallet && !walletMatches ? <p className={styles.warning}>MetaMask is on {shortenAddress(wallet)}. Switch to {shortenAddress(owner)} to top up or disconnect.</p> : null}
          </div>
        ) : null}

        {lastTx ? <p className={styles.tx}><PartnerLogo name="hedera" size={12} decorative /> Last transaction <TxLink txId={lastTx} /></p> : null}
        {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
        {ready && onReady ? <button type="button" className={styles.continue} onClick={onReady}>Continue <span aria-hidden="true">→</span></button> : null}
      </section>
    </div>
  );
}
