# BMC-59: Free names: claim <label>.buymychat.eth from any client

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-59-free-names-claim-labelbuymychateth-from-any`
- **Linear:** https://linear.app/buymychat/issue/BMC-59/free-names-claim-labelbuymychateth-from-any-client

Kunal, Dec 6: buyers and sellers share one onboarding in every client. Connect MetaMask, get a name, connect this device, top up. The name is always the user's own `<label>.buymychat.eth`, claimed through this ticket (Kunal, Dec 6, 02:00). Names from elsewhere, such as `alice.eth`, aren't accepted. This ticket is a must, and it's the only way to get a name.

Every client user needs a `<label>.buymychat.eth` name whose ETH address record is their wallet. That's how our API knows who they are (Agent context §6, publish auth), and `POST /api/devices` keeps requiring it. Every sale pays the seller's name, so that address is also where a seller's money goes. Plain x402 agents that never onboard buy without a name and pay for every download.

Without this, a user would have to register a Sepolia ENS name somewhere else first, which stops most people. This ticket lets anyone with MetaMask claim `<label>.buymychat.eth` for free, from the web, the CLI or the MCP (Agent context §7.16, step 1). Claiming costs only a MetaMask signature: our server registers the name, so users need no Sepolia ETH. The market stays open to any seller, but every seller name sits under `buymychat.eth`; our own names `kunal`, `tyra` and `broker` already do. A returning user on a new device connects with the buymychat name they already have, and doesn't claim again.

## Done when

* `POST /api/names` takes `{ label, owner, signature }`. The signature is an EIP-712 `ClaimName { label: string, owner: address, signedAt: uint256 }` in the `BuyMyChat` v1 domain, signed by `owner` in MetaMask. Here `owner` means the wallet that will hold the name.
* The server registers `<label>.buymychat.eth` on Sepolia and pays the gas:
  * its owner is the user's wallet
  * its ETH address record is the user's wallet, set by our registrar at claim time and locked: neither the user nor any device can change it. Every sale pays this address.
  * the user can set its text records, but not its address record
  * it doesn't expire, and its label is never issued again
  * it has a subregistry, so the user can create listing and project names under it
* It answers `{ name, txHash }`, or:
  * 409 if the label is taken
  * 400 for a label that isn't a normalized single label of 3 to 32 characters, or that's on a short reserved list (`broker`, `governed`, `www`, `api`, our own names)
  * 429 past the rate limit
* One name per wallet, a rate limit per IP and a global daily cap. Each claim costs us Sepolia gas.
* `POST /api/devices` accepts only names under `buymychat.eth`. Any other name gets a 400 that points to the claim.
* The server key holds only the registrar role on `buymychat.eth`'s subregistry, never the team wallet. It's `ENS_REGISTRAR_PRIVATE_KEY` in Vercel env, funded with a little Sepolia ETH. That's Enhanced Access Control doing real work, which the ENS prize asks for.
* A shared client helper builds the `ClaimName` request for MetaMask to sign, posts it and returns the name. Each client signs the way it already does: the browser directly, the CLI and MCP through the local MetaMask page that connecting uses.
* The clients call the helper in their onboarding name step. This ticket builds the route and the helper; these tickets add the step:
  * web: the wallet panel ([BMC-43](BMC-43.md)), which `/sell` also opens
  * CLI: `buymychat connect --claim <label>` ([BMC-64](BMC-64.md))
  * MCP: `connect({ claimLabel })` ([BMC-23](BMC-23.md), [BMC-65](BMC-65.md))

<details>
<summary>Agent notes</summary>


**On-chain setup needs Kunal.** Granting the registrar role and funding the key are transactions from the shared team wallet (`ENS_OWNER_PRIVATE_KEY`). Write a script like the ones in `packages/governed/src/` (skip work that's done, cap gas), show Kunal exactly what it sends, and let him run it or approve it.

**ENSv2 references:**

* `packages/governed/src/ens.ts` and `name.ts` (PR [BMC-53, BMC-54, BMC-55, BMC-56: pocket wallets, device login, ParticleCS name governance, Agent Accounts](https://linear.app/buymychat/review/bmc-53-bmc-54-bmc-55-bmc-56-pocket-wallets-device-login-particlecs-6ec719d5f324)): registry and factory addresses, resolver deploy through `VerifiableFactory`, `register(label, owner, registry, resolver, roleBitmap, expiry)`, and role bitmaps.
* Tyra's PR [BMC-16: ENS subnames, records, seeding and Enhanced Access Control](https://linear.app/buymychat/review/bmc-16-ens-subnames-records-seeding-and-enhanced-access-control-751a38e2a5ef) ([BMC-16](BMC-16.md)) on Enhanced Access Control.
* Use those, don't rediscover them.

**Root roles:** the registrar role on a subregistry is a root role (`NAME_ROLES` comment in `ens.ts`). Check that it can be granted to a second account with `grantRootRoles` before you build the route. If it can't, comment here first with the alternative.

**Records:** our registrar sets the ETH address record to the user's wallet, then grants the user the roles for text records only, not the address role (and not a resolver-admin role if that would let them grant it back). Our key then gives up its own roles on the name, in the same flow, so nobody can change the address afterwards. Pick the role bits from the role bitmaps in `ens.ts`. Register with the longest expiry the registry allows, so free names don't expire. A lost wallet means a lost name and lost payouts; Kunal accepted that.

**Our own names:** `kunal`, `tyra` and `broker` already sit under `buymychat.eth`. Locking their address records is an on-chain step in [BMC-60](BMC-60.md).

**Rate limit state:** a small Neon table, `name_claims(owner, label, ip_hash, created_at)`, in migration `008`. `owner` is the wallet, which is the one meaning `owner` keeps. Don't keep this state in memory, because Vercel runs many instances. Migration numbers are fixed per ticket: 006 [BMC-49](BMC-49.md), 007 [BMC-76](BMC-76.md), 008 this ticket, 009 [BMC-60](BMC-60.md), 010 [BMC-80](BMC-80.md), 011 [BMC-79](BMC-79.md).

**Helper:** put it next to the connect code in `packages/wallet`, browser-safe, and export it through `@buymychat/wallet/browser` for the web app, so the web, CLI and MCP share one copy.

</details>

## Commit plan

1. `BMC-59: script to grant the registrar role to a dedicated key (dry run by default)`
2. `BMC-59: ClaimName type and signature check`
3. `BMC-59: register the name with a locked address record and text-record roles for the user`
4. `BMC-59: migration 008: one name per wallet, rate limit and daily cap`
5. `BMC-59: POST /api/names route and tests`
6. `BMC-59: POST /api/devices accepts only buymychat.eth names`
7. `BMC-59: shared claim helper for the web, CLI and MCP`

## Comments

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra): there's no `/start` page. On the web, claiming a name is the "Your name" step inside `/sell` (BMC-63). The CLI and MCP parts of this ticket don't change. Agent context §7.12 and §7.16.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). The CLI claim is `buymychat connect --claim <label>` (not `login --claim`), and the MCP's is `connect({ claimLabel })`. On the web it's the "Your name" step in `/sell`.

**Kunal**, 2026-12-05 20:04 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: this ticket is now a must, because every client's onboarding has a name step (wallet panel on the web, `buymychat connect --claim <label>`, MCP `connect({ claimLabel })`). It builds `POST /api/names` and a shared claim helper; migration 008. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:12 UTC:

> Updated Dec 6, 02:00: names and payouts. A free `<label>.buymychat.eth` is now the only way to get a name; names from elsewhere are dropped. The ETH address record is set to the user's wallet at claim time and locked (the user gets text-record roles only), free names don't expire, labels are never issued again, and `POST /api/devices` accepts only `buymychat.eth` names.

**Kunal**, 2026-12-05 20:30 UTC:

> Started (Claude Code worker session, Dec 6).
>
> Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-59-free-names-claim-labelbuymychateth-from-any`, branch `kunal/bmc-59-free-names-claim-labelbuymychateth-from-any`.
>
> Plan, in commit-plan order:
> 1. Check on Sepolia (read-only) that the registrar root role on `buymychat.eth`'s subregistry can be granted to a second key, then write the grant-and-fund script, dry run by default.
> 2. `ClaimName` EIP-712 type and its signature check, next to `AuthorizeDevice`.
> 3. Registration: per-name resolver, ETH address set to the wallet, text-record roles for the wallet only, our key drops its roles, longest expiry.
> 4. Migration 008: `name_claims` for one name per wallet, per-IP rate limit and a daily cap.
> 5. `POST /api/names` and tests.
> 6. `POST /api/devices` accepts only names under `buymychat.eth`.
> 7. Shared claim helper in `packages/wallet`, exported from `@buymychat/wallet/browser`.
>
> On-chain steps (role grant, funding) and the Neon migration go to the coordination session for OK before they run.

