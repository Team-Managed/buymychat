import "server-only";
import type { Sql } from "./db.ts";

// Settled sales (BMC-61, Agent context 7.4): an index of payments already public on Hedera, so every client reads
// the same history from one free route. Only sell() in ./paid.ts records a sale, once its payment has settled.

export type SaleKind = "ask" | "pack" | "chats" | "broker";

export type NewSale = {
  listing: string;
  kind: SaleKind;
  /** Tinybars actually settled. */
  amount: string;
  asset: string;
  payerAccount: string | null;
  payTo: string;
  txId: string;
  /** The wallet that approved the paying device (BMC-76), lowercase. Null for a buyer with no device. */
  buyerWallet?: string | null;
};

export type Sale = Omit<NewSale, "buyerWallet"> & { id: string; createdAt: string; hashscan: string };

export const SALES_PAGE = 50;

// shortcut: testnet links only, like the pockets; switch with the network once BMC-33 decides mainnet.
const HASHSCAN_URL = "https://hashscan.io/testnet";

/** One row per Hedera transaction: a repeated settle result for the same payment is ignored. */
export async function recordSale(sql: Sql, sale: NewSale): Promise<void> {
  await sql.query(
    `INSERT INTO sales (listing, kind, amount, asset, payer_account, pay_to, tx_id, buyer_wallet) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (tx_id) DO NOTHING`,
    [sale.listing, sale.kind, sale.amount, sale.asset, sale.payerAccount, sale.payTo, sale.txId, sale.buyerWallet ?? null],
  );
}

/** Whether this wallet already bought this product of this listing, from any of its devices (BMC-76). */
export async function hasBought(sql: Sql, wallet: string, listing: string, kind: SaleKind): Promise<boolean> {
  const rows = await sql.query("SELECT 1 FROM sales WHERE buyer_wallet = $1 AND listing = $2 AND kind = $3 LIMIT 1", [wallet.toLowerCase(), listing, kind]);
  return rows.length > 0;
}

/** How many sales have settled, for the landing page's live count (BMC-68). */
export async function countSales(sql: Sql): Promise<number> {
  const [row] = await sql.query("SELECT count(*)::int AS n FROM sales");
  return Number(row?.n ?? 0);
}

/**
 * Newest first, one page at a time: pass the previous page's `next` as `before`. `seller` matches every listing that
 * seller published, and `buyer` everything a wallet bought from any of its devices.
 */
export async function listSales(
  sql: Sql,
  filters: { listing?: string; seller?: string; payer?: string; buyer?: string; before?: string } = {},
): Promise<{ sales: Sale[]; next: string | null }> {
  const rows = await sql.query(
    `SELECT id::text AS id, listing, kind, amount::text AS amount, asset, payer_account, pay_to, tx_id, created_at
     FROM sales
     WHERE ($1::text IS NULL OR listing = $1)
       AND ($2::text IS NULL OR listing IN (SELECT listing FROM listings WHERE seller = $2))
       AND ($3::text IS NULL OR payer_account = $3)
       AND ($4::bigint IS NULL OR id < $4::bigint)
       AND ($5::text IS NULL OR buyer_wallet = $5)
     ORDER BY sales.id DESC
     LIMIT ${SALES_PAGE + 1}`,
    [filters.listing ?? null, filters.seller ?? null, filters.payer ?? null, filters.before ?? null, filters.buyer ?? null],
  );
  const sales = rows.slice(0, SALES_PAGE).map((r) => ({
    id: String(r.id),
    listing: String(r.listing),
    kind: r.kind as SaleKind,
    amount: String(r.amount),
    asset: String(r.asset),
    payerAccount: r.payer_account == null ? null : String(r.payer_account),
    payTo: String(r.pay_to),
    txId: String(r.tx_id),
    createdAt: new Date(r.created_at as string).toISOString(),
    hashscan: `${HASHSCAN_URL}/transaction/${r.tx_id}`,
  }));
  return { sales, next: rows.length > SALES_PAGE ? sales.at(-1)!.id : null };
}
