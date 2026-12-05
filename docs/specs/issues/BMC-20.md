# BMC-20: HCS ledger topic for every earn and spend

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-20-hcs-ledger-topic-for-every-earn-and-spend`
- **Linear:** https://linear.app/buymychat/issue/BMC-20/hcs-ledger-topic-for-every-earn-and-spend

> [!IMPORTANT]
> **Dec 5 architecture update.** The broker runs as Route Handlers in `apps/web` on Vercel ([BMC-48](BMC-48.md)).
>
> * Ledger writes happen inside those handlers. `BROKER_PRIVATE_KEY` and `HCS_LEDGER_TOPIC_ID` live in Vercel env, server only.
> * Submit entries with Next.js `after()`, so the paid response isn't held up by the HCS call.
> * Share one mirror-node read helper between the P&L script and the market's ledger panel ([BMC-22](BMC-22.md)).

The Hedera prize needs a revenue and cost ledger for the demo period, with transactions viewable on HashScan. Publishing it on HCS earns extra points.

**Done when**

* One HCS topic records every broker entry: type (earn or spend), amount, token, counterparty account, Hedera transaction ID, listing, timestamp.
* Off-chain costs (inference) are recorded as their own entry type, so the books are complete.
* A small script prints the broker's profit and loss from the topic, with HashScan links.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.7 (message format).

**Where:** `packages/agents/src/ledger.ts`.

**One-time setup:**

* Create a topic from the broker account with `TopicCreateTransaction`, and save its ID as `HCS_LEDGER_TOPIC_ID`.
* Create a second topic for lineage, `HCS_LINEAGE_TOPIC_ID`. [BMC-30](BMC-30.md) uses it.

**Writing:** one `TopicMessageSubmitTransaction` per entry. Keep each message under 1 KB.

**Reading:** `GET /api/v1/topics/{id}/messages` on the testnet mirror node REST API. Messages come back base64-encoded.

**Links:** HashScan testnet pages for the topic (`https://hashscan.io/testnet/topic/<id>`) and for each transaction (`/transaction/<txId>`).

**P&L script:** `pnpm --filter @buymychat/agents ledger` prints earnings, spending, off-chain costs and the net. Payments from accounts in `TEAM_ACCOUNT_IDS` don't count as outside revenue.

</details>

### Commit plan

1. `BMC-20: add HCS topic setup script`
2. `BMC-20: write ledger entries to HCS`
3. `BMC-20: read ledger from the mirror node`
4. `BMC-20: add profit and loss script`

## Comments

**Kunal**, 2026-12-05 10:12 UTC:

> From BMC-15 (Agent context §7.7): the broker now writes every earn, spend and `offchain_cost` as a `LedgerEntry` (`packages/agents/src/ledger.ts`) to the Neon table `broker_ledger` (migration 003, applied to production). The token is HBAR. `offchain_cost` is the OpenAI call converted to HBAR, with its counterparty set to `"openai"` and an empty `txId`. This issue sends those same objects to the HCS ledger topic, so don't build a second entry format. Keep the Neon table as the index for `GET /api/broker/ledger`, and add the HCS sequence number or transaction ID to each row once it's submitted.

**Kunal**, 2026-12-05 10:23 UTC:

> From PR #17's review fixes (Agent context §7.5): the broker now collects upfront. If every slice fails after the buyer paid, it refunds the buyer in full with a Hedera transfer. The refund is booked as a `spend` to the buyer, with the note "refund: no listing could sell an answer" and the refund's `txId`. Send these to HCS like any other spend.

**Kunal**, 2026-12-05 10:59 UTC:

> Started. Kunal's Claude Code session is working in the worktree `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-20-hcs-ledger-topic-for-every-earn-and-spend`, on branch `kunal/bmc-20-hcs-ledger-topic-for-every-earn-and-spend`, made from `main` at `e41c253` (includes PR #17, the broker).

**Kunal**, 2026-12-05 11:27 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/19 (4 commits, following the commit plan).
>
> **What changed**
> - Every entry the broker books (earn, spend, refund, `offchain_cost`) goes to the HCS ledger topic as the same 7.7 `LedgerEntry` JSON. Neon `broker_ledger` stays the index for `GET /api/broker/ledger`, and each row gets its `hcs_seq` once submitted.
> - After a paid call, `POST /api/broker/ask` submits in Next.js `after()`, so the reply isn't held up. One `UPDATE … FOR UPDATE SKIP LOCKED` claims the unsubmitted rows, so concurrent calls never send an entry twice. A failed submit is retried by a later paid call once its claim is 5 minutes old. At most 10 go per call. No state in memory.
> - `readLedgerTopic(topicId)` (exported from `@buymychat/agents`, no Hedera SDK) reads the topic back from the mirror node. **BMC-22's ledger panel can use it.**
> - `pnpm --filter @buymychat/agents ledger` prints the P&L with HashScan links. Payments from `TEAM_ACCOUNT_IDS` don't count as outside revenue.
>
> **Set up (Kunal approved each step)**
> - Ledger topic [`0.0.11744516`](https://hashscan.io/testnet/topic/0.0.11744516) and lineage topic [`0.0.11744519`](https://hashscan.io/testnet/topic/0.0.11744519) (for BMC-30), created by the broker `0.0.11702582` with `pnpm --filter @buymychat/agents hcs:topics`. Only the broker key can submit. There's no admin key, so they can't be changed or deleted.
> - Neon: migration `004_broker_ledger_hcs.sql` applied (`hcs_seq`, `hcs_claimed_at`).
> - Vercel env (Production and Preview): `HCS_LEDGER_TOPIC_ID` and `HCS_LINEAGE_TOPIC_ID`. They take effect with the merge deploy.
>
> **Tested:** agents 43/43, all packages typecheck, `next build` passes. Live on testnet on a throwaway topic ([`0.0.11744553`](https://hashscan.io/testnet/topic/0.0.11744553), two entries marked synthetic): the real `publishLedger()` submitted both in 1.4 s, the sequence numbers were stored, and the mirror read and the P&L script read them back. The first real entry on `0.0.11744516` will be the first paid broker call after the merge.
>
> **For whoever runs the P&L:** set `TEAM_ACCOUNT_IDS` (the team's own Hedera accounts, comma-separated) in your local `.env`.

**Kunal**, 2026-12-05 13:54 UTC:

> Merged to `main` as `f3b2f3b` (PR #19, merge commit, 8 commits). The production deploy is live: `/api/health` returns 200, `GET /api/broker/ledger` is unchanged, and `POST /api/broker/ask` loads (404, because no listing is published yet).
>
> Since the PR opened, the second review added two commits:
> - `ec7a01d`: one `REFUND_NOTE` constant, shared by the broker and the P&L.
> - `8119161`: `ledgerTotals(entries, team)` in `ledger.ts` with a test. **BMC-22's panel can use it** for earned, outside revenue (no team payments, less refunds to outside buyers), spent, costs and net.
>
> `HCS_LEDGER_TOPIC_ID` is now active in production. The first paid broker call (after BMC-24 publishes a listing) is the first entry on [`0.0.11744516`](https://hashscan.io/testnet/topic/0.0.11744516). Check it with `pnpm --filter @buymychat/agents ledger`.
