# BMC-70: ENS follow-ups from the PR #7 review: working URLs, price check, seed owners, project keys

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-70-ens-follow-ups-from-the-pr-7-review-working`
- **Linear:** https://linear.app/buymychat/issue/BMC-70/ens-follow-ups-from-the-pr-7-review-working-urls-price-check-seed

The review of merged PR [Team-Managed/buymychat#7](https://github.com/Team-Managed/buymychat/pull/7) ([BMC-16](BMC-16.md)) found five things to fix before anyone re-seeds our ENS names. Kunal asked for all five on Dec 5.

**Done when**

1. **Every** `url` **the seed writes works.** `GET /api/l/<name>` opens that listing's free preview. `GET /api/broker` describes the broker's paid and public endpoints. Creator names point at `/api/listings?owner=<name>` until the `/a/<name>` page ships ([BMC-39](BMC-39.md)). Today all three paths return 404.
2. **The seed rejects prices the paid routes can't charge.** It uses the same rule as `usdToTinybars` in `paid.ts`: a positive decimal, up to 9 digits before the point and 8 after. Today `--price 0` publishes a listing that answers 503 to every buyer.
3. **The seed can set who owns a name.** `seed:ens --owner <name>=<address>` sets a new name's owner and fixes an existing name's ETH address record. That record is what `auth.ts` trusts. Today `tyra.buymychat.eth` resolves to the team wallet.
4. **The log-scan discovery is gone.** `listListings`, `discoverSubnames` and the `eth.buymychat.listings` index records only looked back about 13 hours, and the store is the index under the open market (§6).
5. **Delegated creators can set** `eth.buymychat.project` **and** `eth.buymychat.members` (§7.8). Both keys join the record keys that scoped EAC delegation grants.

Live Sepolia records change only in a separate step that Kunal approves.

<details>
<summary>Agent notes</summary>


Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-<n>-...`, from `origin/main` at `a89b4d9`. The review findings are in [BMC-16](BMC-16.md)'s comments. [BMC-60](BMC-60.md) builds the creator-wallet record writer on top of `packages/agents/src/ens.ts`. Keep the record keys in one place so [BMC-60](BMC-60.md) can lift them into `ens-records.ts`.

</details>

### Commit plan

1. `BMC-<n>: GET /api/l/<name> opens the preview, GET /api/broker lists the broker's endpoints`
2. `BMC-<n>: seed URLs for creator names point at their listings`
3. `BMC-<n>: reject listing prices the paid routes can't charge`
4. `BMC-<n>: seed:ens --owner sets who owns a name`
5. `BMC-<n>: drop the log-scan discovery and the ENS listings index`
6. `BMC-<n>: add project and members to the record keys`

## Comments

**Kunal**, 2026-12-05 14:46 UTC:

