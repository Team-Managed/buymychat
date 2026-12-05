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

/** The note on the spend that books a refund (Agent context 7.5). The P&L spots refunds by it. */
export const REFUND_NOTE = "refund: no listing could sell an answer";

/** Tinybars as an exact HBAR decimal string, negative for a loss. */
export function hbar(tinybars: bigint | string): string {
  const t = BigInt(tinybars);
  const abs = t < 0n ? -t : t;
  return `${t < 0n ? "-" : ""}${abs / 100_000_000n}.${(abs % 100_000_000n).toString().padStart(8, "0")}`;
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
 * shortcut: only the next paid call retries a failed submit; add a flush (script or cron) if an entry is ever left behind.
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

/** Hedera testnet's mirror node, as in the wallet's MIRROR_URL; written out here so free routes never load the Hedera SDK. */
const MIRROR = "https://testnet.mirrornode.hedera.com";

/** A ledger entry as it stands on the HCS topic: its sequence number and consensus time. */
export type TopicEntry = LedgerEntry & { seq: number; consensusAt: string };

/**
 * The HCS ledger topic's entries, oldest first, from the mirror node (BMC-20). The P&L script and the market's ledger
 * panel (BMC-22) both read it through here. Only the broker's key can submit, but anything that isn't a 7.7 entry is
 * skipped anyway. An entry sent twice (its sequence number was lost before Neon stored it) counts once.
 */
export async function readLedgerTopic(topicId: string, fetchFn: typeof fetch = fetch): Promise<TopicEntry[]> {
  const entries = new Map<string, TopicEntry>();
  let next: string | null | undefined = `/api/v1/topics/${encodeURIComponent(topicId)}/messages?order=asc&limit=100`;
  while (next) {
    const response = await fetchFn(`${MIRROR}${next}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`The mirror node returned HTTP ${response.status} for topic ${topicId}`);
    const page = (await response.json()) as { messages: Array<{ sequence_number: number; consensus_timestamp: string; message: string }>; links?: { next?: string | null } };
    for (const m of page.messages) {
      const text = Buffer.from(m.message, "base64").toString("utf8");
      let entry: LedgerEntry | undefined;
      try {
        entry = JSON.parse(text) as LedgerEntry;
      } catch {
        continue;
      }
      const valid = entry?.v === 1 && ["earn", "spend", "offchain_cost"].includes(entry.kind) && /^\d+(\.\d{1,8})?$/.test(String(entry.amount));
      if (valid && !entries.has(text)) entries.set(text, { ...entry, seq: m.sequence_number, consensusAt: m.consensus_timestamp });
    }
    next = page.links?.next;
  }
  return [...entries.values()];
}

/**
 * The books' totals in tinybars (the P&L script; BMC-22's panel can share it). Outside revenue leaves out what
 * TEAM_ACCOUNT_IDS paid (Agent context §5), and takes off a refund to an outside buyer, whose payment was never revenue.
 */
export function ledgerTotals(entries: LedgerEntry[], team: ReadonlySet<string>) {
  const totals = { earn: 0n, outside: 0n, spend: 0n, offchain_cost: 0n, net: 0n };
  for (const e of entries) {
    // Amounts have at most 8 decimals, so this is exact in tinybars.
    const tinybars = BigInt(Math.round(Number(e.amount) * 1e8));
    totals[e.kind] += tinybars;
    totals.net += e.kind === "earn" ? tinybars : -tinybars;
    if (team.has(e.counterparty)) continue;
    if (e.kind === "earn") totals.outside += tinybars;
    if (e.kind === "spend" && e.note === REFUND_NOTE) totals.outside -= tinybars;
  }
  return totals;
}
