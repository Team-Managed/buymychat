# BMC-16: ENS subnames and text records for agents and listings

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Face
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-16-ens-subnames-and-text-records-for-agents-and`
- **Linear:** https://linear.app/buymychat/issue/BMC-16/ens-subnames-and-text-records-for-agents-and-listings

ENS is the discovery layer. The ENS prize rejects cosmetic use and hard-coded values.

**Tree**

* `broker.buymychat.eth`
* `kunal.buymychat.eth`, then `<feature>.kunal.buymychat.eth` for each listing
* `teammate.buymychat.eth` for the fork
* `creator-c.buymychat.eth` and `reviewer.buymychat.eth`, both dummy and marked synthetic

**Records**

* ENSIP-26 agent text records: summary, `/ask` URL, price, tags, `synthetic` flag.
* ENSIP-31 payment preferences: Hedera account and token.
* ENSIP-25: link to the agent's ERC-8004 registry entry.
* ENSIP-28: accounts each agent operates, with signed consent.

**Done when** every name resolves on Sepolia, and each knowledge agent can update only its own records through Enhanced Access Control.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.8 (records) and 5 (ENS rules).

**Where:** `packages/agents/src/ens.ts`. These are shared helpers that the web app and the MCP import too: `readListing(name)`, `listListings()`, `publishListing(feature)` and `setRecord(name, key, value)`.

**Library:** viem with the `sepolia` chain, which ships the ENS contract addresses.

**Subnames:** how to create them depends on what Sepolia runs, either NameWrapper today or the ENSv2 registry. [BMC-18](BMC-18.md) confirms which. Until then, start with whatever registers and resolves.

**Enhanced Access Control:** give each knowledge agent's key the right to edit only its own subtree's records. If EAC isn't available on Sepolia yet, say so here, fall back to setting records with the owner key, and mention it honestly in the README.

**Synthetic:** the `creator-c` and `reviewer` names must have `eth.buymychat.synthetic = true`.

**Check:** every name resolves, and `listListings()` returns them live.

</details>

### Commit plan

1. `BMC-16: add ENS read helpers`
2. `BMC-16: create subnames under buymychat.eth`
3. `BMC-16: add setRecord and publishListing`
4. `BMC-16: seed agent and synthetic names`
5. `BMC-16: delegate record edits with Enhanced Access Control`

## Comments

**Tyra**, 2026-12-04 13:11 UTC:

> **What was implemented:**
> - Added Sepolia ENSv2 read/write/publish/seeding/EAC helpers in `packages/agents/src/ens.ts` (`readListing`, `listListings`, `createSubname`, `setRecord`, `publishListing`, `seedBuymychatEnsTree`, `delegateSubtreeAccess`, `verifySubtreePermissions`) plus CLI `packages/agents/src/seed-ens.ts`; verified `pnpm --filter @buymychat/agents typecheck`, `build`, `14/14` unit tests (`tests/ens.test.ts` + `tests/answer.test.ts`), `42/42` `@buymychat/vault` tests, live Sepolia tree seed (23 txs, idempotent `0` on re-run), and live EAC subtree pass/revert checks.
>
> **Additional / changed from the issue:**
> - Used Sepolia ENSv2 `VerifiableFactory` / `UserRegistry` / per-agent `PermissionedResolver` proxies (`grantSetterRoles` + `grantRootRoles` because `grantRoles` reverts on `PermissionedResolver`), seeded `broker`/`tyra`/`kunal`/`minal`/`reviewer` (`reviewer` flagged `eth.buymychat.synthetic=true`) with approved vault feature `a5be3ce3ecb5`, and chunked `eth_getLogs` (`4_000` blocks) with RPC propagation retries.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - PR #7: https://github.com/Team-Managed/buymychat/pull/7 (`tyra/bmc-16-ens-subnames-and-text-records-for-agents-and` -> `main`, stacked on `tyra/bmc-11-send-one-x402-payment-through-blocky402-on`)
> - Commits: `7b842e3` (add ENS read helpers), `51eaa56` (create subnames under buymychat.eth), `1f57e5f` (add setRecord and publishListing), `72ed40b` (seed agent and synthetic names), `ce30ae8` (delegate record edits with Enhanced Access Control)

**Kunal**, 2026-12-04 18:37 UTC:

> **Dec 5 update (cloud store: BMC-47 and BMC-48).** ENS records are now written with the creator's key during the creator's publish step (BMC-47), never by the hosted API. Per-subtree Enhanced Access Control should therefore be delegated to each creator's EVM key.
>
> BMC-47 also uses `verifySubtreePermissions` to authenticate `POST /api/publish`: the server checks that the signer holds rights on `<creator>.buymychat.eth`.

**Kunal**, 2026-12-04 18:58 UTC:

> **What to update before merging PR #7 (Dec 5 architecture decisions)**
>
> 1. **Merge `main` into the branch.** It conflicts after PR #1 and PR #2. Remove the leftover Anthropic code: `anthropic.ts`, the Claude constants, `SYNTHESIS_MODEL`, and `ANTHROPIC_API_KEY`.
> 2. **Point listing URLs at the hosted API.** Each listing's ENS `url` record becomes `https://<host>/api/l/<name>`, and the broker's becomes `https://<host>/api/broker`. BMC-48 sets them once after deploying. The seed defaults (for example `https://minal.buymychat.eth`) are placeholders until then.
> 3. **Delegate Enhanced Access Control to creators.** Each creator's subtree rights go to that creator's EVM key, because creators write their own ENS records when they publish (BMC-47).
> 4. **Check `minal.buymychat.eth`.** It's seeded with `synthetic: false`, and no doc mentions Minal. If Minal isn't a real team member, mark it `synthetic: true` (Agent context §4, rule 1).

