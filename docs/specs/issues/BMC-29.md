# BMC-29: Register the broker and each listing in an ERC-8004 registry

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-29-register-the-broker-and-each-listing-in-an-erc`
- **Linear:** https://linear.app/buymychat/issue/BMC-29/register-the-broker-and-each-listing-in-an-erc-8004-registry

> [!IMPORTANT]
> **Dec 5 architecture update.** Register the hosted endpoints from [BMC-48](BMC-48.md): the broker at `https://<host>/api/broker`, and each listing at `https://<host>/api/l/<name>`. All listings share one host, but each one keeps its own ENS name. Its sales pay the address its seller's name resolves to, and the broker is paid at `broker.buymychat.eth`'s address (F2).

On-chain agent identity earns extra points with Hedera (ERC-8004 or HCS-14), and ENSIP-25 needs a registry entry to link each ENS name to.

**Done when**

* The broker and each listing have an ERC-8004 registry entry, or an HCS-14 identity if ERC-8004 isn't practical on Hedera testnet.
* The broker's and each listing's ENS name links to its entry through ENSIP-25.
* It merges by 17:00 IST (E1). If it isn't working by then, it doesn't ship.
* Buyer ratings, if time allows, go to the registry's reputation record or to HCS.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 5 (Hedera extra points) and section 7.8 (ENSIP-25).

**Options:**

1. The ERC-8004 identity registry, if it's deployed somewhere we can reach (ask in the ENS sponsor channel; the workshop question in [BMC-18](BMC-18.md) was never answered). Register the broker and each listing, then link them with ENSIP-25 text records.
2. HCS-14, Hashgraph Online's universal agent ID on Hedera, if ERC-8004 isn't practical.

**Output:**

* A registry entry or agent ID for the broker and each listing, posted as a comment here.
* ENS records updated to point at it. Each ENS write is an on-chain transaction that needs Kunal's OK.
* A mention in the README.

**Time box:** 2 hours. If it isn't working by then, drop it and note why.

</details>

## Commit plan

1. `BMC-29: add registration script for the broker and listings`
2. `BMC-29: link registry entries from ENS (ENSIP-25)`
3. `BMC-29: document agent identity in README`

## Comments

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). "Knowledge agent" is retired: register each **listing**'s endpoint (`https://<host>/api/l/<name>`) and the **broker**.

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: "knowledge agent" is now "listing" (title too), BMC-18 is no longer the place to ask, ENS writes need Kunal's OK, and it merges by 17:00 IST or doesn't ship. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts follow section F. Listings no longer carry a per-listing payout record. Sales pay the address of the seller's name, and the broker is paid at `broker.buymychat.eth`'s address.

**Kunal**, 2026-12-05 20:40 UTC:

> Started Dec 6, 02:12 IST. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-29-register-the-broker-and-each-listing-in-an-erc`.
>
> Plan (2-hour time box, ends about 04:15):
> 1. Up to 20 minutes: check which registry is deployed and reachable: ERC-8004 on Sepolia, ERC-8004 on Hedera testnet, or HCS-14. Tell the coordination session which one I take.
> 2. A registration script for the broker and the one live listing, with a dry run first. Every transaction goes to the coordination session for an OK before it runs.
> 3. ENSIP-25 text records on `broker.buymychat.eth` and `x402-hedera-blocky402.kunal.buymychat.eth`. Only the ENSIP-25 key, nothing else (BMC-60 owns the other listing records).
> 4. A README note. If it isn't working by the end of the time box, I say so here and stop.
