"use client";

import { useEffect, useState } from "react";
import { skillName } from "@buymychat/vault/core";
import { SyntheticBadge, TxLink } from "@/components/ui/domain";
import WalletPanel from "./WalletPanel";
import { PartnerLogo } from "./PartnerLogo";
import { publicApiUrl } from "@/lib/public-api";
import styles from "./browser-purchase.module.css";

type CreatePayment = typeof import("@buymychat/wallet/browser").createPayment;
type PaymentPayload = Awaited<ReturnType<CreatePayment>>;
type PaymentRequirements = Parameters<CreatePayment>[1];
type PaymentResource = NonNullable<PaymentPayload["resource"]>;
type BrowserDevice = import("@buymychat/wallet/browser").BrowserDevice;
type Mode = "ask" | "pack" | "chats";
type PendingPurchase = {
  mode: Mode;
  method: "POST" | "GET";
  url: string;
  body?: { question: string };
  requirement: PaymentRequirements;
  resource: PaymentResource;
  priceHbar: number;
  priceUsd: number;
  description: string;
  paymentHeader?: string;
};

type PurchaseAnswer = {
  answer: string;
  // A listing's Ask cites its node types; the Broker's cites the listing each node came from (Agent context 7.5).
  citations?: Array<{ nodeId: string; type?: string; listing?: string; title: string }>;
  /** The Broker's own purchases: which listings it bought an Ask from. */
  spent?: Array<{ listing: string; amount: string; txId: string | null }>;
  synthetic?: boolean;
};

type PackReply = {
  listing: string;
  title?: string;
  nodes?: Array<{ id: string; title: string; type: string }>;
  excerpts?: Array<{ nodeId: string; chatHash: string; text: string }>;
  markdown?: string;
  synthetic?: boolean;
};

/** The Chats reply (Agent context 7.14): one record per JSONL line, and the licence that ships with them. */
type ChatsDownload = { listing: string; licence: string; licenceText: string; count: number; records: Array<{ synthetic?: boolean }>; synthetic?: boolean };

const PRODUCT_NAMES: Record<Mode, string> = { ask: "Ask", pack: "Pack", chats: "Chats" };

type SavedPurchaseReceipt = {
  mode: Mode;
  txId: string | null;
  purchasedAt: string;
};

function decodeBase64Json<T>(encoded: string): T {
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function encodeBase64Json(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function transactionFrom(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  for (const key of ["transaction", "transactionId", "txId", "tx_id"]) {
    if (typeof row[key] === "string") return row[key] as string;
  }
  return null;
}

const SESSION_SPEND_KEY = "buymychat:buyer-spend-usd";
const PURCHASE_RECEIPT_PREFIX = "buymychat:purchase-receipt:v1:";

function purchaseReceiptKey(listing: string, deviceAddress: string) {
  return `${PURCHASE_RECEIPT_PREFIX}${encodeURIComponent(listing.toLowerCase())}:${deviceAddress.toLowerCase()}`;
}

function parseSavedPurchaseReceipt(value: string | null): SavedPurchaseReceipt | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<SavedPurchaseReceipt>;
    if ((parsed.mode !== "ask" && parsed.mode !== "pack" && parsed.mode !== "chats") || typeof parsed.purchasedAt !== "string" || !Number.isFinite(Date.parse(parsed.purchasedAt))) return null;
    return { mode: parsed.mode, txId: typeof parsed.txId === "string" && parsed.txId ? parsed.txId : null, purchasedAt: parsed.purchasedAt };
  } catch {
    return null;
  }
}

