# BMC-38: Landing page at /

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** UI, Face
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-38-landing-page-at`
- **Linear:** https://linear.app/buymychat/issue/BMC-38/landing-page-at

> [!IMPORTANT]
> **Dec 5 update: open market.**
>
> * New copy: any creator can sell sessions from projects they own. Teammates publish into one project under their own names, and each is paid for their own work.
> * Say plainly that this week's listings come from our own build chats, plus labeled synthetic ones.
> * Add an FAQ entry: "Can my team sell together?" Yes, as project members.

> [!IMPORTANT]
> **Dec 5 update (cloud store,** [BMC-47](BMC-47.md)). Copy changes:
>
> * The three steps are "ingest and redact", "approve and publish", "sell to agents".
> * Answer to "what leaves my machine": raw transcripts never do. Only the approved, redacted nodes and short quotes you publish are stored in the cloud. During ingest, text that has already passed the exact redaction rules goes through our API to the redaction model, and it isn't stored.
> * Selling whole redacted transcripts as training data is a separate, opt-in path. Its wording follows [BMC-50](BMC-50.md).

The live URL is the first thing judges open, and ENS requires a live demo. The landing page explains BuyMyChat on one screen, and proves it's real with live numbers.

**Done when** `/` has:

* **Hero:** the hook ("Claude Code deletes your sessions after 30 days. Sell them first.") and the pitch line, with two calls to action: copy the MCP install command, and browse the market.
* **Live stats:** the number of listings (from ENS); total paid to creators and the broker's revenue (from HCS); the number of outside payers; and the latest sale, with its HashScan link. No made-up numbers. If a figure is zero or unavailable, show an empty state.
* **How it works**, in three steps: ingest and redact, approve, sell to agents. Use real screenshots or a short loop from the creator studio.
* **For creators:** what stays on your machine, what you earn, and how royalties work.
* **For agents:** one-line install, pay per question, a spend cap.
* **Lineage and royalties:** a diagram, linking to a fork tree.
* **"Every listing is an ENS name":** a few live names, each linking to its page.
* **FAQ:** what leaves my machine, what "synthetic" means, how pricing works, and which chains we use.
* **Footer:** links to the GitHub repo, ETHGlobal Agentic Markets, the broker's account on HashScan, and the parent ENS name.
* It works on mobile and in both themes.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.12 (routes and data sources) and section 4, rule 8 (only claims we've measured).

**Where:** `apps/web/app/page.tsx`, with one component per section in `apps/web/app/(marketing)/`. Use server components for data.

**Data:**

* ENS via `listListings()` ([BMC-16](BMC-16.md)).
* HCS via the mirror-node helpers ([BMC-20](BMC-20.md)).
* Revalidate every 30 to 60 seconds.
* If a source is down, render that section's empty state. Never block the whole page.

**Copy rules:**

* No claims about token or time savings unless [BMC-32](BMC-32.md) measured them. If it did, quote the measured numbers.
* Never call the demo personas experts.
* Say plainly that this week's listings come from our own build chats, plus clearly labeled synthetic data.

**Routing:** the market moves from `/` to `/market` ([BMC-22](BMC-22.md) is updated to match).

**Screenshots:** take them from the creator studio once it exists. Until then, use placeholders that are clearly labeled as such.

**Check:** Lighthouse on mobile scores 90 or more for performance and accessibility.

</details>

### Commit plan

1. `BMC-38: add data helpers for live stats`
2. `BMC-38: add hero with hook and calls to action`
3. `BMC-38: add live stats strip`
4. `BMC-38: add how-it-works section`
5. `BMC-38: add creators and agents sections`
6. `BMC-38: add lineage explainer and live ENS names`
7. `BMC-38: add FAQ and footer`

## Comments

**Kunal**, 2026-12-05 08:08 UTC:

> Dec 5: Kunal decided that a user can onboard, sell and buy from any one client (Agent context §7.16). The landing page should say so:
>
> * A **"Use it from anywhere"** section with four short cards:
>   * **Web:** upload chats and buy in the browser
>   * **CLI:** `npx buymychat`
>   * **MCP:** a one-line config for Claude Code
>   * **Any x402 agent:** call the API directly
> * The CLI and MCP lines come from BMC-64 and BMC-65. Until those ship, show the repo command.
> * Two main buttons: **Start selling** → `/start` (BMC-63), and **Browse the market** → `/market`.
> * The privacy line, said plainly: "Your raw chats never reach our servers. Only reviewed, redacted content is published."
> * The studio pages are gone (BMC-40 and BMC-17 are canceled), so don't link `/studio`.

**Tyra**, 2026-12-05 08:13 UTC:

> **What was implemented:**
> - Added the hero, feature illustrations, horizontal how-it-works bridge, FAQs and footer; web typecheck/build pass, local page returned 200, `pnpm test`: governed 1/1 passed and wallet 13/16 passed (three Windows permission-mode failures).
>
> **Additional / changed from the issue:**
> - This is the visual landing-page scope; live ENS/HCS stats and studio screenshots are not included. PR #14 currently targets `main` and includes BMC-37's six commits, so it is not stacked on PR #13.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - [PR #14](https://github.com/Team-Managed/buymychat/pull/14): `tyra/bmc-38-landing-page-at-updated` -> `main`
> - Commits: `45e9546` (tokens and fonts), `0634809` (brand assets), `427e201` (base components), `9c0e28a` (domain components), `1ec8c1c` (utility components), `5a04ffe` (kit page and guide), `7134a37` (hero), `5bfc020` (feature illustrations), `4109cdd` (how-it-works bridge), `7b32111` (FAQ and footer), `efe09bf` (landing-page build setup).

**Kunal**, 2026-12-05 13:59 UTC:

> **Review of PR #14 against the Dec 5 comment (Kunal's review session, Claude Code)**
>
> I pushed five small commits to Tyra's branch:
>
> * `6cb1b8d`: **Start selling** → `/start` and **Browse the market** → `/market`. The privacy line sits under the hero buttons. The four `/studio` links are gone from the nav, hero and footer, and so is "Lineage tree", which pointed at `/market`.
> * `49e91ec`: `npx buymychat` and `pnpm dlx @buymychat/mcp` pointed at private, unpublished packages. The CLI card now shows the repo clone command until BMC-64 ships. The MCP card says "Coming soon" until BMC-65.
> * `b6e2305`: the "What leaves my machine?" answer now says that rule-redacted text goes through our API to the redaction model and isn't stored (§7.16). It also adds "Can my team sell together?".
> * `a9d5ba7`: the footer's broker HashScan link reads `BROKER_ACCOUNT_ID`. It was hard-coded to `null`.
> * `f267fd2`: the hero uses the 30-day hook from the Done-when list.
>
> **Checks:** build and `tsc` pass. The Vercel preview shows every change, including the broker link (`0.0.11702582`). A test merge of #13 and then #14 into `main` has no conflicts.
>
> **Moved out:** live stats and live ENS names are now **BMC-68**, along with pausing the off-screen canvas loops.
>
> **Left for Tyra (small):** about 60 CSS rules from dropped sections are dead (stats, lineage, listings, terminal). The Antigravity logo is a 1440px PNG.
>
> `/start` and `/market` return 404 until BMC-63 and BMC-22 land.

**Kunal**, 2026-12-05 14:14 UTC:

> **Merged:** PR #14 → `main` as `5b968e1`, with a merge commit, on Dec 5, right after #13 and after Kunal checked the preview. It deploys production at https://buymychat.vercel.app.
>
> Five more review fixes went in before the merge, on top of the five listed above:
> * `55fcaa2`: feature row 05 and the chains FAQ now say only what the ParticleCS demo does: a governed account guards one demo name's records. The "name transfer rejected on-chain" claim is gone, because the account can't hold the name (§5).
> * `809d621`: the pixel canvases draw only while they're on screen (`components/animate-when-visible.ts`). Before, nine `requestAnimationFrame` loops ran forever.
> * `257bae8`: "How it works" uses the issue's three steps: ingest and redact, approve and publish, sell to agents.
> * `39bab60` and `febda99`: the logo pill animates with `element.animate()`, and the `gsap` dependency is removed.
>
> Still open, in **BMC-68**: live stats from ENS and HCS, and live listing names. `/start` and `/market` return 404 until BMC-63 and BMC-22 land.
