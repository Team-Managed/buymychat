# BMC-15: Broker agent: find listings and buy slices

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-15-broker-agent-find-listings-and-buy-slices`
- **Linear:** https://linear.app/buymychat/issue/BMC-15/broker-agent-find-listings-and-buy-slices

> [!IMPORTANT]
> **Dec 5 update (cloud store,** [BMC-48](BMC-48.md)). The broker lives in the same Next.js app as the knowledge routes: `/api/broker/ask`, `/api/broker/panel` and `/api/broker/ledger`, as Route Handlers on Vercel.
>
> * It still buys slices over real x402 from `/api/l/<name>/ask`, even inside the same app, so the payments stay on-chain.
> * `BROKER_PRIVATE_KEY` goes in Vercel env, server only.

The broker is the agent we submit for the Hedera Most Profitable Agent prize. Its on-chain input is the slices it buys from knowledge agents.

**Done when**

* A buyer pays the broker for a question through x402.
* The broker finds matching listings by reading ENS, buys the slices it needs from one or more knowledge agents through x402, and returns one answer with citations.
* The broker keeps a margin. It has its own Hedera account, and both its earning and spending show on HashScan.
* Answer synthesis uses the OpenAI model chosen in Agent context §7.11, because the product makes no Anthropic API calls. Its cost is recorded as an off-chain cost line.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.5 (API), 7.7 (ledger format) and 5 (Hedera rules).

**Where:** the logic lives in `packages/agents/src/broker/`, served by Route Handlers under `/api/broker/*` in `apps/web` ([BMC-48](BMC-48.md)). Keep no state in memory, because serverless instances don't share it. Anything shared goes in Neon or HCS.

**Flow:**

1. A paid `POST /ask` arrives.
2. Discover listings (see below), and rank them by how well their tags and summary match the question.
3. For the top 1 to 3, call each knowledge agent's `/ask` with an x402 client that pays from `BROKER_ACCOUNT_ID`.
4. Merge the answers with the §7.11 OpenAI model, and return them with `spent`.
5. Write one ledger entry for each earn and each spend. [BMC-20](BMC-20.md) moves these to HCS; log them locally until then.

**Discovery (decided Dec 5, Agent context §6 and §7.8):** the store is the index of listings, and every value is resolved live from ENS: price, payTo (`eth.buymychat.hedera_account`) and the synthetic flag. Use `GET /api/listings` (titles, tags, summaries; call the shared function directly since it's the same app). Once [BMC-61](BMC-61.md) lands, use its `?q=` title search. No ENS subgraph and no hard-coded names.

**Ledger until** [BMC-20](BMC-20.md)**:** keep earn and spend entries in a small Neon table, not in memory. [BMC-20](BMC-20.md) then writes the same entries to HCS.

**Answer model:** knowledge answers already use `gpt-6-luna` (`ANSWER_MODEL`). The broker's synthesis model is still open, so decide it here and update §7.11. `gpt-6-luna` is the cheap default.

**Budget:** set a spend cap per question, so the broker never spends more than it charged.

**Why this is our Hedera agent:** it earns from buyers, and its input (the slices) is paid on-chain. Inference goes in the ledger as an `offchain_cost` entry.

</details>

### Commit plan

1. `BMC-15: add paid /api/broker/ask route`
2. `BMC-15: discover listings from ENS`
3. `BMC-15: buy slices from knowledge agents with x402`
4. `BMC-15: merge answers with citations`
5. `BMC-15: cap spend per question and log earn and spend locally`

## Comments

**Kunal**, 2026-12-04 16:58 UTC:

> **The answer model is open (Agent context 7.11)**
>
> The product makes no Anthropic API calls (decided Dec 4 in BMC-10). The broker's answer model should be an OpenAI model that uses `OPENAI_API_KEY`: `gpt-6-luna` ($0.10 / $0.50 per 1M tokens) or `gpt-6.1-terra` ($1 / $5). Decide it together with BMC-14 and BMC-25, so the knowledge agent and the broker use the same constant.

**Kunal**, 2026-12-05 08:37 UTC:

> Contract from BMC-48 (PR #15, Agent context §7.4), for the broker's slice buying:
>
> * A slice is `POST /api/l/<name>/ask` with `{ question }` (at most 2,000 characters), paid with x402 in HBAR tinybars at Hedera's hourly rate.
> * The answer comes with `citations` and `tokens: { input, output }`. Keep those for the broker's cost line.
> * Knowledge-agent answers use `gpt-6-luna` (`ANSWER_MODEL`). The broker's own synthesis model is still open (§7.11). Decide it here.
> * Use `@buymychat/agents/paid` for quoting and paying, so the broker and the routes share one price path.

**Kunal**, 2026-12-05 08:53 UTC:

> More from the PR #15 review: the paid routes accept only the x402 v2 header `PAYMENT-SIGNATURE`. **409** means the payment is already in use or spent, and one payment buys one slice. Never send the same payment to two slices in parallel. After a 503 the same payment can be retried.

**Kunal**, 2026-12-05 09:45 UTC:

> Started (Kunal's Claude Code session). Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-15-broker-agent-find-listings-and-buy-slices`, branch `kunal/bmc-15-broker-agent-find-listings-and-buy-slices` from `origin/main` at `1841df5` (includes PR #15).

**Kunal**, 2026-12-05 10:01 UTC:

> **Dec 5: how the broker is built, and decisions** (code done locally, 38/38 tests, `next build` green; not committed yet)
>
> **Flow of a paid `POST /api/broker/ask`** (`packages/agents/src/broker.ts`, imported as `@buymychat/agents/broker`):
>
> 1. **Free checks first**, before anyone pays: question (400/413), `maxSlices` 1–3 (400), broker configured (503), at least one listing matches (404), and the broker's own ENS price and payout (503).
> 2. **Discovery:** the store is the index. A new store helper, `rankListings`, matches the question against **node titles only** (OR over the question's words, Postgres full-text search). No body text, so a ranking reveals nothing a buyer hasn't paid for. BMC-61's `?q=` can reuse it.
> 3. **Price and payTo from ENS:** the broker's price is the `eth.buymychat.price` record on `broker.buymychat.eth`, converted at Hedera's rate by the same code as listings. `quote()`'s ENS part is now split out as `offerFor()`. The broker's `eth.buymychat.hedera_account` must equal `BROKER_ACCOUNT_ID`, or it returns 503, so earn and spend land on one HashScan account.
> 4. **Buying slices:** for each ranked listing, an unpaid `POST /api/l/<name>/ask` gets the 402 (the listing's ENS price and payTo), then the broker pays with **its own signed payment per slice** through `packages/wallet` `createPayment` (new `@buymychat/wallet/x402` subpath). Slices are bought over HTTP from the same app's origin, so each one is a real x402 payment. A listing that can't sell is skipped at no cost.
> 5. **Spend cap:** the broker spends at most **70%** of what the buyer paid, picking slices in rank order.
> 6. **Merge:** one model call merges the slice answers. Citations are `[node:<id>]`, kept only if a seller cited them, and returned as `{ listing, nodeId, title }`. If any slice is synthetic, the answer starts `[Synthetic]` and `synthetic: true` is set. If the merge model fails, the buyer still gets the slices as sold.
> 7. **Settlement order (shared `sell()`):** the buyer's payment is verified, the broker buys and merges, then the buyer's payment settles. If no slice can be bought, the buyer isn't charged.
> 8. **Books:** every spend, the merge's off-chain cost, and the earn (counterparty = the buyer's account from Blocky402's settle reply) go to a new Neon table `broker_ledger` (migration `003_broker_ledger.sql`), in §7.7's format with amounts in HBAR. The off-chain cost is converted at Hedera's rate, with the token count and USD in `note`. `GET /api/broker/ledger` returns entries plus totals (earn, spend, offchain_cost, net). BMC-20 can submit the same `LedgerEntry` objects to HCS from `ledger.ts`.
>
> **Model decision (§7.11):** broker synthesis uses **`gpt-6-luna`**, the same `ANSWER_MODEL` constant as knowledge answers (per the Dec 4 comment: one constant). At about $0.0001 per merge it costs well under 1% of a $0.05 question, and merging cited answers is a light task.
>
> **Found:**
> - `broker.buymychat.eth` exists on Sepolia with `eth.buymychat.hedera_account = 0.0.11702582` (= `BROKER_ACCOUNT_ID`, ECDSA, 1,000 testnet HBAR), but has **no `eth.buymychat.price`** yet.
> - `BROKER_ACCOUNT_ID` and `BROKER_PRIVATE_KEY` are in the local `.env` but **not in Vercel env** yet.
> - The production store is empty (`/api/listings` → `[]`), so a live end-to-end run needs a published listing (BMC-24).
> - Listings' ENS `url` records aren't set yet, so the broker buys from its own origin. Every listing in our store is served there.
>
> **Commit plan:** kept the order. Commit 2 is renamed "discover listings from the store's titles", because discovery was rewritten (the store is the index, and ENS gives price and payTo at buy time).

**Kunal**, 2026-12-05 10:11 UTC:

> **PR open: https://github.com/Team-Managed/buymychat/pull/17** (In Review until it's merged)
>
> Five commits, each typechecked and tested on its own:
>
> 1. `00050f0` add paid `/api/broker/ask` route
> 2. `dbb7c30` discover listings from the store's titles
> 3. `f904661` buy slices from knowledge agents with x402
> 4. `002eb74` merge answers with citations
> 5. `09bdcc1` cap spend per question and log earn and spend locally
>
> **Set up outside the code (Kunal approved):**
> - ENS: `eth.buymychat.price = 0.05` on `broker.buymychat.eth` ([Sepolia tx](https://sepolia.etherscan.io/tx/0x7290f26c48774e150fab56f32f536b88c8f087ee02281f529955f9515069d185))
> - Vercel env (Production and Preview): `BROKER_ACCOUNT_ID` = `0.0.11702582`, and `BROKER_PRIVATE_KEY` as a Secret
> - Neon: migration `003_broker_ledger.sql` applied to production
>
> **Live on Hedera testnet** (local run with a synthetic copy of the bmc-10 listing in PGlite, and real ENS, rate, Blocky402 and OpenAI). It's a team test between team accounts, not revenue. It took 8.7 s:
> - earn: buyer `0.0.11712777` → broker `0.0.11702582`, 1.10526549 HBAR ($0.05): [HashScan](https://hashscan.io/testnet/transaction/0.0.7162784@1796465426.608563498)
> - spend: broker → creator `0.0.11712677`, 0.22105310 HBAR ($0.01): [HashScan](https://hashscan.io/testnet/transaction/0.0.7162784@1796465424.076001827)
> - off-chain cost: 0.00145232 HBAR (gpt-6-luna, $0.000066). Net: +0.88276007 HBAR.
> - Broker account: [HashScan](https://hashscan.io/testnet/account/0.0.11702582)
>
> **Contract changes** were sent to the coordination session: §7.5 response adds `synthetic`, `amount` is in HBAR, the error codes, and `GET /ledger`; §7.7 entries are in HBAR; §7.11 broker synthesis = `gpt-6-luna` (`ANSWER_MODEL`).
>
> **Still open after merge:** a run on production needs a published listing (BMC-24). The HCS ledger is BMC-20.

**Kunal**, 2026-12-05 10:23 UTC:

> **Review of PR #17 (`/ponytail:ponytail-review`), with every finding fixed**
>
> 1. **Must fix, fixed in `54e2bdb`: the broker spent before it was paid.** The shared `sell()` verifies, runs the work, then settles. For the broker the work is buying slices, so a payment replayed on another server instance (the 409 guard is per instance) or drained by the buyer mid-run failed to settle after the broker had paid sellers. A buyer who owns the top-ranked listing could have drained the broker for free. Now:
>    - `sell()` has an `upfront` option (x402's upfront flow, which Hedera's exact scheme supports), so the broker's payment settles **before** any slice is bought. Its 402 carries `extra.paymentFlow: "upfront"`.
>    - Slices are priced before the buyer pays, so nobody is charged when nothing can sell (503).
>    - If every slice still fails after payment, the broker refunds the buyer (new `refundPayment` in `@buymychat/wallet/x402`) and books the refund as a spend.
> 2. **Should fix, fixed in `ddeeddf`: unpriced matches crowded out sellable ones.** It now prices up to 10 title matches and buys the first `maxSlices` that sell within budget.
> 3. **Should fix, fixed in `32c94a9`: no merge timeout.** A slow model could push the run past `maxDuration` after slices were paid, before the ledger write. The merge now stops after 20 s with no retry and falls back to the slices, and `maxDuration` is 120.
>
> Tests: 41/41 (agents) and 16/16 (wallet). Each fix commit passes on its own.
>
> **Live again on testnet** (Kunal approved the re-run): Blocky402 accepts the upfront flow. The buyer's payment reached consensus about 4 s before the broker's spend. Earn: [HashScan](https://hashscan.io/testnet/transaction/0.0.7162784@1796466113.988613386). Spend: [HashScan](https://hashscan.io/testnet/transaction/0.0.7162784@1796466118.442607076). Net: +0.88261417 HBAR. Same team accounts, so not revenue.

**Kunal**, 2026-12-05 10:57 UTC:

> **Merged and live in production (Dec 5).** PR #17 was merged to `main` as `e41c253` with a merge commit, so all 8 commits are kept: 5 from the plan and 3 review fixes. Kunal approved the merge. Vercel deployed production from `e41c253`.
>
> Smoke test on https://buymychat.vercel.app:
> - `POST /api/broker/ask` with no question returns 400, and `maxSlices: 9` returns 400.
> - A question no listing matches returns 404. That free check runs after "broker switched off", so `BROKER_ACCOUNT_ID`, `BROKER_PRIVATE_KEY` and `OPENAI_API_KEY` are live in production.
> - `GET /api/broker/ledger` returns 200 with empty totals, read from Neon's `broker_ledger`.
> - `OPTIONS` allows `PAYMENT-SIGNATURE`.
>
> **Done when:** met on Hedera testnet with real ENS, Blocky402 and OpenAI (two live runs, linked above): a buyer pays the broker through x402, the broker buys a slice through x402 from its own account `0.0.11702582` ([HashScan](https://hashscan.io/testnet/account/0.0.11702582)), it returns one cited answer, it keeps a margin, and the gpt-6-luna cost is booked as `offchain_cost`.
>
> **Next:** a paid run on production needs a published listing (BMC-24). Revenue must come from accounts outside the team (§4 rule 7); our test runs came from the team BUYER account. BMC-20 moves the ledger entries to HCS.