> Started Dec 5 in `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-70-ens-follow-ups-from-the-pr-7-review-working`, from `origin/main` at `a89b4d9` (Kunal's review session).
>
> **Done locally, waiting for Kunal's commit OK:**
>
> 1. `GET /api/l/<name>` re-exports the free preview route. `GET /api/broker` returns the broker's ask and ledger endpoints.
> 2. Seeded creator names now point at `/api/listings?owner=<name>`. That route already works (BMC-61); `/a/<name>` comes with BMC-39.
> 3. Listing prices must pass the paid routes' rule: positive, up to 9 digits before the point and 8 after.
> 4. `seed:ens --owner <name>=<address>` sets an existing name's ETH address record. An owner address never becomes a payment-preference record.
> 5. Removed `listListings`, `discoverSubnames`, the log scan and the `eth.buymychat.listings` index: −233 lines net. `--verify` now reads back exactly the names it seeded.
> 6. `eth.buymychat.project` and `eth.buymychat.members` are now record keys that scoped delegation grants.
>
> **Checks:** agents tests pass 60/60, and the vault and web typechecks pass. Checked locally: `/api/broker` returns 200, `/api/l/<a real listing>` returns the preview, and `/api/l/<unknown>` returns 404.

**Kunal**, 2026-12-05 14:50 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/24, `kunal/bmc-70-ens-follow-ups-from-the-pr-7-review-working` → `main`, 6 commits:
>
> * `c90920e`: `GET /api/l/<name>` and `GET /api/broker`
> * `753945b`: creator URLs point at `/api/listings?owner=`
> * `dbeea19`: price rule
> * `f7921d9`: `seed:ens --owner`
> * `3dc309f`: dropped the log scan and the listings index (−233 lines net)
> * `0bc2080`: `project` and `members` keys
>
> The Vercel preview is green, checked on the preview deployment:
> * `/api/broker` returns 200 with the ask and ledger endpoints.
> * `/api/l/x402-hedera-blocky402.kunal.buymychat.eth` returns 200 with the preview.
> * `/api/l/nope.kunal.buymychat.eth` returns 404 "not published".
>
> Waiting for Kunal's merge OK.

**Kunal**, 2026-12-05 15:02 UTC:

> Two more commits on PR #24, from its own review:
>
> * `d362938`: `seed:ens --verify` prints each name's ETH address, so an `--owner` run can be checked.
> * `ed57445`: removed the unused URL env fallbacks (`BUYMYCHAT_AGENT_PUBLIC_URL`, `_BROKER_URL`, `_KUNAL_URL`, `_TYRA_URL`, `_MINAL_URL`, `_MCP_ENDPOINT`). None of them is in `.env` or `.env.example`, and the CLI flags still override.
>
> Agents tests pass 60/60. The Vercel preview is green at `ed57445`, and the routes didn't change since the last check. Findings 6 and 7 from the PR #7 review are skipped for now. The stale live records get cleared once in the live ENS step, and BMC-60 splits `ens.ts` as it needs.

**Kunal**, 2026-12-05 15:09 UTC:

> One more commit on PR #24, from its second review: `a2f53fd` writes only https URLs into ENS records. The seed now refuses a `BUYMYCHAT_API_URL` that isn't `https://`, so a local CLI setting like `http://localhost:3000` can't publish localhost links to public Sepolia records. Kunal's `.env` doesn't set the variable, so it falls back to `https://buymychat.vercel.app`.
>
> Agents tests pass 60/60, and the Vercel preview is green at `a2f53fd`: 9 commits, mergeable, clean.

**Kunal**, 2026-12-05 15:14 UTC:

> **Merged:** PR #24 → `main` as `a20ac98`, with a merge commit, on Dec 5, after a final check against the new main.
>
> Main had moved to `170f620`, with #21, #22 and #23 merged, so I merged it with this PR in a throwaway worktree and tested the result. No file is changed on both sides and the merge is clean. All typechecks pass, the agents tests pass 62/62, and the web build passes with both routes.
>
> **Live on production:**
> * `/api/broker` returns 200.
> * `/api/l/x402-hedera-blocky402.kunal.buymychat.eth` returns 200 with the preview.
> * `/api/l/<unknown>` returns 404.
> * `/api/listings?owner=kunal.buymychat.eth` returns 200.
> * `/` and `/api/health` still return 200.
>
> **Next, separately, with Kunal's OK:** re-seed the live Sepolia records so they use these URLs, mark minal synthetic, and clear the broker's fake MCP and agent-context links. `--owner` can point tyra at Tyra's MetaMask once we have her address.

**Kunal**, 2026-12-05 17:38 UTC:

> **Live Sepolia records updated (Kunal approved, Dec 5):** the seeded names now point at working routes. This uses main's seed code (`954bdeb`), signed by the ENS owner key, which I checked is `0x64a5…c5b`. Each name was re-read right before writing.
>
> | Name | Change | Tx |
> | --- | --- | --- |
> | `broker.buymychat.eth` | `url` → `https://buymychat.vercel.app/api/broker`; cleared the fake `agent-endpoint[mcp]` and `agent-context` | `0x5c8fef236fccf92323886d252e2a009520a164f4273fc727370b68d1d80e9b05` |
> | `tyra.buymychat.eth` | `url` → `…/api/listings?owner=tyra.buymychat.eth`; cleared `agent-context` | `0x94a25a1e3237ce0602591fe14661cb285bd75562a205ba97a3d46f1be926eb63` |
> | `kunal.buymychat.eth` | `url` → `…/api/listings?owner=kunal.buymychat.eth`; cleared `agent-context` | `0x276ab6312eeeca36934eb0fba84c3179ec3742d61599a6a131bb44c44bc32784` |
> | `reviewer.buymychat.eth` | `url` → `…/api/listings?owner=reviewer.buymychat.eth` | `0xf4e7f80c6eb59c4590ba2dc69ef91cf0474003f69d760814616f0af600848de9` |
>
> **Read back afterwards:** all four URLs return 200. The broker's price (`0.05`) and payout (`0.0.11702582`), Kunal's payout (`0.0.11712677`), the synthetic flags and every ETH address are unchanged. Tyra's address is her own `0xbCCb…B095`, which she set earlier.
>
> **Left as it is:** `bmc-10-thread-testing-and-stitcher-use-cases.kunal.buymychat.eth`, Tyra's Dec 4 test listing. It exists only on ENS (price `0.01`, `url` `https://kunal.buymychat.eth`). It isn't in the store, so `/api/l/<name>` returns 404 and it can't be bought. Unregistering it, like minal, waits for Kunal's call.
