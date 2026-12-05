# BMC-39: Listing page at /l/<name>: live ENS records, graph preview and buying

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-39-listing-page-at-lname-live-ens-records-graph`
- **Linear:** https://linear.app/buymychat/issue/BMC-39/listing-page-at-lname-live-ens-records-graph-preview-and-buying

> [!IMPORTANT]
> **Dec 6 (Kunal):** the page is about a **listing**, and "feature" appears only as plain English. A listing may have no project. Its project tag comes from our store and shows only while the seller is still a member. Each product (Ask, Pack, Chats) shows its price and button only when it has a price. Names follow Agent context §9.

> [!IMPORTANT]
> **Dec 5, second update (Kunal with Tyra): three pages.** The web app has landing, listings and sell (Agent context §7.12). The agent page `/a/<name>` is dropped: the Broker is the box on `/listings` ([BMC-22](BMC-22.md)), and a seller's listings are `/listings?seller=`. Forks are dropped too (§7.9), so there's no parent or lineage on this page. The project tag links to `/listings?project=`, because the project page ([BMC-52](BMC-52.md)) is canceled.

> [!IMPORTANT]
> **Rewritten Dec 5.** Since [BMC-47](BMC-47.md) and [BMC-48](BMC-48.md) everything is served from one hosted app, and the local graph explorer ([BMC-17](BMC-17.md)) is canceled. This page is where judges and buyers **see the graph**: titles and edges only, never bodies. Buying happens here too ([BMC-43](BMC-43.md)).

Every listing gets a page. This is where ENS stops being cosmetic: each page is built live from the listing's ENS records.

**Done when**

`/l/<listing-name>` shows:

* The ENS name, the seller (linked to `/listings?seller=`), and "Paid to <seller name>": every sale pays the seller name's address. There's no per-listing payout account to show.
* The project tag, only when the listing has one. It comes from our store (checked at publish) and shows only while the seller is still a member of that project. It's never read from the listing's own `eth.buymychat.project` record. It links to `/listings?project=`.
* The prices of the products on sale (Ask, Pack and Chats), the tags, and the synthetic badge where it applies. A missing price means that product isn't for sale, so it isn't shown. Prices and synthetic come live from ENS.
* **A read-only graph** of the listing's approved nodes, from `/api/l/<name>/preview`: titles and types (Decision, Dead end, Fix) and the edges between them, drawn with React Flow or as a grouped list on small screens. Titles only, never bodies.
* **The Chats datasheet**, free, when Chats is on sale ([BMC-67](BMC-67.md)).
* **Buy here:** Ask, Buy Pack and Buy Chats buttons, from [BMC-43](BMC-43.md). Each one shows only when its product has a price. Without a ready wallet, a click opens the wallet panel's onboarding.
* **"Use it from anywhere":** copyable snippets for the same listing from the CLI (`buymychat ask <name> "..."`, `buymychat buy <name> pack`), the MCP (`ask({ question, listing })`, `buy({ listing, product: "pack" })`) and any x402 agent (`curl` showing the 402 response and the paid retry). Show only the snippets for products on sale.
* Recent sales from `GET /api/sales?listing=` ([BMC-61](BMC-61.md)), each with its HashScan link. No revenue totals.
* A raw "ENS records" table listing every text record read from the resolver, plus the resolver address with a Sepolia Etherscan link. This is for judges.

The page:

* Renders from live data, with no hard-coded names.
* Shows a friendly 404 for names that don't exist, and a "not published yet" state when the ENS name exists but `/preview` returns 404.
* Shows "withdrawn" for a withdrawn listing, with no buy buttons ([BMC-80](BMC-80.md)).

<details>
<summary>Agent notes</summary>


**Where:** `apps/web/app/l/[name]/page.tsx`. A first version is on Tyra's branch `tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages` (commit `a12d376`). It still says "Creator" and reads the seller from `preview.feature.owner`, and it leaves out the raw ENS records table (on request, per Tyra's comment). Check with Kunal before dropping the table, because the ENS prize needs it.

**Data:**

* ENS: viem on Sepolia through the Universal Resolver, the same lookup as `packages/agents/src/auth.ts`. Record keys are in Agent context §7.8. Read `ask_price` first, with `price` as a fallback until [BMC-60](BMC-60.md) rewrites the live listing. Then `pack_price` and `chats_price`. The payee is the seller name's ETH address. Don't read or show `eth.buymychat.hedera_account`: that record goes (Dec 6, 02:00).
* Titles and edges: call the free preview function directly on the server (it's in the same app, §7.12). Outside callers use the HTTP route.
* Project tag: from the store, through the same shared function as `/listings` ([BMC-22](BMC-22.md)), which checks membership live against the project's `eth.buymychat.members`.
* Sales and listings: [BMC-61](BMC-61.md)'s routes. Until they exist, show an empty state rather than invented numbers.

**The graph** replaces the public half of [BMC-17](BMC-17.md). Use `@xyflow/react`. It only takes titles, types and edges as input, so it can never show a body by mistake. Add a test that the page's data has no `body` field.

**Caching:** revalidate every 30 seconds, so a newly published listing shows up quickly (matches §7.4).

**Components:** `EnsName`, `TxLink`, `Price`, `SyntheticBadge`, `NodeTypeChip`, `CopyCommand` from the UI kit ([BMC-37](BMC-37.md)).

</details>

## Commit plan

1. `BMC-39: listing data loader (ENS, store, preview, sales)`
2. `BMC-39: listing page layout with prices, project and badges`
3. `BMC-39: read-only graph of node titles and edges`
4. `BMC-39: Chats datasheet, buy buttons for priced products, and use-it-from-anywhere snippets`
5. `BMC-39: recent sales and raw ENS records table`
6. `BMC-39: not-found, not-published and withdrawn states`

## Comments

**Kunal**, 2026-12-05 10:12 UTC:

> From BMC-15: the broker's page (`/a/broker.buymychat.eth`) can read its profit and loss from `GET /api/broker/ledger`, which is free. It returns `{ entries, totals: { token: "HBAR", earn, spend, offchain_cost, net } }`. Each spend has a `txId` for a HashScan link. Offchain costs (OpenAI) have no `txId`; show them as costs without a link.

**Kunal**, 2026-12-05 13:52 UTC:

> For "Recent sales" on `/l/<name>` and earnings on `/a/<name>` (BMC-61, Agent context §7.4):
> * `GET /api/sales?listing=<name>` for a listing.
> * `GET /api/sales?owner=<name>` for a creator.
>
> Rows are newest first and carry a `hashscan` link. On the broker's page, `"broker"` rows are what buyers paid it, and the `"ask"` rows paid by the broker account are what it spent. (Edited Dec 5: there's no `team` flag. Kunal dropped `TEAM_ACCOUNT_IDS`.)

**Kunal**, 2026-12-05 13:55 UTC:

> For the broker's profit and loss on `/a/broker.buymychat.eth`: BMC-20 is merged, so use `readLedgerTopic` with `ledgerTotals(entries)` from `@buymychat/agents`. It returns earn, spend, offchain cost and net in tinybars, the same numbers as the P&L script. Use `GET /api/sales` for per-sale rows, and the HCS topic link (https://hashscan.io/testnet/topic/0.0.11744516) as the proof. (Edited Dec 5: no `team` argument and no outside split. Kunal dropped `TEAM_ACCOUNT_IDS`, and BMC-61's PR removes it from `ledgerTotals`.)

**Tyra**, 2026-12-05 17:46 UTC:

> **What was implemented:**
> - Added the listing detail view with a titles-only graph sample, browser Ask/Pack, recent sales, and purchase refresh; `pnpm --filter @buymychat/web typecheck` passed.
>
> **Additional / changed from the issue:**
> - Omitted the raw ENS table per request; CLI/MCP/curl snippets, creator/project filters, and a distinct not-published state remain incomplete.
>
> **PR & adapted commit plan (In Progress; no PR opened):**
> - PR: none. Local branch: `tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`; base commit: `a6af340`; not pushed.
> - Commits: `a12d376` (listing detail and recent sales).

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names and products (Kunal approved; Agent context §7.8, §7.14, §9). A listing sells up to three products: **Ask**, **Pack** and **Chats**. Show a button only for a product that has a price (`ask_price`, `pack_price`, `chats_price`). Chats gets the free datasheet and a Buy Chats button (BMC-67). Say **seller**, not creator, and link the seller to `/listings?seller=`.

**Kunal**, 2026-12-05 19:29 UTC:

> Dec 6, listing model (Kunal approved; Agent context §9): the page is about a **listing**. "Feature" appears only as plain English. A listing may have **no project**, and then the project tag is simply not shown.

**Kunal**, 2026-12-05 20:05 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the page now says seller (`/listings?seller=`), and the project tag comes from our store, shown only when set and while the seller is a member. Prices and the Ask / Buy Pack / Buy Chats buttons show only when priced. Also new: the Chats datasheet, the MCP snippet `buy({ listing, product: "pack" })`, withdrawn and paused states (BMC-80), and "Every listing gets a page". Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts. The page shows "Paid to <seller name>" (the seller name's locked address) and no per-listing payout account; `eth.buymychat.hedera_account` goes. The "paused" state is removed, because BMC-80 no longer pauses.
