# BMC-56: Hedera Agent Accounts: request access, then replace pockets with them

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money, Stretch
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-56-hedera-agent-accounts-request-access-then`
- **Linear:** https://linear.app/buymychat/issue/BMC-56/hedera-agent-accounts-request-access-then-replace-pockets-with-them

Hedera Agent Accounts are exactly the product our pockets ([BMC-53](BMC-53.md)) imitate: a spending account funded from the user's own wallet, with a total limit, daily cap, per-payment cap and recipient allowlist enforced by a smart contract, revocable from the wallet, and the agent never sees the owner's key. They're on partner testnet now; public testnet is planned for Q1 2027 and mainnet for Q2 2027 (Hedera blog, Oct 8 2026).

**Done when**

* Kunal has sent the access request below.
* If access is granted: one device's pocket is replaced by an Agent Account that pays an x402 call through Blocky402's `transferExecutor` method, with the transaction linked here. Clients don't change, because they only talk to our API and the pocket package.

**Access request (draft, sent by Kunal from his email to [[email removed]](<mailto:[email removed]>) or through [hedera.com/agent-accounts](<http://hedera.com/agent-accounts>) early access):**

> Subject: Early access to Hedera Agent Accounts for BuyMyChat (ETHGlobal Agentic Markets)
>
> We're building BuyMyChat for ETHGlobal Agentic Markets: an open marketplace where AI agents buy slices of other developers' AI build history (cited answers, feature packs, training data), paid per call with x402 on Hedera through Blocky402 and found through ENS.
>
> Our buyers are AI agents running in a CLI or an MCP client, so we need what Agent Accounts promise: a spending account funded from the user's own wallet, with on-chain limits and a merchant allowlist, so no agent ever holds the user's main key.
>
> Today we use native allowances. Each device gets a small Hedera account funded from MetaMask, a refill allowance capped by the ledger, and a recovery allowance back to the owner. We verified on testnet that this pays through Blocky402's `cryptoTransfer` method. Blocky402 already accepts `transferExecutor` payments on testnet, and we'd like to move our pockets to Agent Accounts through that path.
>
> Could we join the partner testnet? Specifically: (1) creating Agent Accounts on testnet, and the executor contract and authorization format for x402 `transferExecutor` payments; (2) the SDK, REST or MCP interface agents use to request spends; (3) whether one owner can run several Agent Accounts (one per device or agent) from one wallet.
>
> Repo: [https://github.com/Team-Managed/buymychat](<https://github.com/Team-Managed/buymychat>) · Live API: [https://buymychat.vercel.app](<https://buymychat.vercel.app>)

<details>
<summary>Agent notes</summary>


**What's already in place (checked Dec 5):**

* `@x402/hedera` 2.33.0 supports two payment methods: `cryptoTransfer` (default) and `transferExecutor`. A `transferExecutor` payload is `{ payer, executor, authorization }`: the executor is a contract that debits `payer` when the opaque `authorization` checks out. The facilitator calls it with selector `0xea8f19fd`. Client signers implement `createTransferExecutorAuthorization(requirements)`.
* Blocky402 testnet `/supported` lists `assetTransferMethods: ["cryptoTransfer", "transferExecutor"]` and four executors: `0.0.11141171`, `0.0.11223704`, `0.0.11426068` and `0.0.11712913`. The mirror node memo on `0.0.11223704` reads "HAA user-interviews operator", which looks like Hedera Agent Accounts.
* The authorization format and how to get an account are not public. That's what the request asks for.

</details>

## Comments

**Kunal**, 2026-12-05 05:17 UTC:

> Access request sent Dec 5 by Kunal, as a short email to [email removed] and a post in the Hedera partner channel on the ETHGlobal Discord. We asked three things:
> 1. How to create Agent Accounts on testnet, and the executor contract and authorization format for x402 `transferExecutor`.
> 2. The SDK, REST or MCP interface agents use to request spends.
> 3. Whether one owner wallet can run several Agent Accounts.
>
> Until access arrives, this stays as notes in the BMC-53/54/55 PR. Pockets (BMC-53) remain the payment path.

**Kunal**, 2026-12-05 06:49 UTC:

> PR #12 (https://github.com/Team-Managed/buymychat/pull/12) carries BMC-56's notes only: the access request went out and nothing is built yet. This stays In Progress until Hedera grants Agent Accounts access. Then one device's pocket gets replaced through x402 `transferExecutor`, in a new PR.
