# BMC-18: Ask ENS which ENSv2 features work on Sepolia

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Face
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-18-ask-ens-which-ensv2-features-work-on-sepolia`
- **Linear:** https://linear.app/buymychat/issue/BMC-18/ask-ens-which-ensv2-features-work-on-sepolia

The ENS workshop "ENSv2: Identity for Apps, Agents and Beyond" is **Fri Dec 4, 8:30 pm IST**.

**Questions to ask**

* Which ENSv2 features work on Sepolia today, especially subname registries and Enhanced Access Control?
* What are the exact ENSIP-26 text record keys for an MCP endpoint and capabilities?
* Do they count a Hedera account in ENSIP-31 payment preferences?

**Done when** the answers are written in this issue, and the ENS records issue is updated to match.

<details>
<summary>Agent notes</summary>


**Workshop:** "ENSv2: Identity for Apps, Agents and Beyond", Fri Dec 4, 8:30 pm IST, with Prem Makeig (Unruggable) and Kevin Krone (ENS). Ask during the session or in the ENS sponsor channel.

**Also ask:**

* How do we list a name's subnames on Sepolia? Is there a subgraph, or does the ENSv2 registry support enumeration?
* Where are the ERC-8004 registries that ENSIP-25 expects, on Sepolia or elsewhere? The answer feeds [BMC-29](BMC-29.md).
* Does each subname need its own resolver, or can the parent's resolver serve the whole subtree?
* Would judges count Hedera as the payment chain in ENSIP-31?

**After:** write the answers here, update sections 7.8 and 8 of the Agent context doc, and comment on [BMC-15](BMC-15.md), [BMC-16](BMC-16.md) and [BMC-29](BMC-29.md).

</details>

## Comments

**Kunal**, 2026-12-05 19:59 UTC:

> To cancel (Dec 6, coordination session): the Dec 4 ENS workshop has passed. The open question about telling whether an ENS name exists was answered by walking the registry (Agent context §6), because a resolver lookup gives the same answer for made-up names. The state change was blocked in this session, so Kunal moves it to Canceled.
