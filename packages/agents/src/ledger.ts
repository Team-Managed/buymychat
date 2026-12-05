import "server-only";
import type { Row, Sql } from "./db.ts";

// The broker's books (BMC-15), one entry per earn, spend and off-chain cost, in Agent context 7.7's message format.
// Kept in Neon, not in memory, because serverless instances share nothing. BMC-20 submits the same entries to HCS.
// Amounts are HBAR, so the totals add up; an off-chain cost is converted at Hedera's rate, with the USD in its note.

export type LedgerEntry = {
  v: 1;
  kind: "earn" | "spend" | "offchain_cost";
  amount: string;
  token: "HBAR";
  /** The other side: the buyer's account, the seller's payTo, or the model provider. */
  counterparty: string;
  /** The Hedera transaction; empty for an off-chain cost. */
  txId: string;
  listing: string;
  note: string;
  ts: string;
};

/** Tinybars as an exact HBAR decimal string. */
export function hbar(tinybars: bigint | string): string {
  const t = BigInt(tinybars);
  return `${t / 100_000_000n}.${(t % 100_000_000n).toString().padStart(8, "0")}`;
}

export async function recordEntries(sql: Sql, entries: LedgerEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await sql.query(
    `INSERT INTO broker_ledger (kind, amount, token, counterparty, tx_id, listing, note, ts)
     SELECT x.kind, x.amount::numeric, x.token, x.counterparty, x."txId", x.listing, x.note, x.ts
     FROM jsonb_to_recordset($1::jsonb) AS x(kind text, amount text, token text, counterparty text, "txId" text, listing text, note text, ts timestamptz)`,
    [JSON.stringify(entries)],
  );
}

const COLUMNS = "kind, amount::text AS amount, token, counterparty, tx_id, listing, note, ts";

/** A broker_ledger row as the entry that was booked, keys in 7.7's order. */
const toEntry = (r: Row): LedgerEntry => ({
  v: 1,
  kind: r.kind as LedgerEntry["kind"],
  amount: String(r.amount),
  token: "HBAR",
  counterparty: String(r.counterparty),
  txId: String(r.tx_id),
  listing: String(r.listing),
  note: String(r.note),
  ts: new Date(r.ts as string).toISOString(),
});

/**
 * Submits the booked entries that aren't on the HCS ledger topic yet, one message each, and stores each one's
 * sequence number (BMC-20). One statement claims the rows, so two calls never send the same entry. A claim that
 * failed is retried by a later call after 5 minutes, well past a broker call's 120 s. At most 10 go per call, so a
 * backlog can't outlast the function; the rest go with later calls. Returns how many were submitted.
 */
export async function submitPending(sql: Sql, submit: (message: string) => Promise<string>): Promise<number> {
  const rows = await sql.query(
    `UPDATE broker_ledger SET hcs_claimed_at = now()
     WHERE id IN (SELECT id FROM broker_ledger
                  WHERE hcs_seq IS NULL AND (hcs_claimed_at IS NULL OR hcs_claimed_at < now() - interval '5 minutes')
                  ORDER BY id LIMIT 10 FOR UPDATE SKIP LOCKED)
     RETURNING id, ${COLUMNS}`,
  );
  const sent = await Promise.allSettled(
    rows.map(async (r) => {
      const seq = await submit(JSON.stringify(toEntry(r)));
      await sql.query("UPDATE broker_ledger SET hcs_seq = $2 WHERE id = $1", [r.id, seq]);
    }),
  );
  for (const s of sent) if (s.status === "rejected") console.error("broker HCS submit failed:", s.reason instanceof Error ? s.reason.message : "unknown error");
  return sent.filter((s) => s.status === "fulfilled").length;
}

/** GET /api/broker/ledger (7.5): the latest entries, and totals over the whole ledger. */
export async function readLedger(sql: Sql, limit = 200): Promise<{ entries: LedgerEntry[]; totals: Record<string, string> }> {
  const [rows, [totals]] = await Promise.all([
    sql.query(`SELECT ${COLUMNS} FROM broker_ledger ORDER BY id DESC LIMIT $1`, [limit]),
    sql.query(
      `SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'earn'), 0)::numeric(20, 8)::text AS earn,
              COALESCE(sum(amount) FILTER (WHERE kind = 'spend'), 0)::numeric(20, 8)::text AS spend,
              COALESCE(sum(amount) FILTER (WHERE kind = 'offchain_cost'), 0)::numeric(20, 8)::text AS offchain_cost,
              COALESCE(sum(CASE WHEN kind = 'earn' THEN amount ELSE -amount END), 0)::numeric(20, 8)::text AS net
       FROM broker_ledger`,
    ),
  ]);
  return {
    entries: rows.map(toEntry),
    totals: { token: "HBAR", ...(totals as Record<string, string>) },
  };
}
