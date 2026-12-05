# BMC-68: Landing page: live stats and live ENS names

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-68-landing-page-live-stats-and-live-ens-names`
- **Linear:** https://linear.app/buymychat/issue/BMC-68/landing-page-live-stats-and-live-ens-names

> [!IMPORTANT]
> **Dec 6 (Kunal):** no revenue numbers in the product UI. The landing stats show sales counts and HashScan links, never revenue or "paid to sellers" totals. Revenue wording lives only in the README, the demo video and the submission, with our own test buys labeled as ours.

The landing page from [BMC-38](BMC-38.md) (PR [BMC-38: Build the landing page](https://linear.app/buymychat/review/bmc-38-build-the-landing-page-f7befd571c86)) is live without the parts that prove the market is real. This issue adds them, so judges see real activity on the first page they open.

**Done when** `/` also has:

* **Live stats:** the number of published listings, the number of sales, and the latest sale with its HashScan link, plus a HashScan link to the HCS ledger topic as the proof. No revenue, no amounts paid, and no made-up numbers. Tile labels say exactly what they count ("Listings", "Sales"). If a figure is zero or its source is down, show `EmptyState` for that tile and never block the page.
* **"Every listing is an ENS name":** a few live listing names, each linking to its `/l/<name>` page, with `SyntheticBadge` wherever `synthetic` is true.
* Copy in these sections uses the Agent context §9 names: seller, buyer, chat, and the products Ask, Pack and Chats. The page's links go to `/listings` and `/sell`, and its buttons say Listings and Sell.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §7.12 (routes and data sources), §4 rule 8 (only measured claims), §9 (names), and the [BMC-38](BMC-38.md) description (it has the original "Live stats" and "Every listing is an ENS name" items).

**Where:** `apps/web/app/page.tsx`. It's a server component with `revalidate = 45`. Put each section between the "How it works" and "Use it from anywhere" sections.

**Data:**

* Listings: call the same function that backs `GET /api/listings` directly on the server (§7.12), not over HTTP.
* Sales count and the latest sale: the shared function behind `GET /api/sales` ([BMC-61](BMC-61.md)), called directly on the server. Each row has a `hashscan` link.
* HCS ledger topic: `HCS_LEDGER_TOPIC_ID` from [BMC-20](BMC-20.md) (PR [BMC-20: HCS ledger topic for every earn and spend](https://linear.app/buymychat/review/bmc-20-hcs-ledger-topic-for-every-earn-and-spend-83688b605377)). Link the topic on HashScan. Don't show `ledgerTotals()` amounts.
* Our own test buys are counted with everyone else's, because there's no team/outside split (`TEAM_ACCOUNT_IDS` is dropped, Kunal, Dec 5). So nothing on the page may suggest the sales come from outside buyers.
* Use the shared components `StatTile` (source store or HCS), `EmptyState`, `EnsName`, `TxLink` and `SyntheticBadge` from `apps/web/components/ui/`.

</details>

## Commit plan

1. `BMC-68: add the live stats strip: listings, sales and the latest sale`
2. `BMC-68: add live ENS listing names`

## Comments

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra): the landing page's links go to `/listings` (not `/market`) and `/sell`. The web app has three pages: landing, listings and sell, with wallet setup as a panel (Agent context §7.12).

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). Landing copy uses **seller**, **buyer** and **chat**, and the products **Ask**, **Pack** and **Chats**. Never creator, session, transcript, training data, dataset or "Cloud store". The buttons say Listings and Sell.

**Kunal**, 2026-12-05 20:08 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the stats are now listings, sales counts, the latest sale and the HCS topic link on HashScan, with no revenue or "paid to sellers" totals (revenue wording stays in the README, video and submission). The landing copy names are folded in, and the commit plan uses `BMC-68:` instead of the `BMC-<n>` placeholder. Older comments are folded in; where they disagree, the description wins.