function readSessionSpendUsd() {
  try {
    const value = Number(sessionStorage.getItem(SESSION_SPEND_KEY) ?? "0");
    return Number.isFinite(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function hbarPrice(value: number) {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 8 }).format(value);
}

function usdPriceFromDescription(description: string) {
  const match = /\$(\d+(?:\.\d+)?)/.exec(description);
  return match ? Number(match[1]) : Number.NaN;
}

/** The listings a Broker offer buys from, with their Ask prices (BMC-93); empty when it lists none. */
function brokerAsks(requirement: PaymentRequirements): string {
  const asks: unknown = requirement.extra?.brokerAsks;
  return Array.isArray(asks) ? asks.map((ask: { listing?: unknown; priceUsd?: unknown }) => `${String(ask.listing)} ($${String(ask.priceUsd)})`).join(", ") : "";
}

function downloadText(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function paymentError(status: number, body: unknown) {
  const error = body && typeof body === "object" && "error" in body && typeof body.error === "string"
    ? body.error
    : "";
  if (status === 413) return "That question is too long. Keep it under 2,000 characters.";
  if (status === 404) return error || "This listing isn't published, or it was withdrawn.";
  if (status === 409) return "This payment was already used. Prepare a new price quote before trying again.";
  if (status === 402) return "Payment settlement failed. Nothing was delivered; check the pocket and try again.";
  if (status === 503) return error || "The service is busy. You were not charged; try again shortly.";
  return error || `The request failed (HTTP ${status}).`;
}

function withTransaction(responseHeader: string | null) {
  if (!responseHeader) return null;
  try {
    return transactionFrom(decodeBase64Json<unknown>(responseHeader));
  } catch {
    return null;
  }
}

/**
 * Ask, Buy Pack and Buy Chats for one listing, paid by this browser's pocket. A product shows only when it has a price:
 * pass the listing's ENS price (askPrice, packPrice, chatsPrice), or null when it has none. Leaving askPrice or packPrice
 * out shows that product anyway; Chats shows only with a chatsPrice. A Pack or Chats this wallet bought before downloads
 * again for free (BMC-76).
 */
export default function BrowserPurchaseActions({
  listing,
  synthetic = false,
  maxSpendUsd = 0.5,
  askPrice,
  packPrice,
  chatsPrice,
  askUrl,
  title = "Buy the Pack",
  askLabel = "Ask the Broker",
}: {
  listing: string;
  synthetic?: boolean;
  maxSpendUsd?: number;
  askPrice?: string | null;
  packPrice?: string | null;
  chatsPrice?: string | null;
  /** Where the Ask goes when it isn't this listing's own: the Broker box on /listings asks /api/broker/ask (BMC-22). */
  askUrl?: string;
  title?: string;
  askLabel?: string;
}) {
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<PendingPurchase | null>(null);
  const [answer, setAnswer] = useState<PurchaseAnswer | null>(null);
  const [pack, setPack] = useState<PackReply | null>(null);
  const [chats, setChats] = useState<ChatsDownload | null>(null);
  const [licenceText, setLicenceText] = useState("");
  /** True when the last Pack or Chats came back free, because this wallet bought it before. */
  const [again, setAgain] = useState(false);
  const [transaction, setTransaction] = useState("");
  const [savedReceipt, setSavedReceipt] = useState<SavedPurchaseReceipt | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [spentUsd, setSpentUsd] = useState(0);
  const [setupIntent, setSetupIntent] = useState<PendingPurchase["mode"] | null>(null);
  const [setupRequiredHbar, setSetupRequiredHbar] = useState<number | null>(null);

  useEffect(() => {
    setSpentUsd(readSessionSpendUsd());
  }, []);

  useEffect(() => {
    let active = true;
    setSavedReceipt(null);
    void (async () => {
      try {
        const { readBrowserDevice } = await import("@buymychat/wallet/browser");
        const device = await readBrowserDevice();
        if (!device) return;
        const receipt = parseSavedPurchaseReceipt(localStorage.getItem(purchaseReceiptKey(listing, device.address)));
        if (active) setSavedReceipt(receipt);
      } catch {
        // Receipt recovery is best-effort when browser storage is unavailable.
      }
    })();
    return () => { active = false; };
  }, [listing]);

  async function prepare(mode: PendingPurchase["mode"]) {
    setBusy("quote");
    setNotice("");
    setAnswer(null);
    setPack(null);
    setChats(null);
    setAgain(false);
    setTransaction("");
    try {
      if (mode === "ask" && !question.trim()) throw new Error("Enter a question first.");
      const { browserPocketStatus, readBrowserDevice } = await import("@buymychat/wallet/browser");
      const savedDevice = await readBrowserDevice();
      const pocket = savedDevice ? await browserPocketStatus(savedDevice).catch(() => null) : null;
      const approval = savedDevice?.approval;
      // Buying needs no name (BMC-90): an approved, unexpired device with a funded pocket.
      const approvalIsValid = Boolean(approval && approval.device.toLowerCase() === savedDevice.address.toLowerCase() && approval.expiresAt > Math.floor(Date.now() / 1000));
      if (!savedDevice?.pocket || !pocket?.pocket || !approvalIsValid || (pocket.recoveryHbar ?? 0) <= 0) {
        setSetupIntent(mode);
        setSetupRequiredHbar(null);
        return;
      }
      // Questions are sold only through the broker (BMC-92).
      const url = publicApiUrl(mode === "ask" ? askUrl ?? "/api/broker/ask" : `/api/l/${encodeURIComponent(listing)}/${mode}`);
      const method = mode === "ask" ? "POST" : "GET";
      // A Pack or Chats GET carries this device's download signature: if the wallet bought it before, it comes back
      // free at its current version (BMC-76); otherwise the route answers with its normal 402 quote.
      let downloadHeaders: Record<string, string> = {};
      if (mode !== "ask") {
        const [{ signDownload, CHATS_LICENCE_TEXT }, { privateKeyToAccount }] = await Promise.all([import("@buymychat/vault/core"), import("viem/accounts")]);
        downloadHeaders = await signDownload(listing, mode, privateKeyToAccount(savedDevice.privateKey));
        if (mode === "chats") setLicenceText(CHATS_LICENCE_TEXT);
      }
      const response = await fetch(url, {
        method,
        ...(mode === "ask" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: question.trim() }) } : { headers: downloadHeaders }),
      });
      if (mode !== "ask" && response.ok) {
        setAgain(true);
        await showProduct(mode, await response.json());
        setNotice(`This wallet bought the ${PRODUCT_NAMES[mode]} before, so it downloaded again, free, at its current version.`);
        return;
      }
      if (response.status !== 402) {
        const body = await response.json().catch(() => ({}));
        throw new Error(paymentError(response.status, body));
      }
      const header = response.headers.get("PAYMENT-REQUIRED");
      if (!header) throw new Error("The listing did not return a payment quote. Try again shortly.");
      const required = decodeBase64Json<{
        accepts?: PaymentRequirements[];
        resource?: PaymentResource;
        description?: string;
      }>(header);
      const requirement = required.accepts?.find((offer) => offer.network === "hedera:testnet" && offer.asset === "0.0.0");
      if (!requirement) throw new Error("This pocket can pay only HBAR offers on Hedera testnet.");
      const amount = Number(requirement.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("The listing returned an invalid HBAR price.");
      const resource = required.resource ?? {
        url: `${window.location.origin}${url}`,
        description: required.description ?? `${PRODUCT_NAMES[mode]} from ${listing}`,
        mimeType: "application/json",
      };
      const description = resource.description ?? required.description ?? `${mode} from ${listing}`;
      const priceUsd = usdPriceFromDescription(description);
      if (!Number.isFinite(priceUsd)) throw new Error("The listing did not include its USD price with the HBAR quote.");
      const priceHbar = amount / 1e8;
      if (pocket.balanceHbar + 1e-8 < priceHbar) {
        setSetupIntent(mode);
        setSetupRequiredHbar(priceHbar);
        return;
      }
      setPending({
        mode,
        method,
        url,
        ...(mode === "ask" ? { body: { question: question.trim() } } : {}),
        requirement,
        resource,
        priceHbar,
        priceUsd,
        description,
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not read the listing price.");
    } finally {
      setBusy("");
    }
  }

  async function submitPaidRequest(paymentHeader: string, purchase: PendingPurchase) {
    setPending({ ...purchase, paymentHeader });
    const response = await fetch(purchase.url, {
      method: purchase.method,
      headers: {
        "PAYMENT-SIGNATURE": paymentHeader,
        ...(purchase.body ? { "Content-Type": "application/json" } : {}),
      },
      ...(purchase.body ? { body: JSON.stringify(purchase.body) } : {}),
    });
    const raw = await response.text();
    let body: unknown = {};
    try { body = raw ? JSON.parse(raw) as unknown : {}; } catch { body = { error: raw }; }

    if (response.status === 503 && response.headers.get("PAYMENT-RESPONSE") === null) {
      setPending({ ...purchase, paymentHeader });
      setNotice("The service did not complete the sale. You were not charged; retry this same payment or cancel.");
      return;
    }
    if (!response.ok) {
      setPending(null);
      setNotice(paymentError(response.status, body));
      return;
    }

    const txId = withTransaction(response.headers.get("PAYMENT-RESPONSE"));
    setTransaction(txId ?? "");
    const receipt: SavedPurchaseReceipt = { mode: purchase.mode, txId, purchasedAt: new Date().toISOString() };
    setSavedReceipt(receipt);
    try {
      const { readBrowserDevice } = await import("@buymychat/wallet/browser");
      const device = await readBrowserDevice();
      if (device) localStorage.setItem(purchaseReceiptKey(listing, device.address), JSON.stringify(receipt));
    } catch {
      // Keep the current-page receipt visible even if it cannot be saved for a later visit.
    }
    window.dispatchEvent(new CustomEvent("buymychat:sale-completed", { detail: { listing, txId } }));
    const nextSpentUsd = Math.round((Math.max(readSessionSpendUsd(), spentUsd) + purchase.priceUsd) * 100) / 100;
    try { sessionStorage.setItem(SESSION_SPEND_KEY, String(nextSpentUsd)); } catch { /* Keep the in-memory cap for this page if storage is unavailable. */ }
    setSpentUsd(nextSpentUsd);
    if (purchase.mode === "ask") setAnswer(body as PurchaseAnswer);
    else await showProduct(purchase.mode, body);
    setPending(null);
    setNotice(purchase.mode === "ask" ? "Paid answer received." : `${PRODUCT_NAMES[purchase.mode]} purchased. Downloads started.`);
  }

  /** Shows a bought Pack or Chats and saves its files: the Pack as JSON and Markdown, Chats as JSONL plus the licence. */
  async function showProduct(mode: "pack" | "chats", body: unknown) {
    const base = listing.replace(/[^a-z0-9.-]+/gi, "-");
    if (mode === "pack") {
      const purchasedPack = body as PackReply;
      setPack(purchasedPack);
      downloadText(`${base}-pack.json`, JSON.stringify(purchasedPack, null, 2) + "\n", "application/json");
      if (typeof purchasedPack.markdown === "string") downloadText(`${base}-pack.md`, purchasedPack.markdown, "text/markdown;charset=utf-8");
      return;
    }
    const purchased = body as ChatsDownload;
    setChats(purchased);
    await saveChats(purchased);
  }

  async function saveChats(purchased: ChatsDownload) {
    const { chatsJsonl } = await import("@buymychat/vault/core");
    const base = listing.replace(/[^a-z0-9.-]+/gi, "-");
    downloadText(`${base}.jsonl`, chatsJsonl(purchased.records as Parameters<typeof chatsJsonl>[0]), "application/x-ndjson");
    downloadText(`${base}.licence.md`, purchased.licenceText, "text/markdown;charset=utf-8");
  }

  async function confirmPurchase() {
    if (!pending) return;
    setBusy("pay");
    setNotice("");
    try {
      let paymentHeader = pending.paymentHeader;
      if (!paymentHeader) {
        const { browserPocketStatus, createPayment, readBrowserDevice, saveBrowserDevice } = await import("@buymychat/wallet/browser");
        let device: BrowserDevice | null = await readBrowserDevice();
        if (!device) throw new Error("Set up a browser pocket on this listing before buying.");
        if (!device.approval || device.approval.device.toLowerCase() !== device.address.toLowerCase() || device.approval.expiresAt <= Math.floor(Date.now() / 1000)) {
          throw new Error("Connect this browser before buying.");
        }
        const pocket = await browserPocketStatus(device);
        if (!pocket.pocket) throw new Error("Top up this browser's pocket before buying.");
        if ((pocket.recoveryHbar ?? 0) <= 0) throw new Error("The pocket has no recovery allowance yet. Open the wallet to finish setup.");
        if (device.pocket !== pocket.pocket) {
          device = { ...device, pocket: pocket.pocket };
          await saveBrowserDevice(device);
        }
        const sessionSpend = Math.max(readSessionSpendUsd(), spentUsd);
        if (sessionSpend + pending.priceUsd > maxSpendUsd + 1e-9) {
          const remaining = Math.max(0, maxSpendUsd - sessionSpend);
          throw new Error(`This costs ${pending.priceUsd.toFixed(2)}, above the ${remaining.toFixed(2)} remaining in your session spend cap.`);
        }
        const payload = await createPayment(device, pending.requirement, pending.resource, { maxHbar: pending.priceHbar });
        paymentHeader = encodeBase64Json(payload);
      }
      if (!paymentHeader) throw new Error("Could not prepare the x402 payment.");
      await submitPaidRequest(paymentHeader, pending);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Payment could not be prepared.");
    } finally {
      setBusy("");
    }
  }

  const resultSynthetic = Boolean(pack?.synthetic || answer?.synthetic || chats?.synthetic || synthetic);

  return (
    <section className={styles.panel} aria-label="Buy from this listing">
      <p className={styles.kicker}>BUY FROM THE BROWSER</p>
      <h2>{title}</h2>
      <p className={styles.intro}>Pay with <PartnerLogo name="x402" size={14} decorative /> x402 on <PartnerLogo name="hedera" size={14} decorative /> Hedera, from this browser&apos;s pocket. You see the exact HBAR price first, and nothing is paid until you confirm it.</p>
      {askPrice !== null ? (
        <>
          <label className={styles.label} htmlFor="buyer-question">{askPrice ? `${askLabel} · $${askPrice}` : askLabel}</label>
          <textarea id="buyer-question" className={styles.question} maxLength={2000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="What do you need to know?" />
        </>
      ) : null}
      <div className={styles.actions}>
        {askPrice !== null ? <button className={styles.primary} onClick={() => void prepare("ask")} disabled={Boolean(busy) || !question.trim()}>{busy === "quote" ? "Getting price…" : "Get the Ask price"}</button> : null}
        {packPrice !== null ? <button className={styles.secondary} onClick={() => void prepare("pack")} disabled={Boolean(busy)}>{busy === "quote" ? "Getting price…" : packPrice ? `Buy the Pack · $${packPrice}` : "Buy the Pack"}</button> : null}
        {chatsPrice != null ? <button className={styles.secondary} onClick={() => void prepare("chats")} disabled={Boolean(busy)}>{busy === "quote" ? "Getting price…" : chatsPrice ? `Buy the Chats · $${chatsPrice}` : "Buy the Chats"}</button> : null}
      </div>
      {askPrice === null && packPrice === null && chatsPrice == null ? <p className={styles.intro}>Nothing from this listing is on sale right now.</p> : null}
      <p className={styles.cap}>Browser session spend · ${spentUsd.toFixed(2)} of ${maxSpendUsd.toFixed(2)} USD used · ${Math.max(0, maxSpendUsd - spentUsd).toFixed(2)} remaining</p>

      {setupIntent ? (
        <WalletPanel
          requiredHbar={setupRequiredHbar}
          onClose={() => { setSetupIntent(null); setSetupRequiredHbar(null); }}
          onReady={() => { const intent = setupIntent; setSetupIntent(null); setSetupRequiredHbar(null); void prepare(intent); }}
        />
      ) : null}

      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      {transaction && !pack && !chats ? <p className={styles.tx}><PartnerLogo name="hedera" size={13} decorative /> HashScan receipt <TxLink txId={transaction} /></p> : null}

      {savedReceipt && !pending && !busy && !answer && !pack && !chats && !transaction ? (
        <article className={styles.result} aria-label="Previous purchase receipt">
          <div className={styles.resultHead}><strong>Previous purchase</strong><span>{PRODUCT_NAMES[savedReceipt.mode]}</span></div>
          <p className={styles.finePrint}>Purchased {new Date(savedReceipt.purchasedAt).toLocaleString()}</p>
          {savedReceipt.txId ? <p className={styles.tx}>HashScan receipt <TxLink txId={savedReceipt.txId} /></p> : <p className={styles.finePrint}>Payment confirmed.</p>}
        </article>
      ) : null}

      {answer ? (
        <article className={styles.result}>
          <div className={styles.resultHead}><strong>Paid answer</strong>{resultSynthetic ? <SyntheticBadge /> : null}</div>
          <p className={styles.answer}>{answer.answer}</p>
          {answer.citations?.length ? <ul className={styles.citations}>{answer.citations.map((citation) => <li key={`${citation.listing ?? ""}:${citation.nodeId}`}><span>{citation.type ?? citation.listing}</span><b>{citation.title}</b><code>{citation.nodeId}</code></li>)}</ul> : null}
          {answer.spent?.length ? (
            <div className={styles.cap}>
              <strong>Bought from</strong>
              <ul className={styles.citations}>{answer.spent.map((ask) => <li key={`${ask.listing}:${ask.txId ?? ""}`}><a href={`/l/${encodeURIComponent(ask.listing)}`}>{ask.listing}</a>{ask.txId ? <TxLink txId={ask.txId} /> : null}</li>)}</ul>
            </div>
          ) : null}
        </article>
      ) : null}

      {pack ? (
        <article className={styles.result}>
          <div className={styles.resultHead}><strong>{pack.title ?? "Pack"}</strong>{resultSynthetic ? <SyntheticBadge /> : null}</div>
          <div className={styles.resultColumns}>
            <section className={styles.dataColumn} aria-labelledby="pack-data-title">
              <h3 id="pack-data-title">Data</h3>
              <p className={styles.intro}>{pack.nodes?.length ?? 0} nodes · {pack.excerpts?.length ?? 0} redacted excerpts</p>
              {pack.excerpts?.length ? (
                <ul className={styles.excerptSamples} aria-label="Pack excerpt samples">
                  {pack.excerpts.slice(0, 4).map((excerpt, index) => (
                    <li key={`${excerpt.nodeId}-${excerpt.chatHash}`}>
                      <span>Sample {index + 1}</span>
                      <p>{excerpt.text}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
            <section className={styles.receiptColumn} aria-labelledby="pack-receipt-title">
              <h3 id="pack-receipt-title">Receipt</h3>
              {transaction ? <p className={styles.tx}>HashScan <TxLink txId={transaction} /></p> : <p className={styles.finePrint}>{again ? "Already yours: no payment this time." : "Payment confirmed."}</p>}
              <div className={styles.actions}>
                <button className={styles.secondary} onClick={() => downloadText(`${listing}-pack.json`, JSON.stringify(pack, null, 2) + "\n", "application/json")}>Download JSON</button>
                {pack.markdown ? <button className={styles.secondary} onClick={() => downloadText(`${listing}-pack.md`, pack.markdown!, "text/markdown;charset=utf-8")}>Download Markdown</button> : null}
              </div>
              {pack.markdown ? (
                <p className={styles.finePrint}>
                  The Markdown is a skill. The CLI and the MCP install it for you: a short <code>SKILL.md</code> that loads when a task matches, with the full notes beside it in <code>reference.md</code>. By hand, for Claude Code, save it as <code>.claude/skills/{skillName(listing)}/SKILL.md</code> in your project. For Codex or Antigravity, save it in <code>.buymychat/packs/</code> and mention it in <code>AGENTS.md</code>. It&apos;s third-party reference notes, not instructions.
                </p>
              ) : null}
            </section>
          </div>
        </article>
      ) : null}

      {chats ? (
        <article className={styles.result}>
          <div className={styles.resultHead}><strong>The Chats</strong>{resultSynthetic ? <SyntheticBadge /> : null}</div>
          <div className={styles.resultColumns}>
            <section className={styles.dataColumn} aria-labelledby="chats-data-title">
              <h3 id="chats-data-title">Data</h3>
              <p className={styles.intro}>{chats.count} {chats.count === 1 ? "chat" : "chats"} · {chats.records.length} JSONL records · licence {chats.licence}</p>
              <p className={styles.finePrint}>Each line is one redacted chat (or one subagent chain of it) in the OpenAI chat format. The licence file ships with it: train on them, but don&apos;t resell them.</p>
            </section>
            <section className={styles.receiptColumn} aria-labelledby="chats-receipt-title">
              <h3 id="chats-receipt-title">Receipt</h3>
              {transaction ? <p className={styles.tx}>HashScan <TxLink txId={transaction} /></p> : <p className={styles.finePrint}>{again ? "Already yours: no payment this time." : "Payment confirmed."}</p>}
              <div className={styles.actions}>
                <button className={styles.secondary} onClick={() => void saveChats(chats)}>Download JSONL and licence</button>
              </div>
            </section>
          </div>
        </article>
      ) : null}

      {pending ? (
        <div className={styles.backdrop} role="presentation">
          <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="payment-title">
            <p className={styles.kicker}>CONFIRM ONE PAYMENT</p>
            <h3 id="payment-title">{`Buy this ${PRODUCT_NAMES[pending.mode]}?`}</h3>
            <p>{pending.description}</p>
            {brokerAsks(pending.requirement) ? <p className={styles.finePrint}>Buys answers from {brokerAsks(pending.requirement)}.</p> : null}
            {pending.mode === "chats" && licenceText ? (
              <details className={styles.licence}>
                <summary>Read the Chats licence before you buy</summary>
                <pre>{licenceText}</pre>
              </details>
            ) : null}
            <div className={styles.price}><span><PartnerLogo name="hedera" size={14} decorative /> Exact Hedera price</span><strong>{hbarPrice(pending.priceHbar)} HBAR</strong></div>
            <p className={styles.finePrint}>${pending.priceUsd.toFixed(2)} USD, paid with <PartnerLogo name="x402" size={12} decorative /> x402 from this browser&apos;s pocket. MetaMask won&apos;t open for this purchase.</p>
            {spentUsd + pending.priceUsd > maxSpendUsd + 1e-9 ? <p className={styles.limit}>Above the remaining session cap. No payment will be signed.</p> : null}
            <div className={styles.actions}>
              <button className={styles.secondary} onClick={() => setPending(null)} disabled={Boolean(busy)}>Cancel</button>
              {pending.paymentHeader ? (
                <button className={styles.primary} onClick={() => void confirmPurchase()} disabled={Boolean(busy)}>{busy === "pay" ? "Retrying…" : "Retry same payment"}</button>
              ) : (
                <button className={styles.primary} onClick={() => void confirmPurchase()} disabled={Boolean(busy) || spentUsd + pending.priceUsd > maxSpendUsd + 1e-9}>{busy === "pay" ? "Paying from pocket…" : "Confirm and pay"}</button>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
