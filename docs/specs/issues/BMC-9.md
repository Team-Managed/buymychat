# BMC-9: Create Hedera testnet accounts

- **Status:** Done (completed 2026-12-04)
- **Milestone:** Day 0 · Thu Dec 3: Setup
- **Labels:** Money
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-9-create-hedera-testnet-accounts`
- **Linear:** https://linear.app/buymychat/issue/BMC-9/create-hedera-testnet-accounts

Each agent needs its own Hedera account. The Hedera prize requires the broker to have one.

**Done when** these testnet accounts exist and are funded from the faucet:

* broker
* creator A, creator B, creator C (C is the dummy creator)
* test buyer

Account IDs go in `.env.example` as variable names only. Private keys go in each person's local `.env`, never in the repo.

<details>
<summary>Agent notes</summary>


**Accounts:**

* broker
* creator A, Kunal's knowledge agent
* creator B, for Tyra's fork
* creator C, the dummy creator
* test buyer

Write each account ID in a comment here. Account IDs are public; keys are not.

**How:** the Hedera developer portal creates funded testnet accounts. Prefer ECDSA (secp256k1) keys, so the same account also works with EVM tools. [BUY-11](https://linear.app/buymychat/issue/BUY-11/send-one-x402-payment-through-blocky402-on-hedera-testnet) confirms what Blocky402 needs.

**Gotcha with USDC:** if we settle in USDC (an HTS token), each receiving account must be associated with the token first, unless it has automatic association slots. Otherwise transfers fail with `TOKEN_NOT_ASSOCIATED_TO_ACCOUNT`. Get testnet USDC from Circle's faucet, and check the token ID on HashScan.

**Env:**

* Fill in `BROKER_*`, `CREATOR_*` and `BUYER_*` in each person's local `.env`.
* Add `TEAM_ACCOUNT_IDS` (comma-separated) to `.env.example`. [BUY-24](https://linear.app/buymychat/issue/BUY-24/publish-the-first-listing-and-recruit-other-teams) and [BUY-20](https://linear.app/buymychat/issue/BUY-20/hcs-ledger-topic-for-every-earn-and-spend) use it to separate outside revenue from team payments.

</details>

## Comments

**Tyra**, 2026-12-04 10:38 UTC:

> **Hedera testnet accounts created (ECDSA, funded):**
> - **Broker:** `0.0.11702582` (1,000 HBAR) — https://hashscan.io/testnet/account/0.0.11702582
> - **Creator A:** `0.0.11712677` (1,000 HBAR) — https://hashscan.io/testnet/account/0.0.11712677
> - **Creator B:** `0.0.11712777` (1,000 HBAR) — https://hashscan.io/testnet/account/0.0.11712777
> - **Test Buyer:** `0.0.11712971` (1,000 HBAR) — https://hashscan.io/testnet/account/0.0.11712971
> - **Creator C (synthetic):** `0.0.11725802` (20 HBAR) — https://hashscan.io/testnet/account/0.0.11725802
>
> **Notes:**
> - Private keys stored locally in `.env` only; `TEAM_ACCOUNT_IDS=0.0.11702582,0.0.11712677,0.0.11712777,0.0.11712971,0.0.11725802`.
> - No separate PR for `BMC-9`; the `TEAM_ACCOUNT_IDS=` addition to `.env.example` will be committed and PR'd in `BMC-11`.
