# BMC-11: Send one x402 payment through Blocky402 on Hedera testnet

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 0 · Thu Dec 3: Setup
- **Labels:** Money
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-11-send-one-x402-payment-through-blocky402-on`
- **Linear:** https://linear.app/buymychat/issue/BMC-11/send-one-x402-payment-through-blocky402-on-hedera-testnet

This de-risks the whole payment path before anything else depends on it.

**Done when**

* A tiny server returns HTTP 402 for a test route.
* A client pays through the Blocky402 facilitator and gets the response.
* The payment shows on HashScan.
* We know which token Blocky402 settles in on testnet (HBAR or USDC) and have written it in this issue.

Keep notes on everything that breaks. They become our first listing, "x402 on Hedera with Blocky402: what broke and how we fixed it".

<details>
<summary>Agent notes</summary>


**Why first:** every paid route ([BUY-14](https://linear.app/buymychat/issue/BUY-14/knowledge-agent-ask-and-pack-behind-x402), [BUY-15](https://linear.app/buymychat/issue/BUY-15/broker-agent-find-listings-and-buy-slices), [BUY-23](https://linear.app/buymychat/issue/BUY-23/buyer-mcp-package-with-a-spend-cap) and [BUY-30](https://linear.app/buymychat/issue/BUY-30/lineage-fork-a-pack-and-split-royalties-upstream)) depends on this working.

**Where:** a spike in `packages/agents/spikes/x402-hello/`. Keep it in the repo; it's the reference for [BUY-14](https://linear.app/buymychat/issue/BUY-14/knowledge-agent-ask-and-pack-behind-x402).

**Find these out.** Write each one in a comment here, then copy them into section 8 of the Agent context doc.

* The facilitator URL. It goes in `X402_FACILITATOR_URL`.
* The network identifier string for Hedera testnet in the payment requirements.
* The asset (HBAR, or a USDC token ID) and its decimals.
* Who pays the network fee: the payer or the facilitator.
* Whether the payer needs ECDSA keys.
* Which server middleware and client library Blocky402's examples use (Hono, Express, or a `fetch` wrapper).

**The flow to prove:**

1. The client sends a request and gets a 402 with payment requirements.
2. The client signs a payment and retries with the payment header.
3. The facilitator verifies and settles it, and the server returns 200 with the body.
4. The transaction shows on HashScan.

**Resources:**

* The Blocky402 site.
* The Hedera skills repo, from the "Hedera x Claude Code" workshop on Dec 2.
* BuidlGuidl's talk "402 Reasons Your AI Agent Needs a Wallet" from Dec 3, if a recording exists.

**Listing material:** every error and fix you hit goes into our first listing ([BUY-24](https://linear.app/buymychat/issue/BUY-24/publish-the-first-listing-and-recruit-other-teams)). Comment them here as they happen.

</details>

### Commit plan

1. `BMC-11: add x402 spike server that returns 402`
2. `BMC-11: pay through Blocky402 from a test client`
3. `BMC-11: document findings in the spike README`

## Comments

**Tyra**, 2026-12-04 11:23 UTC:

> **What was implemented:**
> - Added Hono x402 spike server (`packages/agents/spikes/x402-hello/server.ts`, `@x402/hono`, `@x402/hedera/exact/server`) returning `402` on `hedera:testnet` with `0.001` HBAR (`100000` tinybars) and Blocky402 `feePayer`; verified `pnpm -r --if-present build`, `pnpm -r --if-present typecheck`, `42/42` vault tests, and `9/9` agents tests.
> - Added `@x402/fetch` ECDSA test client (`packages/agents/spikes/x402-hello/client.ts`) and settled live testnet tx `0.0.7162784@1796382633.691795945` (`0.0.11712777` -> `0.0.11712677`, HashScan: https://hashscan.io/testnet/transaction/0.0.7162784@1796382633.691795945, Mirror Node `SUCCESS`: https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.7162784-1796382633-691795945).
> - Answered all Agent notes (`X402_FACILITATOR_URL=https://api.testnet.blocky402.com`, `hedera:testnet`, live-settled HBAR `0.0.0` / 8 decimals vs `@x402/hedera` default USDC `0.0.429274` / 6 decimals, fee payer Blocky402 `0.0.7162784`, buyer ECDSA keys) in `packages/agents/spikes/x402-hello/README.md` and Agent context §8.
>
> **Additional / changed from the issue:**
> - Folded `.env.example` `TEAM_ACCOUNT_IDS=` (from BMC-9) plus `X402_FACILITATOR_URL`, added `x402Client.setSpendControls` allowlisting for native HBAR `0.0.0`, trimmed blank `.env` fallbacks (`ENOTFOUND x402.org`), and logged 5 Blocky402 errors/fixes for `BMC-24`.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - PR #6: https://github.com/Team-Managed/buymychat/pull/6 (`tyra/bmc-11-send-one-x402-payment-through-blocky402-on` -> `main`)
> - Commits: `eca6034` (`BMC-11: add x402 spike server that returns 402`), `02113cd` (`BMC-11: pay through Blocky402 from a test client`), `6d7298b` (`BMC-11: document findings in the spike README`)

**Kunal**, 2026-12-04 18:58 UTC:

> **What to update before merging PR #6 (Dec 5 architecture decisions)**
>
> 1. **Merge `main` into the branch.** It conflicts after PR #1 and PR #2.
> 2. **Resolve `.env.example` like this:**
>    - Keep `main`'s `OPENAI_API_KEY` and `OPENAI_MODEL` lines.
>    - Drop `ANTHROPIC_API_KEY`.
>    - Keep this PR's `TEAM_ACCOUNT_IDS` and `X402_FACILITATOR_URL=https://api.testnet.blocky402.com`.
> 3. **Remove the leftover Anthropic code** this branch carries from the old BMC-10/12 code: `packages/vault/src/anthropic.ts`, the Claude constants, and `SYNTHESIS_MODEL = "claude-sonnet-5-5"` in `packages/agents/src/constants.ts`.
> 4. **Nothing else changes.** The x402 findings carry over as they are into the hosted API (BMC-48).

**Kunal**, 2026-12-05 13:37 UTC:

> Done. Tyra's spike (PR #6) proved the first x402 payment through Blocky402 on testnet. Its findings are recorded as the Blocky402 answer in Agent context §8: HBAR asset `0.0.0`, Blocky402 as the fee payer, spend controls, ECDSA keys. Paying now runs through `packages/wallet` (PR #12, live testnet run) and the paid routes (PR #15). PR #6 is closed, and its branch stays, so the client script can be reused for BMC-48's production payment test.
