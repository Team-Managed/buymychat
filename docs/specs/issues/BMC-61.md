# BMC-61: API for every client: search, my listings, and sales and purchase history

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-61-api-for-every-client-search-my-listings-and`
- **Linear:** https://linear.app/buymychat/issue/BMC-61/api-for-every-client-search-my-listings-and-sales-and-purchase-history

The web app, the CLI and the MCP all need the same answers: find listings, show a creator's own listings, show what sold, and show what a buyer bought (Agent context §7.16, steps 8, 9 and 12). None of these routes exist yet. If each client worked them out on its own, they would disagree. This ticket adds them once, as free routes every client calls.

**Done when**

* `GET /api/listings?q=<text>` searches listing and node **titles** only, never bodies (Agent context §7.4: `searchNodes` matches bodies, so it can't back a free route). `?owner=<ens>` returns one creator's listings. `?project=` keeps working. Values like price are still resolved live from ENS.
* A `sales` table in Neon: `(id, listing, kind ask|pack|dataset|broker, amount, asset, payer_account, pay_to, tx_id, created_at)`. The paid handlers ([BMC-48](BMC-48.md)) insert one row after a payment settles, never before.
* `GET /api/sales?listing=|owner=|payer=` returns rows, newest first, 50 per page, with HashScan links. Everything in a row is already public on Hedera, so the route stays free.
* No `team` flag: Kunal dropped `TEAM_ACCOUNT_IDS` on Dec 5. There's no team/outside split. Remove the variable from `.env.example`, `ledger.ts` (`ledgerTotals`' `team` argument and `outside` field) and `ledger-pnl.ts` in this PR.
* The free-route leak test covers the new routes too.
* Responses are cached like the other free reads (§7.4: 30 s at the CDN, successful replies only).

<details>
<summary>Agent notes</summary>


**Blocked by** [BMC-48](BMC-48.md) for the write side: insert the sale row from inside its paid handlers once they exist. The read routes and the table can land first.

**HCS:** the broker's ledger ([BMC-20](BMC-20.md)) stays the public proof on HCS. This table is only an index, so pages and CLIs don't scan the mirror node. Don't write to both from different places: the paid handler writes the row, and the HCS ledger writer reads the same settle result.

**Search:** start with Postgres full-text search over titles (a `tsvector` over title only), or `ILIKE` if there are fewer than 500 rows. Add a `shortcut:` comment with the limit.

**Contracts:** add the routes to Agent context §7.4. Message the session that maintains the doc (`agentic-markets-9f`), or edit it yourself and comment on the affected issues.

</details>

### Commit plan

1. `BMC-61: title-only search and owner filter on /api/listings`
2. `BMC-61: sales table migration`
3. `BMC-61: GET /api/sales with listing, owner and payer filters`
4. `BMC-61: drop TEAM_ACCOUNT_IDS and the team/outside split`
5. `BMC-61: record a sale after each settled payment (after BMC-48)`
6. `BMC-61: leak test covers the new routes`

## Comments

**Kunal**, 2026-12-05 08:37 UTC:

> BMC-48 (PR #15) settles in this order: verify the payment, build the content, settle, then send the body. Insert the `sales` row right after the settle succeeds, inside `@buymychat/agents/paid` (`sell`), not in each route. A failed settle (402) or a failed answer (503) must never write a row. `amount` is the tinybar amount actually settled, `asset` is `0.0.0`, and `pay_to` is the listing's `eth.buymychat.hedera_account`.

**Kunal**, 2026-12-05 08:53 UTC (reply):

> Update from the PR #15 review: in `sell`, the success point is now `sold = true`, set right after `settled.success`. Insert the sales row there.

**Kunal**, 2026-12-05 10:12 UTC:

> From BMC-15: the store now has `rankListings`, which ranks listings by node titles only (an OR over the question's words). Reuse it for `GET /api/listings?q=` instead of writing a second search. It already keeps to the titles-only rule.

**Kunal**, 2026-12-05 13:38 UTC:

> Started. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-61-api-for-every-client-search-my-listings-and` on branch `kunal/bmc-61-api-for-every-client-search-my-listings-and`, made from `origin/main` at `e41c253`. Herdr space BMC-61.

**Kunal**, 2026-12-05 13:48 UTC:

