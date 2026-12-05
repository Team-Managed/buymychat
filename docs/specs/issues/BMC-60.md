# BMC-60: Write a listing's ENS records from the seller's own wallet, in every client

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-60-write-a-listings-ens-records-from-the-sellers`
- **Linear:** https://linear.app/buymychat/issue/BMC-60/write-a-listings-ens-records-from-the-sellers-own-wallet-in-every

Every listing is an ENS name, `<label>.<seller>`. The paid routes read its prices from ENS, not from code (Agent context §7.4, §7.8), and every sale pays the listing's seller name: the ETH address that `<seller>` resolves to (Kunal, Dec 6, 02:00). So a listing can't be bought until its records exist.

Today the only code that writes listing records is Tyra's `publishListing()` in PR [BMC-16: ENS subnames, records, seeding and Enhanced Access Control](https://linear.app/buymychat/review/bmc-16-ens-subnames-records-seeding-and-enhanced-access-control-751a38e2a5ef) ([BMC-16](BMC-16.md)), and it signs with the shared team wallet. That works for our own names, but not in an open market. Sellers must write their own records with their own wallet, and the team key must never leave our laptops.

This ticket adds one shared builder, used by the web app, the CLI and the MCP alike, that builds a listing's records and gets them signed in the seller's MetaMask (Agent context §7.16, step 7). It also switches payouts to the seller's name, adds projects and members, and does the on-chain steps on our own names.

## Done when

**Listing records**

* `listingRecordCalls({ seller, label, askPriceUsd, packPriceUsd, chatsPriceUsd, tags, synthetic, project?, apiUrl })` returns the transactions for:
  * creating `<label>.<seller>` under the seller's name
  * setting its resolver
  * setting its records in one `multicall`: `description` (the listing's title), `url` (`https://buymychat.vercel.app/api/l/<name>`), `eth.buymychat.ask_price`, `eth.buymychat.pack_price` and `eth.buymychat.chats_price` (each only when set, because a missing price means not for sale), `tags`, `synthetic`, `project` (only when the listing has one; our API never reads it, see Projects below), and no payout record, because every sale pays the seller's name (see Payouts below).
