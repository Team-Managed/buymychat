# BMC-30: Lineage: fork a pack and split royalties upstream

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Money
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-30-lineage-fork-a-pack-and-split-royalties`
- **Linear:** https://linear.app/buymychat/issue/BMC-30/lineage-fork-a-pack-and-split-royalties-upstream

> [!IMPORTANT]
> **Dec 5 update (cloud store,** [BMC-47](BMC-47.md) **and** [BMC-48](BMC-48.md)**).** Selling is now hosted, and the hosted API holds no creator keys, so it can't sign an upstream split.
>
> * **Proposed:** a fork's ENS payTo is a split contract on Hedera EVM, and `release()` pays the fork creator and each parent their shares. No one holds the money.
> * **First check** that an x402 payment can be sent to a contract account.
> * **Fallback:** a platform royalty account receives fork sales and pays the split in one `TransferTransaction`. The README then says that the platform briefly holds fork revenue.
> * In the fork flow, B runs `vault publish` before writing ENS.
>
> See Agent context §6 and §8.

A buyer who builds on a pack can sell their version, and every sale pays the original creator too.

**Done when**

* A teammate imports one of our packs, extends it in their own sessions, and lists the result as `<feature>.teammate.buymychat.eth`.
* The fork's parent link is written to an HCS lineage topic, so anyone can check it on HashScan.
* Each sale of the fork sends 30% of the creator's take one level up, up to three levels, **in the same Hedera transfer** as the payout.
* One real sale shows both payouts on HashScan.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, sections 7.7 (fork message) and 7.9 (royalty rule).

**Where:** `packages/agents/src/knowledge/royalty.ts`, called from the paid handlers built in [BMC-14](BMC-14.md).

**Fork flow:**

1. Creator B imports A's pack (the Markdown skill or the JSON).
2. B builds on it in B's own sessions, run from the repo folder, and ingests them.
3. B publishes `<feature>.teammate.buymychat.eth` with `eth.buymychat.parent = <A's listing>`.
4. B writes a `fork` message to the lineage topic.

**Payout:** on each paid sale, walk up the parents (the ENS `parent` record, checked against the lineage topic), at most 3 levels. Build one `TransferTransaction` with a credit for each recipient: `addHbarTransfer` for HBAR, or `addTokenTransfer` for an HTS token. If we're paying in USDC, every upstream account must be associated with the token first.

**Ledger:** these are the knowledge agent's payouts, not the broker's books. Log them to the ledger topic anyway, for the demo.

**Demo:** one real sale that shows both credits in a single transaction on HashScan.

</details>

### Commit plan

1. `BMC-30: write fork messages to the lineage topic`
2. `BMC-30: walk parents up to three levels`
3. `BMC-30: pay royalties in one Hedera transfer`
4. `BMC-30: call royalty split from paid handlers`
5. `BMC-30: add fork demo script`

## Comments

**Kunal**, 2026-12-05 11:28 UTC:

> From BMC-20 (PR #19, Agent context §7.7): the lineage topic exists. It's `HCS_LINEAGE_TOPIC_ID` = `0.0.11744519` on testnet, also in Vercel env. Its submit key is the broker's, and it has no admin key, so **only the broker key can submit fork messages**. A forking creator can't post their own parent link. The fork flow has to go through a server route that checks the fork and submits it with the broker key, using the fork message format in §7.7.

**Kunal**, 2026-12-05 17:22 UTC:

> Canceled Dec 5 (Kunal). Forks and royalty splits are out. Forking is voluntary: the only link is a `parent` record the forker sets themselves. Anyone can reuse a pack's lessons in their own listing without declaring it, and we can't detect that, so royalties would only reach creators whose buyers choose to share. Every sale keeps paying the listing's creator in full. The `eth.buymychat.parent` key and the lineage topic `0.0.11744519` stay unused. Agent context §7.9 has the record.
