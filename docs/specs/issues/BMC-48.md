# BMC-48: Public API in apps/web: knowledge routes behind x402, deployed on Vercel

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-48-public-api-in-appsweb-knowledge-routes-behind`
- **Linear:** https://linear.app/buymychat/issue/BMC-48/public-api-in-appsweb-knowledge-routes-behind-x402-deployed-on-vercel

> [!IMPORTANT]
> **Dec 5 update: open market.**
>
> * Add the free route `GET /api/p/<project>`, which returns every creator's listings and datasets for a project, titles only.
> * Add an optional `?project=` filter to `/api/listings`.
> * The listing index comes from the store. Resolve price, payTo, members and the synthetic flag live from ENS on every request.
>
> See Agent context §6 and §7.4.

**Why.** One hosted app serves every creator's listings, so buyers, the broker, the buyer MCP and other teams' agents can buy at any time. It replaces the per-laptop Cloudflare tunnel in the demo path. Kunal decided this on Dec 4, together with [BMC-47](BMC-47.md).

**What.** Route Handlers in the Next.js app (`apps/web`), deployed on Vercel. This is the one public HTTP API that the CLI, the MCP, the broker, other agents and the browser all call.

| Route | Paid | Returns |
| -- | -- | -- |
| `GET /api/health` | no | `{ ok: true }` |
| `GET /api/listings` | no | Listings from ENS, with titles and node counts from the store |
| `GET /api/l/<name>/preview` | no | Approved node titles, types and edges. 404 if the listing isn't published |
| `POST /api/l/<name>/ask` | x402 | Cited answer (Agent context §7.4) |
| `GET /api/l/<name>/pack` | x402 | Feature pack (§7.4) |

* Price and payTo come from each listing's ENS records, not from code or env.
* Node bodies come only from inside the paid handlers, after x402 verification.
* CORS is open for the web app's origin and for agent callers.
* Each listing's ENS `url` record is set once, to `https://<host>/api/l/<name>`. There's no tunnel URL to keep updating.
* The broker's routes (`/api/broker/*`) live in the same app. They're built in [BMC-15](BMC-15.md).

**Done when:**

* From a machine with nothing running locally, the [BMC-11](BMC-11.md) buyer client pays for `/ask` on the deployed URL and gets a cited answer.
* HashScan shows the payment going to the payTo account from ENS.
* The listing page ([BMC-39](BMC-39.md)) shows titles from `/preview`.
* No route returns node bodies without a payment, and a test covers this.

Contracts: Agent context §6, §7.4, §7.10, §7.12 and §8 (updated Dec 5).

<details>
<summary>Agent notes</summary>


