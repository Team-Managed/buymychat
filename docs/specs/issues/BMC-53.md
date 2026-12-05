# BMC-53: Pocket wallets: one small Hedera account per device, funded from MetaMask

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-53-pocket-wallets-one-small-hedera-account-per`
- **Linear:** https://linear.app/buymychat/issue/BMC-53/pocket-wallets-one-small-hedera-account-per-device-funded-from

People use BuyMyChat from the web, the CLI and MCP clients, and their agents pay per call. No agent should hold the owner's wallet key, and paying shouldn't need a popup each time. Decided Dec 5 (Kunal): each device gets a small "pocket" account that the owner funds and can always take back. We hold no money and no keys.

**What the user sees**

* Connect a device once and approve one MetaMask popup that funds it.
* The device then pays for itself within the money it holds, plus an optional refill budget.
* "Remove device" on the web stops it and returns what's left.

**What it does**

* Each device (CLI, MCP client) creates its own key, stored outside the repo in `~/.config/buymychat/` with mode 600.
* The owner sends HBAR from MetaMask to the device's EVM address, and Hedera creates the pocket account automatically.
* The device's first transaction grants the owner a recovery allowance over the pocket, so the owner can always pull funds back, even if the device key is lost.
* Optional refill budget: the owner approves an HBAR allowance from MetaMask (HIP-906 `hbarApprove`), and the device tops itself up within it. The ledger enforces the cap.
* Payments are standard x402 `cryptoTransfer` from the pocket, signed by the device key, through Blocky402. Blocky402 pays the network fee.
* Remove device: revoke the budget and sweep the pocket using the recovery allowance.
* No wallet key in any `.env` on a buyer's or creator's laptop. `BUYER_PRIVATE_KEY` goes away from the buyer path (see [BMC-23](BMC-23.md)).

**Done when**

* On testnet, a CLI device gets its pocket from a MetaMask funding, pays one x402 call through Blocky402, refills within a budget, and is removed with its funds returned to the owner.
* Each step has a HashScan link in this issue.
* `.env.example` holds no wallet keys for creator or buyer laptops.

<details>
<summary>Agent notes</summary>


**Verified on Hedera testnet, Dec 5** (team test accounts; spike scripts were throwaway and live only in the session scratchpad):

* A pocket keyed "device key OR owner key" works natively. Owner allowance 1 HBAR, refill 0.5 inside the cap: OK. Pull past the cap: `AMOUNT_EXCEEDS_ALLOWANCE`. Device moving owner funds directly: `INVALID_SIGNATURE`. Revoke, then refill: `SPENDER_DOES_NOT_HAVE_ALLOWANCE`. Owner sweeps and closes with its key alone: OK.
* x402 from the pocket, signed by the device key alone, settled through Blocky402. Mirror: [https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.7162784-1796414331-822692899](<https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.7162784-1796414331-822692899>) (pocket −0.01, creator +0.01, fee paid by 0.0.7162784).
* MetaMask path, sent as plain EVM transactions over `https://testnet.hashio.io/api` (chain 296):
  * Sending HBAR to a new device address auto-creates the pocket: OK.
  * `hbarApprove` to set and revoke the budget, called on the owner's own address: OK.
  * Sweeping a "device OR owner key" pocket from EVM: fails (`SPENDER_DOES_NOT_HAVE_ALLOWANCE`). The EVM side can't use key lists. Sweeping with the recovery allowance (`cryptoTransfer` on `0x…0167` with `isApproval: true`): OK.
  * Lost device key: the owner recovered 1.92 HBAR using only the recovery allowance.
* MetaMask's own popups are still to be confirmed by Kunal on the local test page.

**Gotchas**