* Never write `eth.buymychat.feature` (it only repeats the label; [BMC-79](BMC-79.md) drops it from the reader), `eth.buymychat.parent` (forks were dropped, §7.9), `eth.buymychat.listings` (our store is the only listing index) or `eth.buymychat.hedera_account` (payouts go to the seller's name).
* The builder can also clear a listing's records, for the "Also clear the ENS records" step after a withdraw ([BMC-80](BMC-80.md)).
* Prices are checked before signing: positive decimals, at most 4 places.
* Order: the publish to our API (`POST /api/publish`) goes first. If it fails, nothing is written to ENS. If the ENS write fails, the listing shows as "published, not priced", and the seller can retry with `buymychat publish <label> --records-only`.
* Tests cover the record set for a normal listing, a synthetic listing and a listing that prices only some products, plus the price checks.

**Every client**

* Web: the "Price and publish" step on `/sell` and "Change price" in its My listings ([BMC-63](BMC-63.md)) ask MetaMask for these transactions, after switching to Sepolia.
* CLI and MCP: `publish` (after the publish to our API) and a new `price <label>` command open a local page on `127.0.0.1` that asks MetaMask, the same way connecting does. The MCP returns that link to the user. The CLI is still `vault` today (`vault login` connects); [BMC-64](BMC-64.md) renames it to `buymychat` and these commands to `buymychat publish` and `buymychat price`.
* In every client, the price step offers all three prices: Ask, Pack and Chats.
* Our own names (held by the team wallet) can still use an admin script with `ENS_OWNER_PRIVATE_KEY` for seeding. That script lives only on our laptops.

**Payouts** (Kunal, Dec 6, 02:00)

* Every sale pays the seller's name: the ETH address that `<seller>.buymychat.eth` resolves to. [BMC-59](BMC-59.md) sets that address to the seller's wallet at onboarding and locks it. The paid routes stop using `eth.buymychat.hedera_account`: `LISTING_KEYS.payTo` and the `0.0.x` check in `offerFor()` (which `quote()` uses) in `packages/agents/src/paid.ts`.
* First, check whether Blocky402 accepts an EVM address as `payTo`. If it doesn't, resolve the address to its `0.0.x` account through the mirror node (`/api/v1/accounts/<evm address>`), cached.
* Switch order, so the live listing stays on sale: deploy code that pays the seller name's address, with `eth.buymychat.hedera_account` as the fallback; check one live sale; then stop reading and writing `hedera_account`.
* The broker is paid the same way: `broker.buymychat.eth`'s address must resolve to `BROKER_ACCOUNT_ID`. That replaces today's check in `packages/agents/src/broker.ts` that the broker name's `hedera_account` record equals its own account.
* There are no shared team payouts: each sale pays its own listing's seller.
* `packages/governed`'s README says that its guard on the ETH address record now also protects payouts.
* Tests: a sale pays the seller name's address; the fallback works while it's needed; the broker check passes only when its name resolves to `BROKER_ACCOUNT_ID`.

**Projects and members** (Kunal, Dec 6; Agent context §6)

* A project is optional. `verifyPublish` (`packages/agents/src/auth.ts`) accepts a publish with no project. When a listing names a project, the project must exist on ENS and list the seller in `eth.buymychat.members`. Owners of the project are no exception: drop the shortcut that lets a seller publish into any name under their own name without being listed.
* The store's `project` column becomes nullable, in migration `009`.
* `projectRecordCalls({ seller, label, members, description })` creates `<label>.<seller>` as a project name when it's missing, and sets `eth.buymychat.members` (whoever creates the project is always its first member), `description` and `url`.
* `membersCalls(project, members)` rewrites the members list. Any owner of the project can sign it: the name's holder, or a wallet given the right to change its records. Being an owner or a member pays nothing; each sale pays the listing's own seller, at the address of the seller's name.
* Listing labels and project names can't clash: publish refuses a label that is already a project name, and project creation refuses a name that is already a listing.
* A listing's project tag comes from our store, checked at publish, and shows only while the seller is still a member: the project filter on `/listings` checks membership live. A removed member's listings leave the project view but stay on sale. The tag never comes from the listing's own `eth.buymychat.project` record, which anyone can set.
* Every client offers project creation and member editing: web (the members box on `/sell`, [BMC-63](BMC-63.md)), CLI (`buymychat project create` and `buymychat project members`, [BMC-64](BMC-64.md)) and MCP ([BMC-65](BMC-65.md)).
* Tests: a member is allowed; a non-member is refused; an owner who isn't a member is refused; a project that doesn't exist is refused; a listing with no project is allowed; a label that is a project is refused; a project name that is a listing is refused; a removed member's listing leaves the project filter.

**On-chain steps on our own names** (Kunal's OK for each transaction)

1. Write `eth.buymychat.ask_price` on the live listing `x402-hedera-blocky402.kunal.buymychat.eth`, with the same value as its `price`. It can go first: [BMC-49](BMC-49.md) reads `ask_price` with `price` as the fallback.
2. After [BMC-49](BMC-49.md)'s PR 1 deploys, remove the live listing's `price` record. Its Ask stays on sale throughout.
3. Before the members rule deploys, set `buymychat.kunal.buymychat.eth`'s `eth.buymychat.members` to `kunal.buymychat.eth,tyra.buymychat.eth`. Otherwise the live listing drops out of its project, and Tyra can't publish into it.
4. Rewrite the seeded names' `url` records from `/api/listings?owner=` to `?seller=`. [BMC-49](BMC-49.md) keeps accepting `?owner=`, so nothing breaks before this step.
5. Set `broker.buymychat.eth`'s ETH address record to the broker account's (`BROKER_ACCOUNT_ID`) address.
6. Lock the ETH address records of `kunal.buymychat.eth` and `tyra.buymychat.eth`, each set to its holder's wallet, the same way [BMC-59](BMC-59.md) locks new names.
7. After a live sale has paid a seller's name, clear the old `eth.buymychat.hedera_account` records.

<details>
<summary>Agent notes</summary>


**Reuse:** Tyra's PR [BMC-16: ENS subnames, records, seeding and Enhanced Access Control](https://linear.app/buymychat/review/bmc-16-ens-subnames-records-seeding-and-enhanced-access-control-751a38e2a5ef) ([BMC-16](BMC-16.md)) has the record keys and `publishListing()`. PR [BMC-53, BMC-54, BMC-55, BMC-56: pocket wallets, device login, ParticleCS name governance, Agent Accounts](https://linear.app/buymychat/review/bmc-53-bmc-54-bmc-55-bmc-56-pocket-wallets-device-login-particlecs-6ec719d5f324)'s `packages/governed/src/ens.ts` has the ENSv2 resolver and registry ABIs. Lift the record-building part into a shared, browser-safe place (`packages/agents/src/ens-records.ts`), and keep the team-key seeding as a script. In detail:

* Lift `buildListingRecordsPreview` and `buildRecordsBatchCalls` into `ens-records.ts`.
* There are two sets of listing record keys today: `ENS_TEXT_KEYS` in `packages/agents/src/ens.ts` and `LISTING_KEYS` in `packages/agents/src/paid.ts`. Make `ens-records.ts` the one place.
* `publishListing` also appends to an `eth.buymychat.listings` index record on the seller's name. Drop it.
* `ens.ts` isn't exported from the agents index (its `listListings` clashed with the store's). Import it by path, or move what you need.
* The listing `url` defaults to `${BUYMYCHAT_API_URL}/api/l/<name>` (commit `b095516`), which matches this ticket.

**Subregistry:** to create `<label>.<seller>`, the seller's name needs a subregistry where the seller has the registrar role. Names claimed through [BMC-59](BMC-59.md) get one at claim time, and every seller name now comes from [BMC-59](BMC-59.md). Our seeded names (`kunal`, `tyra`) already hold listings, so they have one.

**Does a name exist?** Don't use `getEnsResolver`: on Sepolia an unregistered name such as `zz-not-registered-4821.kunal.buymychat.eth` returns the same Universal Resolver as a real one (checked Dec 6). Walk the registry instead, as `resolveRegistryLocation` in `ens.ts` does, and treat "no owner" as missing.

**Payout addresses:** on Hedera an EVM address is an account alias, and Hedera creates the account on its first transfer. So a seller whose wallet never received HBAR has no `0.0.x` account yet, and the mirror node can't resolve it. Write down in the first commit what Blocky402 does with such an address, before building on it.

**Name clashes:** a project is a name with an `eth.buymychat.members` record; a listing is a row in our store. Publish checks the first, and project creation checks the second (`GET /api/l/<name>`).

**Project tag:** the store keeps the project checked at publish. The project filter reads the project's `eth.buymychat.members` (cached like the other ENS reads) and keeps only listings whose seller is still listed.

**Several owners:** nothing to build. ENSv2 roles or a shared account already let several wallets change a project's records, and our code only reads `eth.buymychat.members`.

**Local signing page:** reuse the pattern in `packages/wallet/src/login.ts` and `login-page.ts`, which use exact `eth_gasPrice` and no tip on Hedera. On Sepolia, use the normal EIP-1559 fees MetaMask suggests. The page never sees a private key.

**Price changes from a device:** the ParticleCS governed account ([BMC-55](BMC-55.md)) lets a device change `setText` records without MetaMask. That's not part of this ticket, but keep the call builder plain so it could also go through that account.

**Migration numbers are fixed per ticket:** 006 [BMC-49](BMC-49.md), 007 [BMC-76](BMC-76.md), 008 [BMC-59](BMC-59.md), 009 this ticket, 010 [BMC-80](BMC-80.md), 011 [BMC-79](BMC-79.md).

</details>

## Commit plan

 1. `BMC-60: check whether Blocky402 accepts an EVM address as payTo`
 2. `BMC-60: pay the seller name's address, with hedera_account as the fallback`
 3. `BMC-60: the broker's name must resolve to BROKER_ACCOUNT_ID`
 4. `BMC-60: shared listing record builder with price checks`
 5. `BMC-60: create the listing name and its resolver when missing`
 6. `BMC-60: local signing page for the CLI and MCP`
 7. `BMC-60: publish writes records after the API publish, with a --records-only retry`
 8. `BMC-60: price command`
 9. `BMC-60: tests for records, partial prices and synthetic listings`
10. `BMC-60: create a project name and edit its members from the seller's wallet`
11. `BMC-60: migration 009: a listing's project is optional`
12. `BMC-60: publish needs a named project to exist and to list the seller`
13. `BMC-60: refuse a listing label that is a project, and a project name that is a listing`
14. `BMC-60: show a listing's project tag from the store while its seller is a member`
15. `BMC-60: tests for projects, members and name clashes`
16. `BMC-60: stop reading hedera_account once a live sale has paid the seller's name`
17. `BMC-60: note in packages/governed's README that the address guard protects payouts`

## Comments

**Kunal**, 2026-12-05 14:27 UTC:

> PR #7 (BMC-16) is rebuilt on `main` and about to merge. What it leaves for this ticket:
>
> * `publishListing` signs with `ENS_OWNER_PRIVATE_KEY` (the team key). Lift `buildListingRecordsPreview` and `buildRecordsBatchCalls` into the browser-safe `ens-records.ts`.
> * There are two sets of listing record keys: `ENS_TEXT_KEYS` in `packages/agents/src/ens.ts` and `LISTING_KEYS` in `packages/agents/src/paid.ts`. Make `ens-records.ts` the one place.
> * Add `eth.buymychat.project` to the record set. `ens.ts` doesn't write it yet.
> * Listing `url` now defaults to `${BUYMYCHAT_API_URL}/api/l/<name>` (commit `b095516`), which matches this ticket's contract.
> * `publishListing` also appends to an `eth.buymychat.listings` index record on the owner's name. It isn't in §7.8, and the store is the index under the open market. Drop it.
> * `ens.ts` isn't exported from the agents index (its `listListings` clashed with the store's). Import it by path, or move what you need.

