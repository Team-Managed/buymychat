# BMC-73: Remove the made-up minal.buymychat.eth name from the seed and from Sepolia

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-73-remove-the-made-up-minalbuymychateth-name-from`
- **Linear:** https://linear.app/buymychat/issue/BMC-73/remove-the-made-up-minalbuymychateth-name-from-the-seed-and-from

Tyra's seed script ([BMC-16](BMC-16.md)) created `minal.buymychat.eth` on Dec 4. No team member is called Minal, and nothing uses the name: it has no listings, no price and no payout account. It still describes itself as a knowledge agent with `synthetic=false`, so judges and agents reading ENS see a fake creator. Kunal decided on Dec 5 to remove it everywhere.

**Done when**

* The seed no longer knows minal: its plan entry, the `minal*` options, `--minal-url`, the `--owner` list and the test are gone.
* `minal.buymychat.eth` is unregistered from `buymychat.eth`'s registry on Sepolia, so it no longer resolves. That's one transaction with the ENS owner key, sent only after Kunal approves it.

<details>
<summary>Agent notes</summary>


Registry `0xB9eFA397c8B7bca3Cd0af17C9e857341F648E5FD`, label `minal`. A read-only simulation of `unregister(tokenId)` from the team wallet succeeds. The name also has its own subregistry (`0x7Ae98Cd38fA61174C21B60DbE2337242aF5E4786`, empty) and resolver (`0x638cbeca3143Ab8c246D5F75C49e20397Fa97683`). Both become unreachable once the name is unregistered.

</details>

### Commit plan

1. `BMC-<n>: drop minal from the ENS seed`

## Comments

**Kunal**, 2026-12-05 15:49 UTC:

> **Done on Sepolia (Kunal approved):** `minal.buymychat.eth` is unregistered.
>
> * tx `0xb223df31f63e925a1b8c66eacf111a8ee6d203236a4bd52f2fca313778629c59`, block 12276807, status success, 63,169 gas: https://sepolia.etherscan.io/tx/0xb223df31f63e925a1b8c66eacf111a8ee6d203236a4bd52f2fca313778629c59
> * Before sending, I checked that the ENS owner key is `0x64a5…c5b` and that `buymychat.eth`'s registry is `0xB9eF…E5FD`, then re-simulated the call.
> * Read back afterwards: minal has no ETH address and no `description`, `url` or `synthetic` record. The only resolver that shows is `buymychat.eth`'s own fallback, the same as for any unregistered subname. `kunal` and `tyra` are unchanged.
>
> **Code:** PR #25 (https://github.com/Team-Managed/buymychat/pull/25), `b8133be`, removes minal from the seed: 37 lines deleted, 2 changed. Agents tests pass 62/62, and no mention of minal is left in the repo.

**Kunal**, 2026-12-05 17:21 UTC:

> **Merged:** PR #25 → `main` as `7982af8`, with a merge commit, on Dec 5, after Kunal's OK and a check that main hadn't moved. The seed no longer knows minal, and the live name has been unregistered since tx `0xb223df31…629c59`. Done.
