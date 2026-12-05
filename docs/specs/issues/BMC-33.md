# BMC-33: Switch to mainnet if testnet revenue is flowing

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money, Stretch
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-33-switch-to-mainnet-if-testnet-revenue-is-flowing`
- **Linear:** https://linear.app/buymychat/issue/BMC-33/switch-to-mainnet-if-testnet-revenue-is-flowing

Mainnet revenue, however small, earns extra points with Hedera. Mainnet ENS names earn extra points with ENS.

**Done when** we decide on Sunday morning:

* If outside teams are already paying on testnet, move the broker and one listing to Hedera mainnet with tiny prices, and note the mainnet ledger topic. Our own test buys don't count as outside teams paying. The switch merges by 17:00 IST (E1), or it doesn't ship.
* If not, stay on testnet and write down why in this issue.

Use only small amounts the team agrees to, and keep mainnet keys out of the repo.

<details>
<summary>Agent notes</summary>


**Where it stands:** as of [BMC-24](BMC-24.md)'s last update (Dec 5), the only payments are our own two test buys from `0.0.11712777`.

**Decide:** on Sun Dec 6 morning, based on the [BMC-24](BMC-24.md) ledger.

**If yes:**

* Use a separate `.env.mainnet`, which is gitignored.
* Create a new broker account holding a small balance the team agrees on. When our broker buys from our own listings, that's our money moving between our accounts, not revenue. Label it as ours wherever revenue is shown (D14, E3).
* Create a mainnet ledger topic.
* List one listing at the minimum `ask_price`.
* Keep testnet running for the demo.

**ENS on mainnet** is a separate decision. Only buy `buymychat.eth` on mainnet if the team agrees on the cost; [BMC-8](BMC-8.md) notes the price.

**Never** commit mainnet keys, or move more than the agreed amount.

</details>

## Commit plan

None if we stay on testnet: write the reason here. If we switch: `BMC-33: document the mainnet listing and ledger topic in the README`.

## Comments

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: our own test buys and our broker's purchases from our own listings never count as revenue, the price is `ask_price`, and a switch merges by 17:00 IST or doesn't ship. Older comments are folded in; where they disagree, the description wins.