**Kunal**, 2026-12-05 14:49 UTC:

> From BMC-24 (Agent context §7.8): the first live listing shows the full record set to write: `description`, `url` (`https://buymychat.vercel.app/api/l/<name>`, served since PR #24), `eth.buymychat.feature`, `price`, `pack_price`, `tags`, `synthetic`, `project`, `hedera_account`. `ENS_TEXT_KEYS` and the record code from PR #7 are on main, so build on those. (Edited: don't write `eth.buymychat.listings`. BMC-70 / PR #24 removed that index, and the store is the only listing index.)

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra): there's no `/sell/new` page. On the web, writing a listing's records is the "Price and publish" step inside `/sell` (BMC-63, which absorbed BMC-62), and "Change price" is in the same page's "My listings". Forks are dropped, so don't write `eth.buymychat.parent`. Agent context §7.12 and §7.9.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 ENS keys (Kunal approved; Agent context §7.8, §9).
>
> * **Prices:** `eth.buymychat.ask_price` (renamed from `eth.buymychat.price`), `eth.buymychat.pack_price`, and the new `eth.buymychat.chats_price`.
> * A missing price means that product isn't for sale.
> * **Live listing:** rewrite `x402-hedera-blocky402.kunal.buymychat.eth`'s `price` record as `ask_price` right after BMC-49's rename pass merges. It's on-chain, so Kunal's OK is needed for each transaction.
> * In every client, the price step offers all three prices.

