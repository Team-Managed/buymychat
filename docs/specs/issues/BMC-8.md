# BMC-8: Register buymychat.eth on Sepolia

- **Status:** Done (completed 2026-12-04)
- **Milestone:** Day 0 · Thu Dec 3: Setup
- **Labels:** Face
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-8-register-buymychateth-on-sepolia`
- **Linear:** https://linear.app/buymychat/issue/BMC-8/register-buymychateth-on-sepolia

The parent name for every agent and listing.

**Done when**

* `buymychat.eth` is registered on Sepolia and resolves.
* The owner wallet is a team wallet, not anyone's personal wallet, and its key is in the team password manager.
* We've checked whether `buymychat.eth` is free on mainnet. A mainnet name earns bonus points with ENS.

<details>
<summary>Agent notes</summary>


**Why it matters:** every agent and listing is a subname of this name (Agent context, section 7.8). The ENS prize needs names that resolve on Sepolia or mainnet.

**Steps:**

1. Get Sepolia ETH from a faucet.
2. Register the name in the ENS app on Sepolia. Registration is a commit, then a reveal about a minute later.
3. Set the resolver.
4. Confirm it resolves with viem's `getEnsAddress` on the `sepolia` chain.

**Keys:** the owner key goes in `ENS_OWNER_PRIVATE_KEY` in your local `.env` only. Whoever does [BUY-16](https://linear.app/buymychat/issue/BUY-16/ens-subnames-and-text-records-for-agents-and-listings) needs it, so share it through a password manager. Never put it in Linear or chat.

**Open question:** does Sepolia run ENSv2 today, or the current NameWrapper setup? [BUY-18](https://linear.app/buymychat/issue/BUY-18/ask-ens-which-ensv2-features-work-on-sepolia) confirms. Register now either way.

**Mainnet:** look up the price of `buymychat.eth` and write it here. Don't buy it until the team agrees.

</details>

## Comments

**Tyra**, 2026-12-04 08:06 UTC:

> **What was done:**
> - Registered `buymychat.eth` on Sepolia via `sepolia.app.ens.domains` (ENSv2 relayer flow, Dec 4, 2026 – Dec 4, 2027) with owner & Ethereum address record `0x64a5e52b3e0412f5A094a1A810f83491fC743c5b`: https://sepolia.app.ens.domains/buymychat.eth
> - Checked mainnet availability on `app.ens.domains`: `buymychat.eth` is available (`$8.01/yr` 1-yr Starter, `$16.52` 3-yr, `$27.02` 6-yr + network fees; not purchased pending team agreement).
> - No PR required (`ENS_OWNER_PRIVATE_KEY` and `ENS_PARENT_NAME` already in `.env.example`); live `viem` `getEnsAddress` check will run when `BMC-16` adds `viem` and `SEPOLIA_RPC_URL` is configured.
