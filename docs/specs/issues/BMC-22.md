# BMC-22: Listings page at /listings: every listing, search, filters and the broker box

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face, UI
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-22-listings-page-at-listings-every-listing-search`
- **Linear:** https://linear.app/buymychat/issue/BMC-22/listings-page-at-listings-every-listing-search-filters-and-the-broker

> [!IMPORTANT]
> **Dec 6 (Kunal):** names follow Agent context §9 (seller, `?seller=`). A listing may have no project. A listing's project tag comes from our store and shows only while its seller is still a member, and the project filter checks membership live. Cards show only the products that have a price. No revenue numbers in the UI. One route only: `/listings`.

> [!IMPORTANT]
> **Rewritten Dec 5 (Kunal with Tyra): the web app has three pages,** landing, listings and sell (Agent context §7.12). This page replaces the market page (`/market`) and absorbs the project page ([BMC-52](BMC-52.md), canceled) and the agent page (`/a/<name>`, dropped from [BMC-39](BMC-39.md)).

`/listings` is where a buyer, or a judge, finds what's for sale. Each card opens that listing's own page, `/l/<name>` ([BMC-39](BMC-39.md)), where the buying happens.

**Done when** `/listings` shows:

* **Every published listing**, newest first. Each card shows the title, the ENS name, the seller, the project tag (only when it has one, see below), the prices of the products on sale (Ask, Pack, Chats), and the synthetic badge where it applies. A missing price means that product isn't for sale, so it isn't shown. A click opens `/l/<name>`.
* **The project tag** comes from our store (checked at publish) and shows only while the seller is still a member of that project. It's never read from the listing's own `eth.buymychat.project` record. A listing with no project still shows here and in search, with no tag.
* **Search:** a box that filters by title (`?q=`, up to 200 characters), the same search as `GET /api/listings?q=`. Titles only, never bodies.
* **Filters:**
  * `?project=<project>`: shows only listings whose seller is a member of the project right now. The project tag on each card links here. Above the list, the page shows the project's ENS name and its members, read live from `eth.buymychat.members`. A project can have several owners, but we don't list them: ENS controls them. A removed member's listings leave this view but stay on sale. A listing with no project never shows here.
  * `?seller=<name>`: one seller's listings. The seller name on each card links here. `?owner=` still works as an alias, because ENS `url` records use it.
* **The Broker box** at the top: "Ask across every listing". The buyer types a question, sees the exact price first, and pays from this browser's pocket through the wallet panel ([BMC-43](BMC-43.md)). Without a ready wallet, the panel's onboarding opens. It shows the cited answer and which listings the Broker bought from.
* **No hard-coded names, prices or numbers.** The ENS prize needs a live demo, so every price and synthetic flag is resolved live from ENS. Every sale pays the seller's name (its ETH address), so cards show the seller, never a separate payout account.
* **No revenue numbers** on the page: no ledger panel with totals. A HashScan link to the HCS ledger topic is fine. Revenue wording lives only in the README ([BMC-34](BMC-34.md)), the demo video and the submission.
* Empty, loading and error states. A search with no results says so and offers to clear it.
* **One route:** `/listings`. The `/listing`, `/market` and `/buy` routes on Tyra's branch go, or redirect to `/listings`. The header links say **Listings** and **Sell**, never "market" or "Cloud store".

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §6 (open market, projects and members), §7.4 (`GET /api/listings`, `GET /api/p/<project>`), §7.8 (record keys), §7.12 (pages) and §9 (names).

**Where:** `apps/web/app/listings/page.tsx`. A server component. Tyra's branch (`tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`) has the catalog at `/listing` (singular), says "Creator" on cards, and includes the broker ledger panel. Move it to `/listings`, say seller, and drop the panel's totals.

**Data:**

* The list comes from the store index: call `handleListings` from `@buymychat/agents` directly on the server, the same function behind `GET /api/listings` ([BMC-61](BMC-61.md)). On main today it takes `q`, `owner` and `project` and returns titles only. [BMC-49](BMC-49.md) renames `owner` to `seller` and keeps `?owner=` as an alias. Search ranks by node titles only (`rankListings`, an OR over the words, best match first). A blank `q` lists everything.
* **Membership check:** do it in the shared function behind `GET /api/listings?project=` and `GET /api/p/<project>`, so the CLI and the MCP see the same list. Read the project's `eth.buymychat.members` from ENS and cache it for 60 seconds. The same check decides whether a card shows its project tag.
* Prices, synthetic and members come live from ENS through the `packages/agents/src/ens.ts` helpers. The payee is the seller name's ETH address. Don't read `eth.buymychat.hedera_account`: that record goes (Dec 6, 02:00). Never take them from the store. Read `ask_price` first, with `price` as a fallback until [BMC-60](BMC-60.md) rewrites the live listing. Then `pack_price` and `chats_price`.
* Revalidate every 30 seconds, like the free API routes.

**Broker box:** `POST /api/broker/ask` with `{ question }`. It's x402 like the listing routes, so reuse [BMC-43](BMC-43.md)'s payment code (`BrowserPurchaseActions` on Tyra's branch) and the wallet panel. Show what `GET /api/broker` returns if the call fails.

**Ledger link:** the HCS ledger topic is `HCS_LEDGER_TOPIC_ID` (`0.0.11744516`), [https://hashscan.io/testnet/topic/0.0.11744516](<https://hashscan.io/testnet/topic/0.0.11744516>). Link it. Don't show `ledgerTotals()` amounts.

**Sellers find the way in** through the header's Sell link (`/sell`). There's no `/start`.

**Components:** `EnsName`, `Price`, `SyntheticBadge`, `EmptyState`, `CopyCommand` from the UI kit ([BMC-37](BMC-37.md)).

**One-line MCP install:** add it once the buyer MCP ([BMC-23](BMC-23.md)) is published, as a small "Use it from your agent" box.

</details>

## Commit plan

1. `BMC-22: add /listings with cards from the store index and live ENS records`
2. `BMC-22: add search and the project and seller filters, with the live membership check`
3. `BMC-22: add the Broker box, paid through the wallet panel`
4. `BMC-22: empty, loading and error states; redirect /listing, /market and /buy to /listings; header links`

## Comments

**Kunal**, 2026-12-05 08:08 UTC:

> Dec 5 updates (Agent context §6, §7.16):
>
> * **Search:** use `GET /api/listings?q=` from BMC-61. It searches titles only, never bodies, so it's safe on a free page.
> * **Data:** the store is the index of listings, and every value shown (price, payTo, synthetic, project) is resolved live from ENS. Don't trust cached prices from the store.
> * **Each card** links to `/l/<name>` (BMC-39), where buying happens (BMC-43).
> * **Entry points:** add a "Start selling" link to `/start` (BMC-63) next to the listing grid, so sellers who land here find the way in.

**Kunal**, 2026-12-05 11:28 UTC:

> From BMC-20 (PR #19, Agent context §7.7): for the broker ledger panel on `/market`, use `readLedgerTopic(topicId, fetchFn?)` from `@buymychat/agents` with `HCS_LEDGER_TOPIC_ID` (`0.0.11744516`). It doesn't load the Hedera SDK, so it's safe in a server component. It returns §7.7 entries plus `{ seq, consensusAt }`, oldest first, and counts a resent entry once. Link each entry to HashScan and the topic itself to https://hashscan.io/testnet/topic/0.0.11744516. (Edited Dec 5: no team/outside split, because Kunal dropped `TEAM_ACCOUNT_IDS`.)

**Tyra**, 2026-12-05 12:57 UTC:

> Route decision: `/market` is public browse and search; no onboarding is required to view listings. Cards open `/l/<name>`. If a buyer selects Ask or Buy before browser setup, show the `/buy` setup steps inline and return them to the purchase. Sellers go directly to `/sell`; no `/start` route. This supersedes the earlier suggestion to link market visitors to `/start`.

**Kunal**, 2026-12-05 13:52 UTC:

> Search on `/market` (BMC-61, Agent context §7.4): `GET /api/listings?q=<text>` ranks by node titles only (`rankListings`, an OR over the words, best match first). `q` is at most 200 characters, and a blank `q` lists everything. `?project=` and `?owner=` filter too. Since it's the same app, call the shared function directly on the server.

**Kunal**, 2026-12-05 13:55 UTC:

> BMC-20 is merged (PR #19), so the HCS ledger is live. For the broker ledger panel, use `readLedgerTopic(HCS_LEDGER_TOPIC_ID)` for the entries and `ledgerTotals(entries)` for the numbers. Both come from `@buymychat/agents` and load no Hedera SDK. `ledgerTotals` returns `{ earn, spend, offchain_cost, net }` in tinybars (bigint; format with `hbar()`), with refunds counted as spends. Using these keeps the page in step with the P&L script. (Edited Dec 5: no team/outside split. Kunal dropped `TEAM_ACCOUNT_IDS`, and BMC-61's PR removes the `team` argument.)

**Tyra**, 2026-12-05 17:46 UTC:

> **What was implemented:**
> - Added the listing catalog, live ENS card data, and title search; `pnpm --filter @buymychat/web typecheck` passed.
>
> **Additional / changed from the issue:**
> - Kept `/listing` singular per the requested route; owner/project filters and the broker Ask box remain incomplete, while the page currently includes the broker ledger.
>
> **PR & adapted commit plan (In Progress; no PR opened):**
> - PR: none. Local branch: `tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`; base commit: `a6af340`; not pushed.
> - Commits: `305e8ed` (shared API helpers), `7cef12d` (catalog styles), `598d5ea` (catalog and search), `1c9f18f` (browse route redirects).

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). For this page: say **seller**, not creator. The creator filter is `?seller=` (BMC-49 renames the API's `?owner=`). Each card shows prices only for the products on sale: Ask (`ask_price`), Pack (`pack_price`) and Chats (`chats_price`). A missing price means not for sale (§7.8). UI copy: "Listings", never "market" or "Cloud store".

**Kunal**, 2026-12-05 18:47 UTC:

> Dec 6, projects and members (Kunal approved; Agent context §6). Membership is checked live:
>
> * With `?project=`, show only listings whose seller is in the project's `eth.buymychat.members` right now. Read it from ENS and cache it for 60 seconds.
> * Do the check in the shared function behind `GET /api/listings?project=` and `GET /api/p/<project>`, so the CLI and the MCP see the same list.
> * A removed member's listings leave the project view but stay on sale.
> * The header above a project filter shows its members. A project can have several owners, but we don't list them: ENS controls them.

**Kunal**, 2026-12-05 19:28 UTC:

> Dec 6, listing model (Kunal approved; Agent context §6): a listing may have **no project**. It still shows on `/listings` and in search, with no project tag. It never shows under a `?project=` filter.

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the page lives only at `/listings` (`/listing`, `/market` and `/buy` go or redirect), the filter is `?seller=` with `?owner=` still accepted, and the project tag comes from our store. The live membership check lives in the shared function. Cards show only priced products, and there are no revenue numbers, so no ledger totals: a HashScan link to the topic is fine. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:14 UTC:

> Updated Dec 6, 02:00: names and payouts. Every sale pays the seller name's address, so cards show the seller and never a separate payout account, and the page doesn't read `eth.buymychat.hedera_account`.
