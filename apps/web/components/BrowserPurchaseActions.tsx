"use client";

import { useEffect, useState } from "react";
import { SyntheticBadge, TxLink } from "@/components/ui/domain";
import styles from "./browser-purchase.module.css";

type CreatePayment = typeof import("@buymychat/wallet/browser").createPayment;
type PaymentPayload = Awaited<ReturnType<CreatePayment>>;
type PaymentRequirements = Parameters<CreatePayment>[1];
type PaymentResource = NonNullable<PaymentPayload["resource"]>;
type BrowserDevice = import("@buymychat/wallet/browser").BrowserDevice;
type PendingPurchase = {
  mode: "ask" | "pack";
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
  citations?: Array<{ nodeId: string; type: string; title: string }>;
  synthetic?: boolean;
};

type FeaturePack = {
  listing: string;
  feature?: { title?: string; synthetic?: boolean };
  nodes?: Array<{ id: string; title: string; type: string }>;
  excerpts?: Array<{ nodeId: string; sessionHash: string; text: string }>;
  markdown?: string;
  synthetic?: boolean;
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
  if (status === 404) return "This listing is not published yet.";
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

export default function BrowserPurchaseActions({
  listing,
  synthetic = false,
  maxSpendUsd = 0.5,
}: {
  listing: string;
  synthetic?: boolean;
  maxSpendUsd?: number;
}) {
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState<PendingPurchase | null>(null);
  const [answer, setAnswer] = useState<PurchaseAnswer | null>(null);
  const [pack, setPack] = useState<FeaturePack | null>(null);
  const [transaction, setTransaction] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [spentUsd, setSpentUsd] = useState(0);

  useEffect(() => {
    setSpentUsd(readSessionSpendUsd());
  }, []);

  async function prepare(mode: PendingPurchase["mode"]) {
    setBusy("quote");
    setNotice("");
    setAnswer(null);
    setPack(null);
    setTransaction("");
    try {
      if (mode === "ask" && !question.trim()) throw new Error("Enter a question first.");
      const url = `/api/l/${encodeURIComponent(listing)}/${mode === "ask" ? "ask" : "pack"}`;
      const method = mode === "ask" ? "POST" : "GET";
      const response = await fetch(url, {
        method,
        ...(mode === "ask" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: question.trim() }) } : {}),
      });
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
        description: required.description ?? `${mode === "ask" ? "Answer" : "Feature pack"} from ${listing}`,
        mimeType: "application/json",
      };
      const description = resource.description ?? required.description ?? `${mode} from ${listing}`;
      const priceUsd = usdPriceFromDescription(description);
      if (!Number.isFinite(priceUsd)) throw new Error("The listing did not include its USD price with the HBAR quote.");
      setPending({
        mode,
        method,
        url,
        ...(mode === "ask" ? { body: { question: question.trim() } } : {}),
        requirement,
        resource,
        priceHbar: amount / 1e8,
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
    const nextSpentUsd = Math.round((Math.max(readSessionSpendUsd(), spentUsd) + purchase.priceUsd) * 100) / 100;
    try { sessionStorage.setItem(SESSION_SPEND_KEY, String(nextSpentUsd)); } catch { /* Keep the in-memory cap for this page if storage is unavailable. */ }
    setSpentUsd(nextSpentUsd);
    if (purchase.mode === "ask") {
      setAnswer(body as PurchaseAnswer);
    } else {
      const purchasedPack = body as FeaturePack;
      setPack(purchasedPack);
      const base = listing.replace(/[^a-z0-9.-]+/gi, "-");
      downloadText(`${base}-pack.json`, JSON.stringify(purchasedPack, null, 2) + "\n", "application/json");
      if (typeof purchasedPack.markdown === "string") {
        downloadText(`${base}-pack.md`, purchasedPack.markdown, "text/markdown;charset=utf-8");
      }
    }
    setPending(null);
    setNotice(purchase.mode === "ask" ? "Paid answer received." : "Pack purchased. JSON and Markdown downloads have started.");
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
        if (!device?.approval || !device.name) throw new Error("Approve this browser device in the wallet before buying.");
        if (device.approval.expiresAt <= Math.floor(Date.now() / 1000)) throw new Error("This browser approval expired. Approve it again in the wallet.");
        const pocket = await browserPocketStatus(device);
        if (!pocket.pocket) throw new Error("Fund this browser's pocket in the wallet before buying.");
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

  const resultSynthetic = Boolean(pack?.synthetic || pack?.feature?.synthetic || answer?.synthetic || synthetic);

  return (
    <section className={styles.panel} aria-label="Buy from this listing">
      <p className={styles.kicker}>BUY FROM THE BROWSER</p>
      <h2>Ask or get the pack</h2>
      <p className={styles.intro}>The exact HBAR price comes from the paid route. Nothing is signed or paid until you confirm the quoted price. <a href="/buy">Set up buying ↗</a></p>
      <label className={styles.label} htmlFor="buyer-question">Ask this listing</label>
      <textarea id="buyer-question" className={styles.question} maxLength={2000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="What do you need to know?" />
      <div className={styles.actions}>
        <button className={styles.primary} onClick={() => void prepare("ask")} disabled={Boolean(busy) || !question.trim()}>{busy === "quote" ? "Getting price…" : "Get answer price"}</button>
        <button className={styles.secondary} onClick={() => void prepare("pack")} disabled={Boolean(busy)}>{busy === "quote" ? "Getting price…" : "Get pack price"}</button>
      </div>
      <p className={styles.cap}>Browser session spend · ${spentUsd.toFixed(2)} of ${maxSpendUsd.toFixed(2)} USD used · ${Math.max(0, maxSpendUsd - spentUsd).toFixed(2)} remaining</p>

      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      {transaction ? <p className={styles.tx}>HashScan receipt <TxLink txId={transaction} /></p> : null}

      {answer ? (
        <article className={styles.result}>
          <div className={styles.resultHead}><strong>Paid answer</strong>{resultSynthetic ? <SyntheticBadge /> : null}</div>
          <p className={styles.answer}>{answer.answer}</p>
          {answer.citations?.length ? <ul className={styles.citations}>{answer.citations.map((citation) => <li key={citation.nodeId}><span>{citation.type}</span><b>{citation.title}</b><code>{citation.nodeId}</code></li>)}</ul> : null}
        </article>
      ) : null}

      {pack ? (
        <article className={styles.result}>
          <div className={styles.resultHead}><strong>{pack.feature?.title ?? "Feature pack"}</strong>{resultSynthetic ? <SyntheticBadge /> : null}</div>
          <p className={styles.intro}>{pack.nodes?.length ?? 0} nodes · {pack.excerpts?.length ?? 0} redacted excerpts</p>
          {pack.excerpts?.length ? <ul className={styles.excerpts}>{pack.excerpts.slice(0, 5).map((excerpt) => <li key={`${excerpt.nodeId}-${excerpt.sessionHash}`}><span>Session {excerpt.sessionHash}</span><p>{excerpt.text}</p></li>)}</ul> : null}
          <div className={styles.actions}>
            <button className={styles.secondary} onClick={() => downloadText(`${listing}-pack.json`, JSON.stringify(pack, null, 2) + "\n", "application/json")}>Download JSON</button>
            {pack.markdown ? <button className={styles.secondary} onClick={() => downloadText(`${listing}-pack.md`, pack.markdown!, "text/markdown;charset=utf-8")}>Download Markdown</button> : null}
          </div>
        </article>
      ) : null}

      {pending ? (
        <div className={styles.backdrop} role="presentation">
          <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="payment-title">
            <p className={styles.kicker}>CONFIRM ONE PAYMENT</p>
            <h3 id="payment-title">{pending.mode === "ask" ? "Buy this answer?" : "Buy this pack?"}</h3>
            <p>{pending.description}</p>
            <div className={styles.price}><span>Exact Hedera price</span><strong>{hbarPrice(pending.priceHbar)} HBAR</strong></div>
            <p className={styles.finePrint}>${pending.priceUsd.toFixed(2)} USD · this uses the browser's pocket. MetaMask will not open for this purchase.</p>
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
