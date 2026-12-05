"use client";

import { useEffect, useState } from "react";
import { TxLink } from "@/components/ui/domain";
import { PartnerLogo } from "@/components/PartnerLogo";
import { publicApiUrl } from "@/lib/public-api";
import styles from "./listing-purchase.module.css";

type Sale = {
  id: string;
  kind: string;
  createdAt: string;
  txId: string | null;
  hashscan: string;
};

export default function RecentListingSales({ listing }: { listing: string }) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshMessage, setRefreshMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let currentSales: Sale[] = [];
    const timers = new Set<number>();

    async function loadSales(silent = false): Promise<Sale[] | null> {
      try {
        const response = await fetch(publicApiUrl(`/api/sales?listing=${encodeURIComponent(listing)}`), { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(`Sales are unavailable (HTTP ${response.status}).`);
        const body = await response.json() as { sales?: Sale[] };
        currentSales = Array.isArray(body.sales) ? body.sales : [];
        if (active) {
          setSales(currentSales.slice(0, 5));
          setError("");
        }
        return currentSales;
      } catch (reason) {
        if (active && !controller.signal.aborted && !silent) {
          setError(reason instanceof Error ? reason.message : "Sales are unavailable.");
        }
        return null;
      } finally {
        if (active && !silent) setLoading(false);
      }
    }

    function wait(ms: number) {
      return new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => { timers.delete(timer); resolve(); }, ms);
        timers.add(timer);
      });
    }

    async function refreshAfterSale(event: Event) {
      const detail = (event as CustomEvent<{ listing?: string; txId?: string | null }>).detail;
      if (!detail || detail.listing?.toLowerCase() !== listing.toLowerCase()) return;
      const initialCount = currentSales.length;
      setRefreshMessage("Updating recent sales…");

      for (const delay of [0, 1500, 3000, 6000]) {
        if (delay) await wait(delay);
        if (!active) return;
        const rows = await loadSales(true);
        const transactionFound = detail.txId && rows?.some((sale) => sale.txId?.toLowerCase() === detail.txId?.toLowerCase());
        if (transactionFound || (!detail.txId && rows && rows.length > initialCount)) {
          if (active) setRefreshMessage("");
          return;
        }
      }

      if (active) setRefreshMessage("Payment confirmed; the sale is still being indexed.");
    }

    void loadSales();
    window.addEventListener("buymychat:sale-completed", refreshAfterSale);
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener("buymychat:sale-completed", refreshAfterSale);
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [listing]);

  return (
    <section className={styles.sales} aria-labelledby="recent-sales-title">
      <h2 id="recent-sales-title">Recent sales</h2>
      <p className={styles.previewNote}>Each sale links to its payment on HashScan.</p>
      {refreshMessage ? <p className={styles.salesStatus} role="status">{refreshMessage}</p> : null}
      {error ? <p className={styles.empty}>{error}</p> : loading ? <p className={styles.empty}>Loading sales…</p> : sales.length ? (
        <ul>{sales.map((sale) => <li key={sale.id}>
          <div><strong>{sale.kind}</strong><time dateTime={sale.createdAt}>{new Date(sale.createdAt).toLocaleDateString()}</time></div>
          {sale.txId ? <span className={styles.withLogo}><PartnerLogo name="hedera" decorative /><TxLink txId={sale.txId} /></span> : <small>Transaction pending</small>}
        </li>)}</ul>
      ) : <p className={styles.empty}>No sales recorded for this listing yet.</p>}
    </section>
  );
}
