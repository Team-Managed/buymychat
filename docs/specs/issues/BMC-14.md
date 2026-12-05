# BMC-14: Knowledge agent: /ask and /pack behind x402

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Money
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-14-knowledge-agent-ask-and-pack-behind-x402`
- **Linear:** https://linear.app/buymychat/issue/BMC-14/knowledge-agent-ask-and-pack-behind-x402

One knowledge agent per creator. It runs on the creator's laptop behind a Cloudflare quick tunnel.

**Done when**

* `POST /ask` takes a question and a listing, answers only from approved nodes in that feature, and cites node IDs. Raw transcripts never leave the machine.
* `GET /pack/:listing` returns the feature's subgraph plus condensed, redacted excerpts.
* Both routes return 402 until paid through Blocky402, and pay out to the creator's Hedera account.
* Each listing's price comes from its ENS record, not from code.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.4 (API), 7.8 (ENS records) and 7.9 (royalty).

**Where:** `packages/agents/src/knowledge/server.ts`. Reuse the x402 setup from the [BMC-11](BMC-11.md) spike.

**Retrieval for /ask:** run an FTS5 search over the `approved` nodes in the listing's feature and take the top 12 or so, with their provenance quotes. Send them to `claude-sonnet-5-5` with instructions to answer only from them and to cite `[node:<id>]`. Return `tokens` from the API usage.

**Price:** read `eth.buymychat.price` from the listing's ENS name on Sepolia with viem's `getEnsText`, cached for 60 seconds. Never hard-code it; the ENS prize rules out hard-coded values.

**Exposure:** run behind `cloudflared tunnel --url http://localhost:<port>`. A quick-tunnel URL changes every time it restarts, so update the listing's `url` record when it does, using the [BMC-16](BMC-16.md) helper. If someone has a Cloudflare account, a named tunnel avoids this.

**Payout:** goes to `CREATOR_ACCOUNT_ID`. [BMC-30](BMC-30.md) adds the royalty split, so leave a clear hook for it.

</details>

**Update (Dec 3):** add a free `GET /preview/:featureId` route that returns titles only, for approved nodes. The listing page ([BMC-39](BMC-39.md)) uses it. See Agent context section 7.13.

### Commit plan

1. `BMC-14: add knowledge agent server with health and listings routes`
2. `BMC-14: add free preview route`
3. `BMC-14: answer questions from approved nodes with citations`
4. `BMC-14: put ask and pack behind x402`
5. `BMC-14: read prices from ENS`
6. `BMC-14: add tunnel script`

## Comments

**Tyra**, 2026-12-04 14:41 UTC:

> **What was implemented:**
> - Added the single package-root Hono knowledge server (`packages/agents/server.ts`, `packages/agents/src/env.ts`) with `/health`, `/listings`, free `/preview/:featureId`, ENS-priced Blocky402 x402 `/ask` and `/pack`, plus tunnel/ENS URL update scripts (`scripts/start-knowledge-tunnel.ps1`, `packages/agents/src/knowledge/update-listing-url.ts`); `pnpm --filter @buymychat/agents typecheck`, `build`, and `23/23` unit tests pass, and Tyra verified public tunnel `/health`, `/listings`, `/preview`, and `402` challenges without paying.
>
> **Additional / changed from the issue:**
> - Consolidated the `BMC-11` spike HTTP server into `packages/agents/server.ts`, resolved relative `KNOWLEDGE_GRAPH_DB_PATH` from repo root after `packages/agents` CWD opened an empty DB, combined steps 3–5 into `b487425` (testing `402` challenges because no-self-purchase rules bar buying from ourselves), and split tunnel + notes into `f97968e`.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - PR #8: https://github.com/Team-Managed/buymychat/pull/8 (`tyra/bmc-14-knowledge-agent-ask-and-pack-behind-x402` -> `main`, stacked on `tyra/bmc-16-ens-subnames-and-text-records-for-agents-and`)
> - Commits: `2ecd3ee` (server health/listings), `e9b3c84` (free preview), `b487425` (ENS-priced x402 routes), `f97968e` (tunnel and testing notes)

**Kunal**, 2026-12-04 16:57 UTC:

> **Contract change from BMC-10, affecting PR #8**
>
> - `/ask` answers use `SYNTHESIS_MODEL` (`claude-sonnet-5-5`) and `ANTHROPIC_API_KEY`. That constant is gone from `packages/vault/src/constants.ts`, because the product makes no Anthropic API calls (Agent context 7.10 and 7.11).
> - The answer model is still open: `gpt-6-luna` ($0.10 / $0.50 per 1M tokens) or `gpt-6.1-terra` ($1 / $5). Decide it here together with BMC-15 and BMC-25, so the knowledge agent and the broker share one constant. Use `OPENAI_API_KEY`.
> - PR #8 is the top of the PR #2 stack, built on BMC-10's old head `fabc4cb`, so it needs a rebase onto `62ecd92`. The BMC-12 comment has the expected conflicts and the OpenAI request shape.

**Kunal**, 2026-12-04 18:37 UTC:

> **Dec 5 update (cloud store: BMC-47 and BMC-48).** Merge PR #8 as it is.
>
> BMC-48 mounts this server's routes in `apps/web` under `/api` on Vercel. There, the server:
> - reads the Neon store instead of `KNOWLEDGE_GRAPH_DB_PATH`
> - takes payTo from each listing's ENS records instead of `CREATOR_ACCOUNT_ID`
>
> The tunnel script stays as a local dev option; it's no longer in the demo path. See Agent context §6 and §7.4.

**Kunal**, 2026-12-04 18:58 UTC:

> **What to update before merging PR #8 (Dec 5 architecture decisions)**
>
> 1. **Merge `main` into the branch.** It conflicts after PR #1 and PR #2. Remove the leftover Anthropic code: `packages/vault/src/anthropic.ts`, the Claude constants, and `ANTHROPIC_API_KEY` in `.env.example`.
> 2. **Switch `/ask` to OpenAI.** `packages/agents/server.ts` line 364 reads `ANTHROPIC_API_KEY` for `/ask` synthesis. Switch it to `OPENAI_API_KEY` and the §7.11 OpenAI model, and change `SYNTHESIS_MODEL` in `packages/agents/src/constants.ts` to match.
> 3. **Everything else is BMC-48's job.** That covers mounting under `/api` on Vercel, reading from Neon, and taking payTo from ENS. The tunnel script and `update-listing-url.ts` stay as local or admin tools.

**Kunal**, 2026-12-05 13:37 UTC:

> Done through PR #15 (BMC-48, merged Dec 5). The knowledge agent's `/ask` and `/pack` are hosted routes in `apps/web` behind x402, with the price from ENS and the payout to the listing's `eth.buymychat.hedera_account`. PR #15 reused this issue's x402 and answer code from PR #8 and credits Tyra in its AI-usage section. PR #8 is closed, since the laptop server and tunnel aren't needed with hosting. Its branch stays for reference.
