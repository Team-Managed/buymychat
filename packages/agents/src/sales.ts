import "server-only";
import type { Sql } from "./db.ts";

// Settled sales (BMC-61, Agent context 7.4): an index of payments already public on Hedera, so every client reads
// the same history from one free route. Only sell() in ./paid.ts records a sale, once its payment has settled.

export type SaleKind = "ask" | "pack" | "dataset" | "broker";

export type NewSale = {
  listing: string;
  kind: SaleKind;
  /** Tinybars actually settled. */
  amount: string;
  asset: string;
  payerAccount: string | null;
  payTo: string;
  txId: string;
};

/** `team` marks a payer in TEAM_ACCOUNT_IDS: our own test buys, never outside revenue (Agent context 4.7). */
export type Sale = NewSale & { id: string; createdAt: string; hashscan: string; team: boolean };

export const SALES_PAGE = 50;

// shortcut: testnet links only, like the pockets; switch with the network once BMC-33 decides mainnet.
const HASHSCAN_URL = "https://hashscan.io/testnet";

/** One row per Hedera transaction: a repeated settle result for the same payment is ignored. */
export async function recordSale(sql: Sql, sale: NewSale): Promise<void> {
  await sql.query(
    `INSERT INTO sales (listing, kind, amount, asset, payer_account, pay_to, tx_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (tx_id) DO NOTHING`,
    [sale.listing, sale.kind, sale.amount, sale.asset, sale.payerAccount, sale.payTo, sale.txId],
  );
}

/**
 * Newest first, one page at a time: pass the previous page's `next` as `before`. `owner` matches every listing and
 * dataset that creator published. The team is read at query time, so changing TEAM_ACCOUNT_IDS relabels old rows too.
 */
export async function listSales(
  sql: Sql,
  filters: { listing?: string; owner?: string; payer?: string; before?: string } = {},
  teamAccounts: string[] = [],
): Promise<{ sales: Sale[]; next: string | null }> {
  const rows = await sql.query(
    `SELECT id::text AS id, listing, kind, amount::text AS amount, asset, payer_account, pay_to, tx_id, created_at,
            COALESCE(payer_account = ANY($5::text[]), false) AS team
     FROM sales
     WHERE ($1::text IS NULL OR listing = $1)
       AND ($2::text IS NULL OR listing IN (SELECT listing FROM features WHERE owner = $2 UNION SELECT listing FROM transcripts WHERE owner = $2))
       AND ($3::text IS NULL OR payer_account = $3)
       AND ($4::bigint IS NULL OR id < $4::bigint)
     ORDER BY sales.id DESC
     LIMIT ${SALES_PAGE + 1}`,
    [filters.listing ?? null, filters.owner ?? null, filters.payer ?? null, filters.before ?? null, teamAccounts],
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
    team: Boolean(r.team),
  }));
  return { sales, next: rows.length > SALES_PAGE ? sales.at(-1)!.id : null };
}
