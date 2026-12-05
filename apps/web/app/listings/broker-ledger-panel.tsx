"use client";

import { useEffect, useState } from "react";
import { TxLink } from "@/components/ui/domain";
import { publicApiUrl } from "@/lib/public-api";
import styles from "./listing.module.css";

type LedgerEntry = { txId: string; kind: string; amount: string; listing: string };
type LedgerResponse = {
  entries?: LedgerEntry[];
  totals?: { token?: string; earn?: string | number; spend?: string | number; offchain_cost?: string | number; net?: string | number };
};

function formatHbar(value: string | number | undefined) {
  if (value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(Number(value))} HBAR`;
}

export default function BrokerLedgerPanel() {
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(publicApiUrl("/api/broker/ledger"), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Ledger unavailable (HTTP ${response.status}).`);
        return await response.json() as LedgerResponse;
      })
      .then(setLedger)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "The broker ledger is unavailable.");
      });
    return () => controller.abort();
  }, []);

  const totals = ledger?.totals;
  return (
    <aside className={styles.ledger} aria-labelledby="broker-ledger-title">
      <div className={styles.ledgerHeading}>
        <div><p className={styles.kicker}>HEDERA TESTNET</p><h2 id="broker-ledger-title">Broker ledger</h2></div>
        <a href="https://hashscan.io/testnet/topic/0.0.11744516" target="_blank" rel="noreferrer">HCS ↗</a>
      </div>
      {error ? <p className={styles.ledgerError} role="status">{error}</p> : totals ? (
        <>
          <div className={styles.ledgerTotals}>
            <div><span>Earned</span><b>{formatHbar(totals.earn)}</b></div>
            <div><span>Spent</span><b>{formatHbar(totals.spend)}</b></div>
            <div><span>Off-chain cost</span><b>{formatHbar(totals.offchain_cost)}</b></div>
            <div><span>Net</span><b>{formatHbar(totals.net)}</b></div>
          </div>
          {ledger.entries?.length ? <ul className={styles.ledgerEntries}>{ledger.entries.slice(0, 4).map((entry, index) => (
            <li key={`${entry.txId}-${index}`}><span>{entry.kind} · {formatHbar(entry.amount)}</span>{entry.txId ? <TxLink txId={entry.txId} /> : <small>Off-chain</small>}</li>
          ))}</ul> : <p className={styles.ledgerNote}>Totals are read from the broker ledger.</p>}
        </>
      ) : <p className={styles.ledgerNote}>Loading public earnings and spending…</p>}
    </aside>
  );
}
