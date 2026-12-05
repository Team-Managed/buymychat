import test from "node:test";
import assert from "node:assert/strict";
import { ledgerTotals, readLedgerTopic, recordEntries, REFUND_NOTE, submitPending, type LedgerEntry } from "../src/ledger.ts";
import { testSql } from "./helpers.ts";

const at = "2026-12-05T10:00:00.000Z";
const entry = { v: 1, token: "HBAR", counterparty: "0.0.1", txId: "0.0.1@1796457000.1", listing: "broker.buymychat.eth", note: "", ts: at } as const;

test("each booked entry goes to HCS once, in 7.7's format, and a failed submit is retried later", async (t) => {
  const sql = await testSql();
  t.after(() => sql.close());
  await recordEntries(sql, [
    { ...entry, kind: "earn", amount: "0.5" },
    { ...entry, kind: "spend", amount: "0.2" },
  ]);
  const sent: string[] = [];
  let busy = true;
  const submit = async (message: string) => {
    if (busy && message.includes('"spend"')) throw new Error("BUSY");
    sent.push(message);
    return String(sent.length);
  };

  // Two calls at once: each entry is claimed by one of them, and only the earn gets through.
  const counts = await Promise.all([submitPending(sql, submit), submitPending(sql, submit)]);
  assert.equal(counts[0] + counts[1], 1);
  const earn: LedgerEntry = { v: 1, kind: "earn", amount: "0.50000000", token: "HBAR", counterparty: "0.0.1", txId: entry.txId, listing: entry.listing, note: "", ts: at };
  assert.deepEqual(sent, [JSON.stringify(earn)]);

  // The failed spend stays claimed, so a call right after doesn't resend it, until the claim is 5 minutes old.
  busy = false;
  assert.equal(await submitPending(sql, submit), 0);
  await sql.query("UPDATE broker_ledger SET hcs_claimed_at = now() - interval '6 minutes' WHERE hcs_seq IS NULL");
  assert.equal(await submitPending(sql, submit), 1);
  assert.deepEqual(await sql.query("SELECT kind, hcs_seq::text AS seq FROM broker_ledger ORDER BY id"), [
    { kind: "earn", seq: "1" },
    { kind: "spend", seq: "2" },
  ]);
  assert.equal(await submitPending(sql, submit), 0);
});

test("the topic is read from the mirror node page by page; strays are skipped and a resent entry counts once", async () => {
  const earn = JSON.stringify({ ...entry, kind: "earn", amount: "0.50000000" });
  const spend = JSON.stringify({ ...entry, kind: "spend", amount: "0.20000000" });
  const message = (seq: number, text: string) => ({ sequence_number: seq, consensus_timestamp: `1796457000.00000000${seq}`, message: Buffer.from(text).toString("base64") });
  const pages: Record<string, unknown> = {
    "/api/v1/topics/0.0.77/messages?order=asc&limit=100": { messages: [message(1, earn), message(2, "hello"), message(3, earn)], links: { next: "/api/v1/topics/0.0.77/messages?order=asc&limit=100&sequencenumber=gt:3" } },
    "/api/v1/topics/0.0.77/messages?order=asc&limit=100&sequencenumber=gt:3": { messages: [message(4, JSON.stringify({ ...entry, kind: "spend", amount: "lots" })), message(5, spend)], links: { next: null } },
  };
  const fetchFn = (async (url: string) => Response.json(pages[url.replace("https://testnet.mirrornode.hedera.com", "")])) as typeof fetch;
  const read = await readLedgerTopic("0.0.77", fetchFn);
  assert.deepEqual(read.map((e) => [e.seq, e.kind, e.amount]), [
    [1, "earn", "0.50000000"],
    [5, "spend", "0.20000000"],
  ]);
  assert.equal(read[0]!.consensusAt, "1796457000.000000001");
});

test("totals: outside revenue leaves out the team's payments and anything refunded to an outside buyer", () => {
  const e = (kind: LedgerEntry["kind"], amount: string, counterparty: string, note = ""): LedgerEntry => ({ ...entry, kind, amount, counterparty, note });
  const totals = ledgerTotals(
    [
      e("earn", "1.10000000", "0.0.500"), // an outside buyer...
      e("spend", "1.10000000", "0.0.500", REFUND_NOTE), // ...paid back in full
      e("earn", "1.10000000", "0.0.600"), // an outside buyer who got an answer
      e("earn", "1.10000000", "0.0.900"), // the team testing
      e("spend", "0.22000000", "0.0.101"), // a slice from a seller
      e("offchain_cost", "0.00100000", "openai"),
    ],
    new Set(["0.0.900"]),
  );
  assert.deepEqual(totals, { earn: 330_000_000n, outside: 110_000_000n, spend: 132_000_000n, offchain_cost: 100_000n, net: 197_900_000n });
});
