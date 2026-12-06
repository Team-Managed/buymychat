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
  DeviceRefused,
  nameBrowserDevice,
  connectMetaMask,
  currentMetaMaskAccount,
  revokeBrowserDevice,
  sendHederaTransaction,
  waitForHederaReceipt,
} from "@/lib/browser-wallet";
import styles from "./wallet-panel.module.css";

/** Fired on window whenever the panel changes this browser's connection or pocket, so the header button refreshes. */
export const WALLET_CHANGED = "buymychat:wallet-changed";

// The first top-up creates the pocket's Hedera account and pays for its recovery allowance.
const MIN_FIRST_TOP_UP_HBAR = 2;
/** What the top-up offers: an Ask (~1 HBAR) and a Pack (~5 HBAR) with room to spare, after the ~1 HBAR allowance. */
const DEFAULT_TOP_UP_HBAR = 10;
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

const KIND_LABELS: Record<string, string> = { ask: "Ask", pack: "Pack", chats: "Chats", broker: "Broker Ask" };

/**
 * Everything this browser's wallet bought, from any of its devices (GET /api/sales?buyer=, BMC-76), newest first. A Pack
 * or Chats downloads again for free at its current version: this browser's device signs the request, and the server
 * checks the wallet bought it. Without a connected wallet it falls back to what this browser's pocket paid for.
 */
