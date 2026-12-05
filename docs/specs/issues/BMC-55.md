# BMC-55: ParticleCS: govern a creator's ENS name with a Bloxchain account on Sepolia

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-55-particlecs-govern-a-creators-ens-name-with-a`
- **Linear:** https://linear.app/buymychat/issue/BMC-55/particlecs-govern-a-creators-ens-name-with-a-bloxchain-account-on

ParticleCS is our third partner (decided Dec 5, Kunal; see [BMC-28](BMC-28.md)). A creator's ENS name is their identity, payout address and listing records in one, so it shouldn't be one hot key away from being lost. A Bloxchain governed account holds the name. Devices get a narrow role: they may update listing records, but they can't move the name or change where payouts go.

**What the user sees**

* Their CLI or agent can update a listing's price or URL record by itself.
* A stolen or misbehaving device can't take the name or redirect payouts: the chain rejects the action, or holds it for the owner's review.

**Prize: Best Governed Agentic App with Bloxchain Protocol** ($1,750: $1,000, $500, $250). Requirements, from the prizes page:

* Build with the latest public `@bloxchain/contracts` and `@bloxchain/sdk`, using the current official deployment addresses.
* Deploy on an officially supported network (Sepolia qualifies; Hedera is not on their list) with at least one governed account.
* Public repo (setup, architecture, explorer and transaction links) and a **2 to 4 minute** demo video showing **both an allowed and a rejected action** enforced on-chain.
* A root-level `FEEDBACK.md`, plus the Bloxchain Builder Feedback Form ([https://forms.gle/DKkTisEkeEeh7nay7](<https://forms.gle/DKkTisEkeEeh7nay7>)) with the repo URL and the link to that file, noted in the submission write-up.

**Done when**

* A governed account on Sepolia controls one creator's ENS name, or its resolver records (for example `kunal.buymychat.eth`).
* Allowed: a device role updates a listing text record (price or `url`). The Sepolia transaction is linked here.
* Rejected: the same device tries to transfer the name or change the ETH address (payout) record, and the governed account rejects it on-chain. The transaction is linked here.
* `FEEDBACK.md` is in the repo, the form is submitted, and the demo clip is recorded for the video ([BMC-35](BMC-35.md)).

<details>
<summary>Agent notes</summary>


**Docs:** [https://docs.bloxchain.app/developers](<https://docs.bloxchain.app/developers>) (also the GitBook MCP and llms.txt), [https://github.com/PracticalParticle/Bloxchain-Protocol](<https://github.com/PracticalParticle/Bloxchain-Protocol>), official deployed addresses in that repo, npm `@bloxchain/sdk` and `@bloxchain/contracts` (viem-based, no API keys). Workshop video: "Don't Hand Agents the Master Key - Governed Accounts with Bloxchain".

**Model (from their docs):** protected roles Owner, Broadcaster (1 to 3) and Recovery, plus custom roles with allowlists (native transfer recipients, payees and contract targets; an empty allowlist denies everything). Execution paths: Delayed release (time lock), Signed approval, One signature. An agent cannot widen its own access.

**Open questions, check in their Discord or the workshop:**

* Their docs say "a person broadcasts", and warn against an agent holding the Broadcaster role to skip review. Can our API act as a broadcaster relay for routine, pre-approved actions (record updates), or must the owner broadcast? The demo works either way: the rejection happens on-chain.
* How the governed account interacts with ENSv2 Enhanced Access Control on Sepolia ([BMC-16](BMC-16.md)): either it owns the name, or it holds only the resolver roles for the listing records.

**Keep:** the ENS ETH address record points to the owner's MetaMask address, so [BMC-47](BMC-47.md)'s publish check and [BMC-54](BMC-54.md)'s device check don't change.

</details>

### Commit plan

1. `BMC-55: add Bloxchain SDK and deploy a governed account on Sepolia`
2. `BMC-55: give the governed account control of a creator name`
3. `BMC-55: add a device role allowed to update listing records`
4. `BMC-55: show an allowed record update and a rejected name transfer`
5. `BMC-55: add FEEDBACK.md`

## Comments

**Kunal**, 2026-12-05 06:20 UTC:

> **Done on Sepolia (Dec 5).** Code is in `packages/governed` on the BMC-53 branch; `packages/governed/README.md` has the full table.
>
> | What | Link |
> | --- | --- |
> | Governed account (BasicAccount from the official BasicFactory, catalog `createx-v1.1.0`) | [0x66B758f9…](https://sepolia.etherscan.io/address/0x66B758f93C7119F7D13E413f1dB77240A252FFc5) |
> | `governed.buymychat.eth` resolver, held only by the account | [0x2959CF8c…](https://sepolia.etherscan.io/address/0x2959CF8c8fF7435347De701C8398104101Aa5707) |
> | Mint | [tx](https://sepolia.etherscan.io/tx/0xf96496b596081d028bb949807addfa9bc86c9272ad813b44087eb774a4b7d7a9) |
> | Admin hands the resolver over (revokes its own roles) | [tx](https://sepolia.etherscan.io/tx/0xaeca0d51b8c1fc774c03cf25a25cfcd08ce74759b6a6cd668bcf9046858676e7) |
> | `DEVICE` role, may sign `setText` only | [tx](https://sepolia.etherscan.io/tx/0xcd66249db86032cd14b361bbbf2abc2cbb06f4936723a1e936db3b2a23cff203) |
> | **Allowed:** the device sets `eth.buymychat.price` from 0.05 to 0.04 | [tx](https://sepolia.etherscan.io/tx/0xcf3ec6737d8f527b8af961ee75f403e4a7e50da19d8b2efb0210cb819cc6409b) |
> | **Rejected on-chain:** the device tries to set the ETH address to itself, `SignerNotAuthorized` | [tx](https://sepolia.etherscan.io/tx/0xca9020b8c342c8ec68bfb62e7ee4007893188ab0e48eff4eef81c33cc1da085a) |
>
> `governed.buymychat.eth` still resolves to Kunal's MetaMask. It's a demo name, with `eth.buymychat.synthetic=true`.
>
> **Change from the plan:** the account holds the name's **records** (its resolver), not the name's token. ENSv2 names are ERC-1155 tokens, and a Bloxchain `BasicAccount` reverts every undefined call (`Account.fallback` reverts `NotSupported`), including `onERC1155Received`, so registering the name to the account reverted. The done-when allows "the name, or its resolver records". The payout address is one of those records, so the demo is unchanged.
>
> **How it works:**
> - Every device action is a meta-transaction: the device signs, the broadcaster submits, and there's no time lock.
> - The guard registers `setText` and `setAddress`, limited to this resolver.
> - `DEVICE` may sign `setText` only; `tests/permissions.test.ts` checks it can't touch `setAddress`.
>
> **Cost:** about 0.0002 Sepolia ETH in fees. The admin key has 0.0063 ETH left, and the broadcaster keeps 0.00044 for reruns.
>
> **FEEDBACK.md** is at the repo root, with claims checked against what we observed: the ERC-1155 limit, gas estimates hiding inner failures (Sepolia needed 6 to 9× the SDK's gas figures), two docs mismatches, and nonces on load-balanced RPCs.
>
> **Left for Kunal:** submit the Bloxchain Builder Feedback Form (https://forms.gle/DKkTisEkeEeh7nay7) with the repo URL and a link to `FEEDBACK.md` once it's on `main`, and record the demo clip for BMC-35. The demo script skips steps that are already done, so for the clip, show the two transactions above on Etherscan.

**Kunal**, 2026-12-05 06:49 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/12 (against `main`). Moved to In Review. Once it merges, link `FEEDBACK.md` on `main` in the Bloxchain Builder Feedback Form.

**Kunal**, 2026-12-05 07:09 UTC:

> Merged to `main` in PR #12, merge commit `f11d35a`. Moved to Done. `FEEDBACK.md` is now on `main` at https://github.com/Team-Managed/buymychat/blob/main/FEEDBACK.md for the Bloxchain Builder Feedback Form. Still to do: Kunal submits the form and records the demo clip for BMC-35.