**Kunal**, 2026-12-05 20:04 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: seller names and `buymychat publish` / `buymychat price`, the price key switch order (write `ask_price` first, remove `price` after BMC-49 deploys), our project's members record, the project tag from the store, the label/project name clash checks, migration 009, and clearing records for withdraw. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts. Every sale now pays the seller's name (its locked ETH address), not `eth.buymychat.hedera_account`. Added a Payouts section (first check Blocky402 with an EVM `payTo`, else resolve through the mirror node; switch with `hedera_account` as fallback, check one live sale, then drop it; broker name must resolve to `BROKER_ACCOUNT_ID`), dropped the payout record from listing records and shared team payouts, and added on-chain steps 5–7 (broker address, lock `kunal`/`tyra` addresses, clear old payout records).

**Kunal**, 2026-12-05 20:16 UTC:

> A note on wallets with no Hedera account, for the payout switch. Onboarding ends with a top-up from the user's MetaMask on Hedera (Agent context §7.16). For that, the wallet must already hold HBAR on Hedera, which means its EVM address already has a `0.0.x` account. So the mirror-node lookup works for every seller who finished onboarding.
>
> The gap is a seller who never topped up. If Blocky402 refuses an EVM `payTo`, return the usual 503 for their listings, with a message telling them to top up once, and nobody is charged. Record what Blocky402 does in the first commit's comment, as the description says.
