import { hbar, readLedgerTopic, REFUND_NOTE } from "./ledger.ts";

// The broker's profit and loss, read back from its HCS ledger topic (BMC-20), with a HashScan link for every entry.
// pnpm --filter @buymychat/agents ledger, with HCS_LEDGER_TOPIC_ID and TEAM_ACCOUNT_IDS in the repo's .env.
// What the team's own accounts pay the broker is testing, not outside revenue (Agent context §5).
const HASHSCAN = "https://hashscan.io/testnet";
const topic = process.env.HCS_LEDGER_TOPIC_ID?.trim();
if (!topic) throw new Error("Set HCS_LEDGER_TOPIC_ID in .env first.");
const team = new Set((process.env.TEAM_ACCOUNT_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean));

const entries = await readLedgerTopic(topic);
const totals = { earn: 0n, outside: 0n, spend: 0n, offchain_cost: 0n };
console.log(`Broker ledger: ${HASHSCAN}/topic/${topic} (${entries.length} entries)\n`);
for (const e of entries) {
  // Amounts have at most 8 decimals, so this is exact in tinybars.
  const tinybars = BigInt(Math.round(Number(e.amount) * 1e8));
  totals[e.kind] += tinybars;
  if (e.kind === "earn" && !team.has(e.counterparty)) totals.outside += tinybars;
  // A refund pays an outside buyer back (Agent context §7.5), so that payment was never revenue.
  if (e.kind === "spend" && e.note === REFUND_NOTE && !team.has(e.counterparty)) totals.outside -= tinybars;
  const who = team.has(e.counterparty) ? `${e.counterparty} (team)` : e.counterparty;
  const link = e.txId ? `${HASHSCAN}/transaction/${e.txId}` : "off-chain";
  console.log(`#${e.seq}  ${e.ts}  ${e.kind.padEnd(13)} ${hbar(tinybars).padStart(14)} HBAR  ${who}  ${e.listing}  ${link}${e.note ? `  (${e.note})` : ""}`);
}
console.log(`
Earned           ${hbar(totals.earn).padStart(14)} HBAR
  from outside   ${hbar(totals.outside).padStart(14)} HBAR (not from TEAM_ACCOUNT_IDS)
Spent            ${hbar(totals.spend).padStart(14)} HBAR (slices and refunds)
Off-chain costs  ${hbar(totals.offchain_cost).padStart(14)} HBAR (model calls)
Net              ${hbar(totals.earn - totals.spend - totals.offchain_cost).padStart(14)} HBAR`);