* The first allowance costs about $0.05 (about 1.1 testnet HBAR at today's rate). Fund new pockets with at least 2 HBAR.
* Use the pocket's EVM alias address for `hbarApprove` and the sweep. The long-zero form makes `hbarApprove` revert.
* Let MetaMask estimate gas. Hedera charges up to 80% of the gas limit even when unused; padded 1M-gas limits cost us about 33 testnet HBAR across the spike.
* After creating a pocket, wait about 10 s before the first x402 payment. Blocky402 looks up the payer's key on the mirror node.
* Grant the recovery allowance as the device's very first transaction. One spike pocket lost its key before that and its \~1 testnet HBAR is stranded.
* `@x402/hedera` 2.33.0: `createClientHederaSigner(accountId, privateKey, { network: "hedera:testnet" })` (not `"testnet"`).
* MetaMask refuses `hbarApprove` sent to the owner's own address ("External transactions to internal accounts cannot include data"). Use Hedera's account service system contract instead: `hbarApprove(address owner, address spender, int256 amount)` on `0x000000000000000000000000000000000000016a`, selector `0xa0918464`. Verified on testnet Dec 5: allowance set, then revoked. The estimated gas is about 771k (about $0.07 per budget change). Calling the facade on the owner's long-zero address does nothing: the transaction succeeds but no allowance is set.

**Where:** a small Node package (suggested `packages/wallet`) shared by the vault CLI and the buyer MCP: key store, pocket status from the mirror node, recovery allowance, refill, and an x402 signer. The browser side (fund, budget, sweep) belongs to [BMC-43](BMC-43.md)'s wallet page.

**Env cleanup in this issue:** drop `GOOGLE_API_KEY`, `GOOGLE_MODEL`, `CREATOR_PRIVATE_KEY` and `CREATOR_ACCOUNT_ID` (payouts come from ENS), and `KNOWLEDGE_AGENT_ENS` and `KNOWLEDGE_GRAPH_DB_PATH` once PR [BMC-14: Knowledge agent server with free preview, ENS pricing, and x402-gated /ask and /pack](https://linear.app/buymychat/review/bmc-14-knowledge-agent-server-with-free-preview-ens-pricing-and-x402-ec8f86abdda2) is reworked. Regroup `.env.example` by where each variable lives: creator laptop, buyer machine, Vercel, admin laptop.

**Later:** swap pockets for Hedera Agent Accounts through x402 `transferExecutor` (separate issue).

</details>

### Commit plan

1. `BMC-53: add device key store outside the repo`
2. `BMC-53: create and read pockets, grant the owner a recovery allowance`
3. `BMC-53: refill from the owner's budget`
4. `BMC-53: pay x402 from the pocket through Blocky402`
5. `BMC-53: remove a device: revoke budget and sweep`
6. `BMC-53: test pocket limits against a stubbed ledger`
7. `BMC-53: drop unused env vars and regroup .env.example`

## Comments

**Kunal**, 2026-12-05 03:30 UTC:

> MetaMask popup test, Dec 5: all 13 steps passed with Kunal's own MetaMask on Hedera testnet, run on a local test page.
>
> | Step | Result |
> | --- | --- |
> | Connect and switch to Hedera testnet (chain 296) | OK |
> | Device key created; MetaMask funds it with 3 HBAR, which auto-creates pocket `0.0.11738905` | OK, fee 1.21 HBAR (account creation) |
> | Device grants the owner a recovery allowance | OK |
> | Device pays 0.01 HBAR by x402 through Blocky402 | Settled, `0.0.7162784@1796441105.067844172` |
> | MetaMask sets a 0.5 HBAR budget, `hbarApprove` on `0x…016a` | OK, fee 1.45 HBAR |
> | Device refills 0.2 HBAR within the budget | OK |
> | MetaMask sweeps 0.5 HBAR out of the pocket (recovery allowance, `0x…0167`) | OK, fee 0.054 HBAR |
> | MetaMask revokes the budget | OK, fee 1.45 HBAR |
> | Device tries to refill again | Refused, `SPENDER_DOES_NOT_HAVE_ALLOWANCE` |
> | MetaMask signs the EIP-712 `AuthorizeDevice` | Signature valid on the server |
> | Device closes the pocket | OK, 1.398 HBAR back to the owner |
>
> Owner ledger balance: 10 → 4.539 HBAR, reconciled step by step.
>
> **Findings for the wallet code (BMC-43, BMC-53, BMC-54)**
>
> 1. **Connect after switching networks.** MetaMask authorizes a site per network. If the page connects first and then switches to Hedera, the first transaction fails with 4100 and no popup. Switch, then `wallet_requestPermissions`, then `eth_requestAccounts`.
> 2. **Budget calls go to `0x…016a`.** MetaMask refuses data sent to the user's own address ("External transactions to internal accounts cannot include data"), so the per-account facade can't be used. Use `hbarApprove(owner, spender, amount)` on the account service system contract.
> 3. **Costs at today's testnet rate (1 HBAR ≈ $0.047):**
>    * adding a device: about $0.06 (pocket creation) plus about $0.05 (recovery allowance, paid by the pocket);
>    * each budget change: about $0.07;
>    * sweep: about $0.003;
>    * x402 payments: free to the payer, because Blocky402 pays the fee.
>
>    Recommendation: make plain top-ups (a MetaMask transfer to the existing pocket) the default, and offer the refill budget as an optional setting, since every budget change costs about $0.07.
> 4. MetaMask's gas estimates matched usage (607k for creation, 727k for each budget change, 27k for the sweep), so nothing was wasted on padded limits.

**Kunal**, 2026-12-05 05:50 UTC:

> Progress (Dec 5). On branch `kunal/bmc-53-pocket-wallets-one-small-hedera-account-per`, stacked on PR #11, all pushed:
>
> - `35fe550` device key store: `~/.config/buymychat/<device>.json`, folder 0700, file 0600; a file other users can read is refused
> - `d57d09f` Hedera and x402 SDKs (generated lockfile). `@hiero-ledger/sdk` is pinned to 2.90.1, the version `@x402/hedera` uses.
> - `e7acde5` pocket status from the mirror node; the recovery allowance is the device's first transaction
> - `2748d67` refill from the owner's budget (`hbarApprove(owner, device, amount)` on `0x…016a`); `vault refill <hbar>`
> - `062dda3` x402 from the pocket: `createPayment()` for BMC-23's MCP (HBAR on `hedera:testnet` only, per-payment cap, balance check); `scripts/pay-testnet.ts` settles through Blocky402 `/verify` and `/settle`
> - `97dcb96` remove a device: `vault logout` closes the pocket back to the owner, revokes the device and sets the key file aside. `sweepCall` (via `0x…0167`) is there for BMC-43's lost-device case.
> - `b0c2283` `.env.example` regrouped by where each variable lives; `CREATOR_ACCOUNT_ID` and `CREATOR_PRIVATE_KEY` dropped
>
> **Commit plan change:** commit 6 ("test pocket limits against a stubbed ledger") is folded into each step. Every step has stub-ledger tests: refill over budget, no budget, other assets, price above the cap, low balance, and pockets already closed.
>
> **Next:** the live testnet run with Kunal's MetaMask (login, fund, budget, x402, refill, logout), with HashScan links posted here.

**Kunal**, 2026-12-05 06:47 UTC:

> **Live testnet run, Dec 5, with Kunal's MetaMask.** The CLI device went through every step against a local API:
>
> | Step | HashScan |
> | --- | --- |
> | MetaMask funds the device with 2 HBAR, which creates pocket `0.0.11741196` | [tx 0x7f033ef7…](https://hashscan.io/testnet/tx/0x7f033ef77764d142bd9604fc204cc316d2c1f9d9b5fa12f45320861085065cce) · [pocket](https://hashscan.io/testnet/account/0.0.11741196) |
> | The device's first transaction: recovery allowance to the owner | [0.0.11741196@1796453071.817878434](https://hashscan.io/testnet/transaction/0.0.11741196@1796453071.817878434) |
> | The device pays 0.01 HBAR by x402 through Blocky402, which pays the fee (`scripts/pay-testnet.ts`, payTo the team test creator account) | [0.0.7162784@1796453156.019720141](https://hashscan.io/testnet/transaction/0.0.7162784@1796453156.019720141) |
> | `vault logout`: the pocket closes and the owner receives 0.7578 HBAR (the pocket's 0.8698 minus the 0.1120 HBAR deletion fee) | [0.0.11741196@1796453195.943247991](https://hashscan.io/testnet/transaction/0.0.11741196@1796453195.943247991) |
>
> **Corrected:** the first version of this comment said 0.8698 HBAR came back. That figure was the pocket's balance before the fee. Commit `b1ae70d` makes logout report the owner's actual credit, read from the mirror node.
>
> **Refill wasn't run live.** After funding, the owner had about 1.4 HBAR, and setting a budget costs about 1.5 HBAR. The refill pre-checks are covered by stub tests, and the spike verified refill on testnet this morning.
>
> **New gotcha.** With 4.5 HBAR in the wallet, MetaMask's send failed with "RPC 0x128 Custom eth_sendRawTransaction: RPC endpoint returned HTTP client error".
> - The Hashio relay answers HTTP 400 to every precheck failure, and MetaMask drops the reason.
> - Probes with team accounts showed the relay refusing on balance (value + gas limit × max fee).
> - By default MetaMask offers about twice Hedera's fixed gas price and pads the gas limit, which made that reserve larger.
> - The login page now offers exactly `eth_gasPrice` with no tip, and the relay's own `eth_estimateGas` as the limit (a reserve of about 3.29 HBAR). The page also shows MetaMask's full error.
> - The funding that went through used exactly those parameters. The page's own button failed once with them as well, and I couldn't see the relay's reason, so a transient refusal or a fee change in MetaMask's dialog isn't ruled out.
>
> The fix is in commit `3a248ad`.

**Kunal**, 2026-12-05 06:49 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/12 (against `main`, together with BMC-54, 55 and 56). The last commit, `3a248ad`, is the funding fee fix described above. Moved to In Review.

**Kunal**, 2026-12-05 07:09 UTC:

> Merged to `main` in PR #12, merge commit `f11d35a`. Moved to Done.