> Built and tested locally (not committed yet). Decisions:
>
> - **`?q=`** reuses `rankListings` (titles only, OR over words), then `listListings` filters by `project`, `owner` and the ranked names and keeps rank order. `q` is capped at 200 characters (400 if longer). A blank `q` lists everything. `shortcut:` it ranks the top 500 title matches before the owner and project filters.
> - **`?owner=`** is an exact match on `features.owner`, lowercased. `?project=` is lowercased now too.
> - **Migration `005_sales.sql`**: main has 001 to 003, and PR #19 adds 004. Columns as specified. `amount` is BIGINT tinybars, `payer_account` can be NULL (if the facilitator doesn't return a payer), and `tx_id` is UNIQUE with `ON CONFLICT DO NOTHING`, so one Hedera transaction can only ever be one row. **Not applied to production yet.** That needs Kunal's OK.
> - **Write side:** `sell()` records the row right after `settled.success` (`sold = true`). `amount` is `settled.amount ?? requirements.amount`, `asset` is the requirement's asset (`0.0.0`), and `pay_to` is `offer.payTo` (the ENS `hedera_account`). A failed write is logged and the paid reply still goes out (tested by dropping the table). A 402, 409 or 503 never writes a row (tested). The broker passes `kind: "broker"`, and its slice purchases are recorded as `ask` rows paid by the broker account. A refunded broker sale writes no row, because the refund stays in `broker_ledger` only (tested).
> - **Contract change:** `sell()`'s 4th argument is now `{ sql, seller }` (callers pass their `PaidDeps`) instead of `seller`, and the 5th takes `kind?`.
> - **`GET /api/sales`**: `?listing=`, `?owner=` (every feature and dataset listing that owner published) and `?payer=`, combined with AND. It returns `{ sales: [{ id, listing, kind, amount, asset, payerAccount, payTo, txId, createdAt, hashscan, team }], next }`, newest first, 50 per page. Pass `next` back as `?before=`. Cached 30 s on 200 only.
> - **`team`** is computed when the route is read, from `TEAM_ACCOUNT_IDS`, so changing the list relabels old rows. Vercel doesn't have `TEAM_ACCOUNT_IDS` yet. Until it does, every row says `team: false`.

**Kunal**, 2026-12-05 14:05 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/20 (mergeable, Vercel preview passing).
>
> What changed since my last comment:
> - **Commits:** the 6 from the commit plan, a merge from main (PR #19 landed, so `db.ts` now applies 004 and 005), two review fixes, and the team removal.
> - **Review fixes** (`/ponytail:ponytail-review`): an empty `?before=` is now the first page, not a 400 (`aef3fbb`). `?q=` ranks up to `PUBLISH_LIMITS.maxFeaturesTotal`, which is every listing the store can hold, so the shortcut is gone (`ecffd92`).
> - **No team/outside split** (Kunal's decision, `3b87655`): `/api/sales` rows have no `team`. `ledgerTotals(entries)` returns `{ earn, spend, offchain_cost, net }`, and refunds still count as spends. `TEAM_ACCOUNT_IDS` is gone from the P&L script, `.env.example` and `pay-testnet.ts`.
> - **Production Neon:** migration `005_sales.sql` is applied, with Kunal's OK. The PR preview shares that database. `GET /api/sales` returns `{"sales":[],"next":null}`, and a bad `before` or a 201-character `q` each get a 400 that isn't cached.
> - **Tests:** agents 46/46, vault 60/60, wallet 16/16, governed 1/1. `next build` lists `/api/sales`.
> - **Contracts:** the coordination session updated Agent context §7.4, §7.5, §7.7 and §7.10 and commented on BMC-49, BMC-63, BMC-64, BMC-43, BMC-39 and BMC-22.
>
> Still open: a real sale on production (waits on a published listing, BMC-24).

**Kunal**, 2026-12-05 14:09 UTC:

> Merged: PR #20 → main as merge commit `5c7a4b6` (no squash), after a final review. Production deployed (status success).
>
> Checked on https://buymychat.vercel.app:
> - `GET /api/sales` → 200 `{"sales":[],"next":null}`, CDN-cached.
> - `?owner=kunal.buymychat.eth&before=` → 200 (an empty `before` is the first page).
> - `?before=abc` → 400, not cached.
> - `GET /api/listings?q=hedera` and `?owner=kunal.buymychat.eth` → 200 `{"listings":[]}`. The production store is still empty.
> - `/api/health` → `{"ok":true}`.
>
> Migration `005_sales.sql` was applied to production Neon before the merge.
>
> Housekeeping: my preview check with `vercel curl` had added a "Protection Bypass for Automation" secret to the Vercel project. It's revoked (Kunal's OK). Preview login protection is unchanged.
>
> Left for later: the first real row in `sales`, which needs a published listing and a paid ask (BMC-24).