**Kunal**, 2026-12-04 19:13 UTC:

> **Dec 5 open market: what to add before merging PR #7** (Agent context §6 and §7.8)
>
> 1. Create the project name `buymychat.kunal.buymychat.eth`. Set its `eth.buymychat.members` record to `tyra.buymychat.eth` (members are comma-separated ENS names).
> 2. Add `eth.buymychat.project` to every listing, pointing to its project.
> 3. Name dataset listings `<project label>-data.<owner>`, for example `buymychat-data.kunal.buymychat.eth`.
> 4. Our own names stay under `buymychat.eth`, but no code should assume that other creators' names do.

**Kunal**, 2026-12-05 03:24 UTC:

> **Dec 5: device login depends on the ENS address records** (Agent context §6 and §7.15)
>
> The API accepts a publish or model call when a device the owner approved signs it. The owner is identified by the ETH address record of their ENS name.
>
> - `kunal.buymychat.eth` has **no ETH address record on Sepolia yet**, so Kunal's publishes get a 403. Set it to Kunal's MetaMask address. Kunal sends the address, never a key.
> - Today `buymychat.eth`, `tyra` and `broker` all resolve to the ENS owner key. Each creator's name should resolve to that creator's own MetaMask address.

**Kunal**, 2026-12-05 03:41 UTC:

> Done Dec 5 (Kunal asked): `kunal.buymychat.eth`'s ETH address record now points to Kunal's MetaMask address `0x99230d725DaEFb3571917661755feBB309822ECb`.
>
> * **How:** `setAddress(name, 60, address)` on its PermissionedResolver `0x5dB0675FeD7E8527B859b1386D8f993ac73A0daE`, sent by the ENS owner key, which holds root `ROLE_SET_ADDRESS` there.
> * **Sepolia tx:** `0x9feb308e1e9b1fafb1363c3ea603583cdfe5d1e7f07d4b9297d39d0d7ce44170` (150k gas).
> * **Why:** BMC-47's publish check and BMC-54's device login verify against this record.
> * **Note:** `tyra.buymychat.eth` and `broker.buymychat.eth` still resolve to the ENS owner key's address (`0x64a5…3c5b`). Point them at their owners' wallets when those exist. The ENS owner key has about 0.007 Sepolia ETH left.

**Kunal**, 2026-12-05 07:11 UTC:

> ENS check on Sepolia (Dec 5, read-only, through viem's Universal Resolver, the same lookup our API uses):
>
> * `kunal.buymychat.eth` → `0x99230d725DaEFb3571917661755feBB309822ECb`, Kunal's MetaMask. Already set, nothing to do. The PR #12 testnet run published through it.
> * `tyra.buymychat.eth` → `0x64a5e52b3e0412f5A094a1A810f83491fC743c5b`, the shared team wallet that also owns `buymychat.eth` and every subname.
> * `broker.buymychat.eth` → the shared team wallet too.
>
> Our API trusts whatever this record names. So Tyra's publishes and device approvals currently need a signature from the shared team wallet. Suggestion: point `tyra.buymychat.eth` at Tyra's own MetaMask, and keep the team wallet for admin work only (names, resolvers, records).

**Kunal**, 2026-12-05 14:27 UTC:

> **PR #7 rebuilt on `main` and reviewed (Kunal's review session, Claude Code, Dec 5)**
>
> * **Rebuilt:** with Kunal's approval, only Tyra's five BMC-16 commits moved onto `origin/main`: `002a1cf`, `1c98c79`, `f88cd51`, `a240d3d`, `afb415e`, with her still the author. The branch was force-pushed with a lease on `ce30ae8`, which stays recoverable. The old stacked BMC-11 to BMC-14 commits, including all the Anthropic code, are gone from the PR. It now touches only `packages/agents` (4 files).
> * **Fixes on top:**
>   * `c703532`: builds on main. The slug helper now lives in `ens.ts`, and `ens.ts` is no longer re-exported from the agents index, because its `listListings` clashed with the store's.
>   * `d0844f0`: `minal` is seeded as synthetic.
>   * `b095516`: `url` records point at the hosted app: `/api/l/<name>`, `/api/broker` and `/a/<name>`. Before, they pointed at hosts like `https://kunal.buymychat.eth`, and the broker had a fake `/mcp` endpoint. A test pins this.
> * **Checks:** agents typecheck passes, and the tests pass 57/57. Vercel is green.
> * **No `TEAM_ACCOUNT_IDS`** anywhere in the PR.
>
> **Live Sepolia (read-only check):** `broker`, `kunal`, `tyra`, `minal` and `reviewer` still carry the placeholder URLs. `minal` still says `synthetic=false`, and `broker` still advertises `agent-endpoint[mcp] = https://broker.buymychat.eth/mcp`. Re-running `seed:ens` with these fixes, plus clearing the MCP record, corrects them. That needs the ENS owner key, so it waits for Kunal.
>
> **Left for BMC-60:**
> * signing with the creator's wallet instead of the team key
> * `eth.buymychat.project` on listings
> * one shared set of record keys (`paid.ts` and `ens.ts` both define them)
> * dropping the log-scan `listListings` and the `eth.buymychat.listings` parent index, since the store is the index (open market)
