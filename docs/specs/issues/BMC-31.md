# BMC-31: Review Panel with labeled demo personas

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money, Stretch
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-31-review-panel-with-labeled-demo-personas`
- **Linear:** https://linear.app/buymychat/issue/BMC-31/review-panel-with-labeled-demo-personas

"Critique my design": the broker buys an Ask from two or three persona listings at once and merges what they say. It reuses Ask, so it's a few hours of work once Ask works.

This is a "could". It depends on [BMC-27](BMC-27.md)'s persona listings, which don't exist yet. What the demo video shows freezes at 13:00 IST (E1): if the panel isn't live by then, it doesn't ship and the video leaves it out.

**ENS names:** no persona names are left on ENS ([BMC-75](BMC-75.md) and the Dec 5 cleanup removed `reviewer` and `minal`). Each persona needs a new seller name: a `<label>.buymychat.eth` subname like every other seller's (F1, [BMC-59](BMC-59.md)), with its ETH address locked to the wallet that claims it. Sales pay that address (F2). Each new name and listing is an on-chain write that needs Kunal's OK, with `ask_price` (never `price`) and `synthetic` set to true.

**Done when**

* `run_panel` in the buyer MCP ([BMC-23](BMC-23.md)) sends a spec to the broker, and the broker pays each persona listing's Ask through x402 in parallel.
* The answer shows each persona's critique separately, then a merged summary.
* Every persona is labeled as a demo persona in the answer, the UI and its ENS records. They are dummy graphs, not real experts.

<details>
<summary>Agent notes</summary>


**Where:** the broker's `POST /api/broker/panel` in `apps/web` (Agent context sections 7.4 and 7.5, [BMC-48](BMC-48.md)), and the MCP's `run_panel`.

**Flow:**

1. Take a spec.
2. Pick 2 or 3 persona listings, the synthetic ones from [BMC-27](BMC-27.md).
3. Pay each persona listing's `/api/l/<name>/ask` in parallel (`Promise.all`), with the spec as the question.
4. Merge the critiques into a summary with the OpenAI model from Agent context §7.11. The product makes no Anthropic API calls.

Every review carries `synthetic: true`. The broker paying our own persona listings is our money moving between our accounts, never revenue (D14, E3).

**Label:** the UI and the MCP output both say "demo persona". Never present these as real experts.

**Time box:** 3 hours on Sunday morning. Cut it if the README or any "must" ticket is behind.

</details>

## Commit plan

1. `BMC-31: add panel route to the broker`
2. `BMC-31: pay persona listings in parallel`
3. `BMC-31: merge critiques and label demo personas`
4. `BMC-31: add run_panel tool to the MCP`

## Comments

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: persona agents are now persona listings, it stays a "could" that depends on BMC-27 (now marked as blocking it), new persona names need Kunal's OK and `ask_price`, and the lineage reference is gone. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. Each persona's seller name is a `<label>.buymychat.eth` subname (BMC-59) with its ETH address locked to the claiming wallet, and sales pay that address.
