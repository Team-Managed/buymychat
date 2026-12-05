# BMC-41: Fork tree view with royalty flows

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-41-fork-tree-view-with-royalty-flows`
- **Linear:** https://linear.app/buymychat/issue/BMC-41/fork-tree-view-with-royalty-flows

This is demo scene 5. It shows how a pack was forked, and how each sale paid everyone up the chain.

**Done when**

* `/l/<name>/lineage` shows the fork tree around a listing: up to 3 levels of parents, plus its children.
* Each edge shows the royalty share (30%) and the total paid along it so far. Each node links to its listing page.
* Clicking a payment opens its HashScan transaction, which shows every credit in a single transfer.
* A listing with no forks shows an empty state that explains how forking works.

<details>
<summary>Agent notes</summary>


**Data:**

* The HCS lineage topic (fork messages, Agent context section 7.7), checked against each listing's ENS `eth.buymychat.parent` record.
* Payout amounts from the knowledge agents' ledger entries, which [BMC-30](BMC-30.md) logs.

**Rendering:** use `@xyflow/react`, the same library as [BMC-17](BMC-17.md), with a top-down tree layout.

**Order of work:** build against fixture data first, then switch to the real data once [BMC-30](BMC-30.md) is done.

**Demo:** scene 5 of the video ([BMC-35](BMC-35.md)) is recorded here.

</details>

### Commit plan

1. `BMC-41: add lineage data loader and fixtures`
2. `BMC-41: render fork tree`
3. `BMC-41: show royalty amounts and transaction links on edges`
4. `BMC-41: add empty state for listings without forks`
5. `BMC-41: switch to live data from the lineage topic`

## Comments

**Kunal**, 2026-12-05 17:22 UTC:

> Canceled Dec 5 (Kunal): forks and royalties are dropped (BMC-30, Agent context §7.9), so there's no fork tree and no `/l/<name>/lineage` page. Demo scene 5 goes with it (BMC-35).
