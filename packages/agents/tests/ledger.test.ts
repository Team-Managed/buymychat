import test from "node:test";
import assert from "node:assert/strict";
import { recordEntries, submitPending, type LedgerEntry } from "../src/ledger.ts";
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