function Purchases({ pocket }: { pocket: string }) {
  const [rows, setRows] = useState<Purchase[] | null>(null);
  const [wide, setWide] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const { readBrowserDevice } = await import("@buymychat/wallet/browser");
      const wallet = (await readBrowserDevice())?.approval?.owner;
      setWide(Boolean(wallet));
      const query = wallet ? `buyer=${encodeURIComponent(wallet)}` : `payer=${encodeURIComponent(pocket)}`;
      const response = await fetch(publicApiUrl(`/api/sales?${query}`), { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`Purchases are unavailable (HTTP ${response.status}).`);
      setRows(((await response.json()) as { sales?: Purchase[] }).sales ?? []);
    })().catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Purchases are unavailable."); });
    return () => controller.abort();
  }, [pocket]);

  function save(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = Object.assign(document.createElement("a"), { href: url, download: filename });
    link.click();
    URL.revokeObjectURL(url);
  }

  async function downloadAgain(row: Purchase) {
    setBusy(row.id);
    setMessage("");
    try {
      const [{ readBrowserDevice }, { chatsJsonl, signDownload }, { privateKeyToAccount }] = await Promise.all([
        import("@buymychat/wallet/browser"),
        import("@buymychat/vault/core"),
        import("viem/accounts"),
      ]);
      const device = await readBrowserDevice();
      if (!device?.approval) throw new Error("Connect this browser to your wallet first.");
      const product = row.kind as "pack" | "chats";
      const headers = await signDownload(row.listing, product, privateKeyToAccount(device.privateKey));
      const response = await fetch(publicApiUrl(`/api/l/${encodeURIComponent(row.listing)}/${product}`), { headers, cache: "no-store" });
      // Without a purchase by this wallet, or from a device it no longer connects, the route asks for payment instead.
      if (response.status === 402) throw new Error("This wallet's purchase couldn't be confirmed from this browser. Reconnect it and try again.");
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
      if (!response.ok) throw new Error(body.error ?? `Download failed (HTTP ${response.status}).`);
      if (product === "chats") {
        save(`${row.listing}.jsonl`, chatsJsonl(body.records as Parameters<typeof chatsJsonl>[0]), "application/x-ndjson");
        save(`${row.listing}.licence.md`, String(body.licenceText ?? ""), "text/markdown;charset=utf-8");
      } else {
        save(`${row.listing}-pack.json`, JSON.stringify(body, null, 2) + "\n", "application/json");
        if (typeof body.markdown === "string") save(`${row.listing}-pack.md`, body.markdown, "text/markdown;charset=utf-8");
      }
      setMessage(`Downloaded ${row.listing}'s ${KIND_LABELS[product]} again, free, at its current version.`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Download failed.");
    } finally {
      setBusy("");
    }
  }

  if (error) return <p className={styles.fine}>{error}</p>;
  if (!rows) return <p className={styles.fine}>Loading your purchases…</p>;
  if (!rows.length) return <p className={styles.fine}>{wide ? "Nothing bought with this wallet yet." : "No purchases from this browser yet."}</p>;
  return (
    <>
      <ul className={styles.purchases} aria-label={wide ? "Your wallet's purchases, from every device" : "This browser's purchases"}>
        {rows.slice(0, 10).map((row) => (
          <li key={row.id}>
            <a href={`/l/${encodeURIComponent(row.listing)}`}>{row.listing}</a>
            <span className={styles.kind}>{KIND_LABELS[row.kind] ?? row.kind}</span>
            <span>{row.asset === "0.0.0" && /^\d+$/.test(row.amount) ? formatHbar(Number(row.amount) / 1e8) : ""}</span>
            {row.txId ? <span><PartnerLogo name="hedera" size={12} decorative /> <TxLink txId={row.txId} /></span> : null}
            {wide && (row.kind === "pack" || row.kind === "chats") ? (
              <button type="button" className={styles.again} onClick={() => void downloadAgain(row)} disabled={Boolean(busy)}>
                {busy === row.id ? "Downloading…" : "Download again"}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {message ? <p className={styles.fine} role="status">{message}</p> : null}
    </>
  );
}

/**
 * The wallet panel: everyone's onboarding (Agent context §7.12, §7.16). Connect MetaMask, connect this browser, then
 * top up its pocket to buy. A <label>.buymychat.eth name is needed only to sell (BMC-90): a wallet that has one gets
 * it back from the API, and otherwise the panel offers to claim one, only when opened to sell. Each step is skipped
 * once done: a funded pocket skips the top-up unless a purchase needs more.
 */
export default function WalletPanel({
  onClose,
  onReady,
  requiredHbar = null,
  purpose = "buy",
}: {
  onClose: () => void;
  onReady?: () => void;
  requiredHbar?: number | null;
  /** "sell" (the /sell page) also offers the name step; anything else only connects and tops up. */
  purpose?: "buy" | "sell";
}) {
  const [wallet, setWallet] = useState<Address | null>(null);
  const [device, setDevice] = useState<BrowserDevice | null>(null);
  const [connected, setConnected] = useState(false);
  const [pocket, setPocket] = useState<BrowserPocketStatus | null>(null);
  const [nameMode, setNameMode] = useState<"claim" | "have">("claim");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState(String(DEFAULT_TOP_UP_HBAR));
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [budget, setBudget] = useState("1");
  const [busy, setBusy] = useState("loading");
  const [notice, setNotice] = useState("");
  const [lastTx, setLastTx] = useState("");

  async function load(saved?: BrowserDevice | null) {
    const { readBrowserDevice, pocketStatusForDevice } = await import("@buymychat/wallet/browser");
    const current = saved === undefined ? await readBrowserDevice() : saved;
    const check = await checkBrowserConnection(current);
    const stillThere = check.device ?? (check.state === "refused" ? await readBrowserDevice() : current);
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
  const named = connected && Boolean(device?.name);
  const selling = purpose === "sell";
  const funded = Boolean(pocket?.pocket) && hasRecovery && balance > 0;
  const showTopUp = !funded || !enough || topUpOpen;
  const steps: Array<{ label: string; detail: string; done: boolean; logo?: PartnerName }> = [
    { label: "Connect", detail: "MetaMask", done: Boolean(wallet), logo: "metamask" },
    { label: "Connect", detail: "this browser", done: connected },
    { label: "Top up", detail: "to buy, on Hedera", done: connected && Boolean(pocket?.pocket) && hasRecovery, logo: "hedera" },
    ...(selling ? [{ label: "Your name", detail: "to sell, on ENS", done: named, logo: "ens" as const }] : []),
  ];

  const connectWallet = () => run("wallet", async () => setWallet(await connectMetaMask()));

  // The name goes to this browser's own wallet, so MetaMask must be on it; naming the browser needs no new signature.
  const claim = () => run("claim", async () => {
    if (!device || !walletMatches) throw new Error(`Switch MetaMask to ${shortenAddress(owner)}, the wallet this browser is connected with.`);
    const claimed = await claimBuymychatName(label, wallet!, (stage) => setNotice(
      stage === "signing" ? "Sign the claim in MetaMask. There's no fee." : "Registering your name on Sepolia… about 15 to 30 seconds.",
    ));
    // ENS can lag the claim by a block, so the API may not see the new name at once: try again for up to a minute.
    let named: BrowserDevice | null = null;
    for (let tries = 0; !named; tries++) {
      try {
        named = await nameBrowserDevice(device, claimed.name);
      } catch (error) {
        if (!(error instanceof DeviceRefused && error.status === 403) || tries >= 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    await load(named);
    setNotice(`${claimed.name} is yours, and this browser sells as it.`);
  });

  const useExisting = () => run("name", async () => {
    const value = label.trim().toLowerCase().replace(/\.buymychat\.eth$/, "");
    if (!/^[a-z0-9-]+$/.test(value)) throw new Error("Enter the label of your buymychat name, like alice for alice.buymychat.eth.");
    await load(await nameBrowserDevice(device!, `${value}.buymychat.eth`));
  });

  const connectBrowser = () => run("browser", async () => {
    const saved = await connectBrowserDevice(wallet!);
    await load(saved);
    if (saved.name) setNotice(`Connected. Your wallet's name is ${saved.name}.`);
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
            <h3 id="wallet-panel-title">{named ? <><PartnerLogo name="ens" size={24} /> <em>{device!.name}</em></> : connected ? <>Your <em>wallet</em> {shortenAddress(owner)}</> : <>Set up your <em>wallet.</em></>}</h3>
          </div>
          <button type="button" className={styles.cancel} onClick={onClose}>Close</button>
        </div>

        <ol className={styles.steps}>
          {steps.map((step, index) => (
            <li key={index} className={step.done ? styles.stepDone : styles.step}>
              <b>{String(index + 1).padStart(2, "0")}</b>
              <span className={styles.stepTitle}>{step.logo ? <PartnerLogo name={step.logo} size={20} decorative /> : null}<span>{step.label}</span></span>
              <small>{step.detail}</small>
            </li>
          ))}
        </ol>

        {busy === "loading" ? <p className={styles.intro}>Checking this browser…</p> : !wallet ? (
          <div className={styles.block}>
            <button type="button" className={styles.primary} onClick={connectWallet} disabled={Boolean(busy)}><PartnerLogo name="metamask" decorative /> {busy === "wallet" ? "Connecting…" : "Connect MetaMask"}</button>
          </div>
        ) : !connected ? (
          <div className={styles.block}>
            <p className={styles.intro}>One MetaMask signature, no fee.</p>
            <button type="button" className={styles.primary} onClick={connectBrowser} disabled={Boolean(busy)}>{busy === "browser" ? "Connecting…" : "Connect this browser"}</button>
          </div>
        ) : !showTopUp ? null : (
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

        {selling && connected && device && !device.name ? (
          <div className={styles.block}>
            <p className={styles.kicker}>TO SELL, GET A NAME</p>
            <div className={styles.tabs} role="group" aria-label="Your ENS name">
              <button type="button" aria-pressed={nameMode === "claim"} onClick={() => setNameMode("claim")}>Claim a free name</button>
              <button type="button" aria-pressed={nameMode === "have"} onClick={() => setNameMode("have")}>I already have one</button>
            </div>
            <label className={styles.ensName}>
              <span className={styles.ensLabel}><PartnerLogo name="ens" size={16} decorative /><span>Your ENS name</span></span>
              <span className={styles.nameInput}>
                <input type="text" autoComplete="off" spellCheck={false} placeholder="alice" size={Math.max((label || "alice").length + 1, 6)} value={label} onChange={(event) => setLabel(event.target.value)} disabled={Boolean(busy)} />
                <b>.buymychat.eth</b>
              </span>
            </label>
            {nameMode === "claim" ? (
              <>
                <p className={styles.warning}>The name&apos;s address is set to this wallet, {shortenAddress(owner)}, and can&apos;t be changed later. Every sale of your listings is paid to this name, so to this wallet. A lost wallet means a lost name.</p>
                <button type="button" className={styles.primary} onClick={claim} disabled={Boolean(busy) || !label.trim()}>{busy === "claim" ? "Claiming…" : "Claim this name"}</button>
                <p className={styles.fine}>One MetaMask signature, no fee: our server registers the name on Sepolia and pays the gas.</p>
              </>
            ) : (
              <button type="button" className={styles.primary} onClick={useExisting} disabled={Boolean(busy) || !label.trim()}>{busy === "name" ? "Checking…" : "Use this name"}</button>
            )}
          </div>
        ) : null}

        {connected && device ? (
          <div className={styles.summary}>
            {device.name ? <p>Sales are paid to {device.name}: <code>{owner}</code></p> : <p>Wallet <code>{owner}</code></p>}
            <p>This browser <code>{shortenAddress(device.address)}</code> · <PartnerLogo name="hedera" size={13} /> pocket {pocket?.pocket ? <><code>{pocket.pocket}</code> · <strong>{formatHbar(balance)}</strong></> : "not topped up yet"}
              {!showTopUp ? <> · <button type="button" className={styles.link} onClick={() => setTopUpOpen(true)} disabled={Boolean(busy)}>Top up more</button></> : null}</p>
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
