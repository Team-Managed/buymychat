# BMC-75: Remove reviewer.buymychat.eth and the dead bmc-10 test listing

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-75-remove-reviewerbuymychateth-and-the-dead-bmc-10`
- **Linear:** https://linear.app/buymychat/issue/BMC-75/remove-reviewerbuymychateth-and-the-dead-bmc-10-test-listing

Two leftovers from Tyra's Dec 4 seed ([BMC-16](BMC-16.md)) that nothing uses. Kunal decided on Dec 5 to remove both, the same way as minal ([BMC-73](BMC-73.md)).

* `reviewer.buymychat.eth`: a dummy name, labelled synthetic, with no listings, price or payout. [BMC-31](BMC-31.md)'s Review Panel picks persona listings from [BMC-27](BMC-27.md) and doesn't name it.
* `bmc-10-thread-testing-and-stitcher-use-cases.kunal.buymychat.eth`: Tyra's test listing. It exists only on ENS (price $0.01, `url` `https://kunal.buymychat.eth`) and isn't in the store, so its page returns 404 and nobody can buy it.

**Done when**

* Both names are unregistered on Sepolia, using the team key with Kunal's approval.
* The seed no longer knows reviewer: its plan entry, the `reviewer*` options, its `--owner` entry and the test. The [BMC-10](BMC-10.md) listing has no code.

<details>
<summary>Agent notes</summary>


Registries: `buymychat.eth` is `0xB9eFA397c8B7bca3Cd0af17C9e857341F648E5FD` (label `reviewer`), and `kunal.buymychat.eth` is `0xD1001653D3803341f22a2518CA6225e751c33841` (label `bmc-10-thread-testing-and-stitcher-use-cases`). A read-only simulation of `unregister` from the team wallet succeeds for both.

`docs/PLAN.md`'s ENS tree still lists reviewer, `creator-c` and the `teammate` fork. It's a design sketch, so it's left as is.

</details>

### Commit plan

1. `BMC-<n>: drop reviewer from the ENS seed`

## Comments

**Kunal**, 2026-12-05 18:31 UTC:

> **Done on Sepolia (Kunal approved each step):** signed by the ENS owner key, checked to be `0x64a5…c5b`, and every call simulated first.
>
> | Step | Tx |
> | --- | --- |
> | Unregister `reviewer.buymychat.eth` | `0xc6d2e6d6b1c32955bcea52e3456ab3574853a37410f56afdcb849b2af70795ef` |
> | Unregister `bmc-10-thread-testing-and-stitcher-use-cases.kunal.buymychat.eth` | `0x5cac79399374106c247db69c794074e132dafa87e37c13e176c08bbecc334724` |
> | Clear bmc-10's 8 texts, 2 data records and ETH address, plus `kunal.buymychat.eth`'s old `eth.buymychat.listings`, all on kunal's resolver `0x5dB0…0daE` | `0xe12c64ccfa52f140dec53222ba9147566b7975618c163ba8c92e5ebc4271a67d` |
> | Clear `buymychat.eth`'s old `eth.buymychat.listings` (it still named minal) | `0x6b51f6ab7cf3cdebba4966ccb9cde9573c6b41882662fc6150c566d4e107cc92` |
>
> Why the clearing step was needed: bmc-10 shared `kunal.buymychat.eth`'s resolver. After unregistering, ENS falls back to the parent's resolver, which still held bmc-10's records. Minal and reviewer had their own resolvers, so unregistering was enough for them.
>
> **Read back afterwards:** reviewer and bmc-10 have no address and no records. `kunal.buymychat.eth` (address, `url`, payout) and `x402-hedera-blocky402.kunal.buymychat.eth` (`url`, price, payout, project) are unchanged. Both index records are empty.
>
> **Code:** PR #27 (https://github.com/Team-Managed/buymychat/pull/27), `b4745a5`, removes reviewer from the seed: 23 lines deleted, 2 changed. Agents tests pass 62/62. The merge waits for Kunal's OK.

**Kunal**, 2026-12-05 18:37 UTC:

> **Merged:** PR #27 → `main` as `fbe3f1a`, with a merge commit, after Kunal's OK. Main had gained #26 (BMC-34 docs), which touched no files in common with this PR, and the merge was clean.
>
> * `b4745a5`: reviewer removed from the ENS seed.
> * `920fd5d`: `docs/PLAN.md`'s ENS tree now shows only live names. Reviewer, `creator-c` and the `teammate` fork with `DERIVED_FROM` are out, and `tyra.buymychat.eth` is in.
>
> With the four Sepolia transactions above, this is Done.