**Kunal**, 2026-12-05 20:41 UTC:

> On-chain setup done (approved by the coordination session for Kunal).
>
> * Registrar key `0x7C6C74Dff480Fd03ff257A07cFf40da6ac4E5Ada` (`ENS_REGISTRAR_PRIVATE_KEY`) got `ROLE_REGISTRAR` (root role, bit 0) on buymychat.eth's registry `0xB9eFA397c8B7bca3Cd0af17C9e857341F648E5FD`, from the team wallet: https://sepolia.etherscan.io/tx/0x69b582d838d06af0d72241c111a46caff768ce64e577d77789d80413330010b1
> * Funded with 0.002 Sepolia ETH from the team wallet: https://sepolia.etherscan.io/tx/0x6adaea653971eb4b7a4c466e5e18e5ad1cb5d1901dc42e77b351542ebe901332
> * Check after: `hasRootRoles(ROLE_REGISTRAR, key)` is true, and the key holds 0.002 ETH.
> * `ENS_REGISTRAR_PRIVATE_KEY` is in Vercel env (Production and Preview, Secret) and in the main checkout's `.env`.
>
> Root-role question from the Agent notes: yes, the team wallet holds every root role on the registry, so `grantRootRoles` to a second account works. The key holds only the registrar role, no admin role.
>
> Note: the first `--send` run granted the role, but the public RPC timed out while it waited for the receipt. The rerun skipped the grant and sent only the funding, as designed.