**Read first:** the Agent context doc ([https://linear.app/buymychat/document/agent-context-read-this-before-starting-any-bmc-issue-9dc480462cf3](<https://linear.app/buymychat/document/agent-context-read-this-before-starting-any-bmc-issue-9dc480462cf3>)), PR [Team-Managed/buymychat#8](https://github.com/Team-Managed/buymychat/pull/8) ([BMC-14](BMC-14.md) knowledge server and its route tests), and PR [Team-Managed/buymychat#6](https://github.com/Team-Managed/buymychat/pull/6) ([BMC-11](BMC-11.md) x402 findings).

**How:**

* Mount PR [Team-Managed/buymychat#8](https://github.com/Team-Managed/buymychat/pull/8)'s Hono app in `app/api/[[...route]]/route.ts` with `handle` from `hono/vercel`, on the Node.js runtime, not Edge. That keeps `@x402/hono` exactly as proven in [BMC-11](BMC-11.md):
  * HBAR `0.0.0`, with an explicit `AssetAmount` price
  * `setSpendControls` on the client
  * Blocky402 at `https://api.testnet.blocky402.com`
  * `syncFacilitatorOnStart` left on, so `feePayer` gets filled
* Replace the `KNOWLEDGE_GRAPH_DB_PATH` and `node:sqlite` reads with [BMC-47](BMC-47.md)'s server-only store module.
* Replace `CREATOR_ACCOUNT_ID` with the listing's payTo from ENS (ENSIP-31 record, via the [BMC-16](BMC-16.md) helpers).
* Answers use the OpenAI model from §7.11. `OPENAI_API_KEY` goes in Vercel env, server only.
* If bundling the Hedera SDK fails, add it to `serverExternalPackages` in `next.config`.

**Environment (Vercel, server only):**

* `DATABASE_URL`
* `OPENAI_API_KEY`
* `SEPOLIA_RPC_URL`
* `ENS_PARENT_NAME`
* `X402_FACILITATOR_URL`
* `HEDERA_NETWORK`

No private keys are needed for selling: payments go straight to each creator's payTo. Don't deploy any `*_PRIVATE_KEY` for this issue.

**Limits:** Vercel functions allow up to 300 s. `/ask` takes a few seconds, and the broker's `/ask` about 30 s. Keep the deployment up until prizes are paid (Dec 10).

**Shared code:** route files stay thin, and the logic lives in `packages/agents`. Our own pages call the free functions directly. Paid content only ever goes through these routes.

**Keep:** PR [Team-Managed/buymychat#8](https://github.com/Team-Managed/buymychat/pull/8)'s tunnel script stays as a local dev option. It's not in the demo path.

**Apps/web:** if it doesn't exist on `main` yet, coordinate with [BMC-37](BMC-37.md) and [BMC-17](BMC-17.md) (Tyra). Whoever lands first scaffolds it in a `(generated)` commit.

</details>

## Commit plan

1. `BMC-48: mount the knowledge routes under /api in apps/web`
2. `BMC-48: read listings and nodes from the cloud store`
3. `BMC-48: take price and payTo from each listing's ENS records`
4. `BMC-48: add CORS for the web app and agent callers`
5. `BMC-48: add Vercel config and server env checks`
6. `BMC-48: point listing url records at the deployed API`
7. `BMC-48: route tests for free, 402 and paid paths`

## Comments

**Kunal**, 2026-12-05 05:54 UTC:

> **Dec 5, after PR #11 merged (BMC-47 is live)**
>
> These come from the PR #11 review and are recorded in Agent context §7.4 and §7.11. Check them while building this issue:
>
> - **Search.** The store helper `searchNodes` matches node body text. If `/api/listings` or `/api/p/<project>` exposes search for free, it must search titles only, or the search has to sit behind x402. Otherwise bodies leak through search results.
> - **Caching.** Free reads are cached at the CDN for 30 seconds, for successful replies only. ENS address lookups are cached for 60 seconds per server instance.
> - **Global token caps.** `MODEL_GLOBAL_DAILY_INPUT_TOKENS` and `MODEL_GLOBAL_DAILY_OUTPUT_TOKENS` (defaults 20M and 4M) are server-only Vercel env. Set them before the public launch on Saturday.

**Kunal**, 2026-12-05 08:16 UTC:

> **Dec 5: findings and decisions while building the paid routes**
>
> Already on `main` from BMC-47 (PR #11): `/api/health`, `/api/listings` (with `?project=`), `/api/l/<name>/preview` and `/api/p/<project>`. This issue adds the two paid routes.
>
> **How it's built**
>
> - **No Hono.** The free routes are already plain Next.js Route Handlers. So the paid routes use `@x402/core`'s `x402HTTPResourceServer` directly (the same core `@x402/hono` and `@x402/next` wrap), in `packages/agents/src/paid.ts`. The route files are 3 lines each.
> - **Order of a sale:** free checks first (bad question, unpublished listing, missing ENS price or payTo: 400/404/503, before anyone is asked to pay). Then the 402. On the paid retry the payment is verified, the answer is built, and only then is the payment settled. The body goes out only after settlement. A failed answer is never settled, so the buyer isn't charged.
> - **Price:** USD from `eth.buymychat.price` / `eth.buymychat.pack_price`, converted to HBAR tinybars at Hedera's own rate (mirror node `/network/exchangerate`, which changes hourly). Asset `0.0.0`, network `hedera:testnet`, Blocky402 fee payer filled in from the facilitator.
> - **payTo:** the text record `eth.buymychat.hedera_account`, the key PR #7 seeds and that's live on Sepolia (`kunal.buymychat.eth` → `0.0.11712677`).
> - **Answers:** OpenAI `gpt-6-luna` through the vault's `callOpenAiJson`. PR #8's answer code called Anthropic, which §7.11 rules out. Citations are `[node:<id>]`, filtered to nodes the model was shown.
> - **Packs:** nodes with bodies, edges, quotes with their session hash, and a Markdown skill. The format is adapted from PR #6's `renderPackMarkdown`.
> - The paid code is imported as `@buymychat/agents/paid`, so free routes never load the Hedera SDK.
> - `searchNodes` stays paid-only (used inside `/ask`). No free route exposes it.
>
> **Live checks (read-only):** ENS records for `bmc-10-thread-testing-and-stitcher-use-cases.kunal.buymychat.eth` resolve (price 0.01, pack 0.25, payTo `0.0.11712677`). Rate → 22,232,104 tinybars per Ask. Blocky402 lists fee payer `0.0.7162784`.
>
> **Blocker for the end-to-end "Done when":** the store is empty (`/api/listings` returns `[]`). A buyer can only pay once a listing is published (BMC-24) and its ENS records carry a price and `eth.buymychat.hedera_account`.
>
> **Commit plan, adjusted:** 1 store reads → 2 ENS price and payTo → 3 x402 sale → 4 mount routes with CORS → 5 tests. "Vercel config and env checks" is folded in: `maxDuration` is set in the routes, and a missing model key returns 503 before payment. Vercel already has `DATABASE_URL` and `OPENAI_API_KEY`, and the facilitator URL defaults to Blocky402 testnet. "Point listing url records" is a Sepolia write after a listing is published. It isn't code.

**Kunal**, 2026-12-05 08:36 UTC:

> **PR open: https://github.com/Team-Managed/buymychat/pull/15** (In Review until it's merged)
>
> Five commits, each typechecked and tested on its own:
>
> 1. `5a31b36` read paid answers and packs from the cloud store
> 2. `7a3d51a` take price and payTo from each listing's ENS records
> 3. `5aa8a4c` charge through x402 on Blocky402 before delivering
> 4. `3c4746f` mount `/api/l/<name>/ask` and `/pack` with CORS for browser buyers
> 5. `127c051` route tests for free checks, 402, paid and failure paths
>
> Tests: 30/30 in `@buymychat/agents`, free-route leak test included. `next build` succeeds.
>
> Still open after merge: the end-to-end payment on `https://buymychat.vercel.app` needs a published listing (BMC-24) with `eth.buymychat.price` and `eth.buymychat.hedera_account` in ENS. Then that listing's `url` record goes to `https://buymychat.vercel.app/api/l/<name>`.

**Kunal**, 2026-12-05 08:52 UTC:

> **Review of PR #15 (/ponytail:ponytail-review), with every finding fixed**
>
> 1. **Should fix, fixed in `4905d2c`.** One signed payment could buy many model calls. Parallel requests carrying the same payment header all passed the check before any of them settled, and each ran the answer model. `sell()` now holds a payment while a request uses it, and keeps it once sold, for 3 minutes (a Hedera transaction's lifetime). A repeat gets **409**. An unsold request releases the payment, so a buyer can retry the same payment after a failed answer. Shortcut: the hold is per server instance.
> 2. **Should fix, fixed in `2c7b667`.** A synthetic answer lost its `[Synthetic]` prefix whenever its text contained the word "synthetic". The prefix is now always added (§4 rule 1).
> 3. **Nice to have, fixed in `94ab3dc`.** On large listings the prompt budget kept the oldest search matches. Nodes are now sorted by search rank before trimming.
> 4. **Nice to have, fixed in `4905d2c`.** Removed the x402 v1 header names (`X-PAYMENT`, `X-PAYMENT-RESPONSE`). Core's server reads only `PAYMENT-SIGNATURE`.
>
> Also checked during the review:
>
> - Core matches the buyer's signed terms against *our* payTo and amount, and verifies against our requirements.
> - Browsers get a 402 HTML page.
> - A malformed payment header gets a 402.
> - `OPTIONS` preflight is served with our CORS headers (tested on `next start`).
>
> Tests: 32/32.
>
> **New error code for the contract: 409.** It means the payment is already in use or already spent. I'm telling the contracts session.

**Kunal**, 2026-12-05 09:37 UTC:

> **Merged and live in production (Dec 5).** PR #15 was merged to `main` as `1841df5`, as a merge commit, so all 8 commits are kept. Kunal approved it after a final review: clean tree, 32/32 tests, no conflicts with `main`, preview deploy green.
>
> Smoke test on https://buymychat.vercel.app:
>
> - `/api/health` returns 200.
> - `/api/listings` returns 200 with `[]`.
> - `GET /api/l/<unpublished>/pack` returns 404.
> - `POST /ask` with no question returns 400.
> - `POST /ask` for an unpublished listing returns 404.
> - `OPTIONS` returns 204 with CORS (`PAYMENT-SIGNATURE` allowed; `PAYMENT-REQUIRED` and `PAYMENT-RESPONSE` exposed).
>
> **Staying In Review, not Done.** The "Done when" items still open:
>
> 1. A listing is published (BMC-24), with `eth.buymychat.price` and `eth.buymychat.hedera_account` in ENS.
> 2. The BMC-11 buyer client pays `/ask` on production and gets a cited answer. HashScan shows the HBAR going to the ENS payTo.
> 3. That listing's ENS `url` record is set to `https://buymychat.vercel.app/api/l/<name>`. This is a Sepolia write that needs Kunal's go-ahead.
>
> Optional: add `SEPOLIA_RPC_URL` to Vercel env. ENS reads currently use viem's public RPC.

**Kunal**, 2026-12-05 09:48 UTC:

> **`SEPOLIA_RPC_URL` added to Vercel (Dec 5, Kunal asked).** It's a keyed Alchemy Ethereum Sepolia endpoint, from the app "BuyMyChat API" in Kunal's Alchemy team, stored as a Secret for Production and Preview. It went in through `vercel env add`, piped from the clipboard, so the key never appeared in a log or a comment. Production was redeployed, and `/api/health`, `/api/listings`, `/pack` (404) and `/ask` (400) all respond as before.
>
> Server-side ENS reads now go through Alchemy instead of viem's public thirdweb RPC: publish auth, device login, and paid-route price and payTo. No code change was needed, because `sepoliaClient()` already reads this variable.
>
> Still open for Done: a production payment on a published listing (BMC-24), then the listing's ENS `url` record.

**Kunal**, 2026-12-05 15:14 UTC:

> **The production proof for the "Done when" items is in (Dec 5, through BMC-24).**
>
> 1. **A listing is published** with ENS price and payout: `x402-hedera-blocky402.kunal.buymychat.eth` (231 nodes), with `eth.buymychat.price` 0.01, `pack_price` 0.25 and `hedera_account` `0.0.11712677`.
> 2. **The BMC-11 buyer paid `/ask` on production and got a cited answer.** `0.0.11712777` paid 0.22601595 HBAR through x402. Blocky402 settled it, and the HBAR went to the ENS payTo: https://hashscan.io/testnet/transaction/0.0.7162784@1796483605.762414824. The answer cited 4 nodes. (An earlier payment, https://hashscan.io/testnet/transaction/0.0.7162784@1796481589.669566554, settled too, but its answer missed the nodes; that was fixed in BMC-71, PR #23.) Both are team test buys, not outside revenue.
> 3. **The listing's `url` record** is `https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth`: https://sepolia.etherscan.io/tx/0xcf99a5d627336fcacc76ec6b73e4255526d2e3c9baa2b3e858d18f06a0330215
