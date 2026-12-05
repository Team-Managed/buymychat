# BMC-42: UX polish: states, mobile, accessibility, metadata

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-42-ux-polish-states-mobile-accessibility-metadata`
- **Linear:** https://linear.app/buymychat/issue/BMC-42/ux-polish-states-mobile-accessibility-metadata

A sweep across every page before the video and the submission. It adds no new pages.

"Every page" means landing (`/`), listings (`/listings`), each listing's page (`/l/<name>`) and sell (`/sell`), plus the wallet panel ([BMC-43](BMC-43.md)). `/market`, `/p/<project>`, `/a/<name>`, `/start`, `/sell/new`, `/wallet`, `/buy` and the fork tree are dropped (Agent context §7.12).

**Done when**

* Every page has loading, empty and error states. No blank screens, and no raw error text.
* Every page works at 375px wide with no horizontal scrolling.
* Keyboard navigation works everywhere and focus is always visible.
* Contrast passes WCAG AA in both themes, and motion respects reduced-motion settings.
* Every page has a title and description. The landing and listing pages have an Open Graph image showing the ENS name and the prices of the products on sale. There's a favicon.
* There's a custom 404 page and a custom error page.
* On mobile, Lighthouse scores 90 or more for performance, accessibility and best practices on `/`, `/listings` and one `/l/<name>` page.
* **Copy check:** every page and the wallet panel use the Agent context §9 names: seller, buyer, wallet, device, pocket, Connect, Disconnect, Top up, Import chats, "Your ENS name", listing, project, member, Ask, Pack, Chats, purchases, sales, Listings and Sell. None of these may appear in the UI:
  * creator, session, transcript, conversation, trajectory, training data, dataset
  * feature as an element (it's fine as plain English, as in "this listing covers one feature")
  * upload, fund, refill, "Add HBAR"
  * login, logout, "approve this browser"
  * market, store, "Cloud store"
  * revenue
  * fork, royalty, lineage (forks and royalties were dropped on Dec 5)

<details>
<summary>Agent notes</summary>


**Open Graph images:** use Next.js `opengraph-image` route files to generate them.

**Test like a judge:** use the deployed URL while logged out.

**Order:** do this after the landing page, the listings pages, `/sell` and the wallet panel exist. It's a sweep, not new work.

**Copy check:** grep `apps/web` for each word above, and read each page in the browser. Known spots on main today: `apps/web/app/page.tsx` says "forked knowledge packs can also pay royalties to upstream creators" and "verifiable, forkable knowledge packs with upstream royalties". `FeaturesIsometricBento.tsx` and `FeaturePixelScene.tsx` have a "royalty" scene ("A sale flows to the original creator and the new seller"), and a code comment in `HowItWorksBridge.tsx` describes a "royalty-bearing fork". Tyra's web-pages branch has more (listed in the Dec 6 comment on [BMC-63](BMC-63.md)).

**Fixes:** log anything that needs real rework as a new BMC issue, so this one doesn't grow.

</details>

## Commit plan

One commit per area, so each fix is easy to review:

1. `BMC-42: add loading, empty and error states`
2. `BMC-42: fix layouts at 375px`
3. `BMC-42: fix keyboard focus and contrast`
4. `BMC-42: add page metadata and Open Graph images`
5. `BMC-42: add custom 404 and error pages`
6. `BMC-42: use the agreed names in every page and the wallet panel`

## Comments

**Kunal**, 2026-12-05 17:23 UTC:

> Dec 5 page map (Kunal with Tyra): "every page" now means landing (`/`), listings (`/listings`), each listing's page (`/l/<name>`) and sell (`/sell`), plus the wallet panel (BMC-43). `/market`, `/p/<project>`, `/a/<name>`, `/start`, `/sell/new`, `/wallet`, `/buy` and the fork tree are dropped or folded in. Agent context §7.12.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). Add a copy check to the sweep: every page and the wallet panel use the §9 names: seller, buyer, wallet, pocket, Connect, Top up, Import chats, Ask, Pack, Chats and Listings. None of creator, session, transcript, training data, dataset, market or "Cloud store" may appear.

**Kunal**, 2026-12-05 20:08 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: "every page" is now `/`, `/listings`, `/l/<name>`, `/sell` and the wallet panel, and Lighthouse runs on `/listings` instead of `/market`. The copy check is in the description, with a longer banned list (feature as an element, upload, fund, refill, Add HBAR, login, logout, "approve this browser", trajectory, conversation, store, revenue, plus fork, royalty and lineage, which main's landing page still uses), and it has its own commit. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:09 UTC:

> The live landing page on `main` still promises royalties, which were dropped on Dec 5. The video shows this page, so this belongs before the **13:00 demo freeze**:
> - `apps/web/app/page.tsx:125`: "forked knowledge packs can also pay royalties to upstream creators" (it also says "Creators set their listing prices", which should be "Sellers")
> - `apps/web/app/page.tsx:145`: "Turn expired coding-agent sessions into verifiable, forkable knowledge packs with upstream royalties." The same line is in the footer on Tyra's branch (`SiteChrome.tsx`)
> - `apps/web/components/FeaturesIsometricBento.tsx:30` and `FeaturePixelScene.tsx:12`: the "royalty" scene, "A sale flows to the original creator and the new seller"
> - `apps/web/components/HowItWorksBridge.tsx:69` and `:100`: the "royalty-bearing fork" branch and its aria-label
>
> Suggested replacements:
> - the pricing line: "Sellers set a price for each product: Ask, Pack and Chats. Every sale pays the seller in full, with x402 on Hedera."
> - the royalty scene: a "purchases follow your wallet" or "withdraw" scene instead
>
> The `/kit` demo line about lineage is local-only, so it can wait for the copy check.
