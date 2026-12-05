# BMC-63: Web: /sell, the one seller page: set up, import, review, publish, my listings

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** UI, Face
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-63-web-sell-the-one-seller-page-set-up-import`
- **Linear:** https://linear.app/buymychat/issue/BMC-63/web-sell-the-one-seller-page-set-up-import-review-publish-my-listings

> [!IMPORTANT]
> **Dec 6 (Kunal):** names follow Agent context §9: seller, chat, import, listing. A listing is the unit for sale, and the seller chooses its scope (one feature, one fix, or a whole small project). Its label is set at the first import. A project is optional. The chat id comes from inside each file. Publish warns before it overwrites. **Dec 6, 02:00:** the seller's name is their own `<label>.buymychat.eth`, its address is locked to their wallet, and every sale pays that name, so there's no payout field. My listings gets Withdraw ([BMC-80](BMC-80.md)) and a Members box.

> [!IMPORTANT]
> **Rewritten Dec 5 (Kunal with Tyra):** `/sell` **is the only seller page.** The web app has three pages: landing, listings and sell (Agent context §7.12). `/start` and `/sell/new` are gone, and their steps live inside `/sell`. [BMC-62](BMC-62.md) (import and publish) is merged into this ticket. Onboarding is the wallet panel from [BMC-43](BMC-43.md), not a page.

A seller who only uses the website can sell end to end: get set up, import their chats, review what we found, publish, and come back to see their listings and sales, without installing anything.

The core promise: **raw chats never reach our server.** The browser reads the files, applies the redaction rules, and sends only rule-redacted text to our model routes. Drafts stay in the browser until the seller approves them (Agent context §7.16).

**Done when** `/sell` has the parts below. Each set-up step is skipped once it's done.

**Set up**

1. **Onboarding** opens the wallet panel ([BMC-43](BMC-43.md)), the same steps as every client: connect MetaMask, **Your ENS name**, connect this browser, top up. "Your ENS name" is the seller's own `<label>.buymychat.eth`: claim one free ([BMC-59](BMC-59.md)), or connect with the one you already have. Other ENS names aren't accepted. Its ETH address is set to this wallet at onboarding and locked, and every sale of every listing is paid to it.

**Sell**

2. **Import chats.** Pick or drop `.jsonl` files. On Chrome, a whole folder works too. Show where Claude Code keeps them (`~/.claude/projects/<project-folder>/`; `Cmd+Shift+.` shows hidden folders in the macOS picker). Every file is read in the browser.
   * The chat id comes from inside the file (Claude Code writes `sessionId` on every line), never from the file name. A file with no session id is refused with a plain message.
   * Show the chat list: title, date, turns, tokens.
   * Pick the listing to import into, or start a new one. For a new listing the seller types its **label** (the permanent ENS label, which is also its id, checked as a valid ENS label) and its **title** (which can be changed at any time). The label is set here, at the first import.
3. **Redaction review.** Show each chat before and after, with every removed span highlighted with its reason. The seller can add a redaction by selecting text, or restore a false positive. Turns the model couldn't check are marked "not AI-checked".
4. **Review.** Nodes grouped by listing, with their chats and their Decision, Dead end and Fix nodes. Each node shows its body and the quotes that will be published. Approve, reject, edit the title and body, and move nodes between listings ([BMC-79](BMC-79.md)). A list is enough.
   * Each chat has an **"Also sell the full chat"** option ([BMC-67](BMC-67.md)). It warns that the whole chat is sold, including any parts about other work. Each approved chat goes up in its own signed request, separate from the publish body (which stays capped at 512 KB). A listing's Chats total at most 4 MB.
5. **Price and publish.**
   * **Project (optional).** A solo seller can skip it. Only projects whose `eth.buymychat.members` list this seller are offered. The seller can also create a project, which makes them its first member. A listing label can't be a project's name, and a new project can't take a listing's name: both are refused with a plain message.
   * The Ask, Pack and Chats prices in USD, and tags. Leaving a price empty means that product isn't for sale.
   * No payout field. The page shows "Paid to <seller name>" (the name's locked address), and publish never writes `eth.buymychat.hedera_account`.
   * Preview the exact content that will be uploaded and the exact ENS records.
   * **Overwrite warning.** Publish replaces the whole listing. Before publishing, read the listing's published node ids from the free preview. If the server holds nodes this draft lacks, warn and ask the seller to confirm.
   * Publish signs `POST /api/publish` with the browser's device key (no popup), then writes the ENS records with MetaMask ([BMC-60](BMC-60.md)). If the upload fails, stop before any ENS write.
6. **Done.** The listing link (`/l/<name>`), a line to share, and the `buymychat` and MCP commands that do the same thing.

**My listings**

 7. The seller's listings (`GET /api/listings?seller=`, [BMC-61](BMC-61.md)). Each shows its status (published; "published, not priced" when the ENS records are missing; or not published), its project if it has one, the prices of the products on sale, and its sales (`GET /api/sales?seller=`), each with its HashScan link.
 8. **Change price** writes the ENS records through MetaMask ([BMC-60](BMC-60.md)).
 9. **Withdraw** a listing, or one chat from its Chats ([BMC-80](BMC-80.md)). It asks the seller to confirm first, then sends the signed `POST /api/withdraw`, and offers "Also clear the ENS records" as a MetaMask step.
10. **Members** box for each project this wallet owns: add or remove sellers. MetaMask signs the change, using [BMC-60](BMC-60.md)'s `membersCalls`. Copy: owners decide who's a member. Only members can publish into a project. Nobody is paid for being an owner or a member: each listing pays its own seller.

Drafts live in IndexedDB, so a reload or a closed tab doesn't lose work. A "Delete drafts" button clears them. Every part has empty, loading and error states ([BMC-42](BMC-42.md)).

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §6 (open market, projects and publish limits), §7.11 (model routes), §7.12 (pages), §7.15 (devices), §7.16 (every flow in every client) and §9 (names).

**Depends on:**

* the browser-safe vault code ([BMC-58](BMC-58.md), Tyra's PR [BMC-58: run vault parse, redact, sign and pay from the browser](https://linear.app/buymychat/review/bmc-58-run-vault-parse-redact-sign-and-pay-from-the-browser-d9735d51f467), merged): parse, rules, extraction objects, signing. Don't copy vault code into `apps/web`.
* the browser device and the wallet panel ([BMC-43](BMC-43.md)): they sign model calls and the publish
* listing records and `membersCalls` ([BMC-60](BMC-60.md))
* a name: the seller's own `<label>.buymychat.eth`, claimed ([BMC-59](BMC-59.md))
* the chat id from inside the file, in the shared parser ([BMC-49](BMC-49.md)): the hash of the source agent plus that agent's own session id
* moving nodes between listings and the label as id ([BMC-79](BMC-79.md)), withdraw ([BMC-80](BMC-80.md)), and the Chats pipeline ([BMC-67](BMC-67.md))

**Tyra's branch** (`tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`): the sell workbench in `apps/web/app/sell/` covers import, redaction review, review, publish and a seller dashboard. The Dec 6 comment about this branch, on this ticket, lists what has to change, mainly names, the chat id, the device-key publish signature and the `eth.buymychat.feature` record. It also has a payout account field (`payoutAccount` in the publish form's `recordInput`): remove it.

**Model calls** go to `/api/model/redact` and `/api/model/extract`, signed by the browser device, under the per-seller and global token caps (§7.11). Show the 503 and 422 errors in plain words ("daily limit reached, try tomorrow").

**Name check:** resolve the name's ETH address the same way the API does (viem `getEnsAddress` through the Universal Resolver on Sepolia, `packages/agents/src/auth.ts`), so the page and the API never disagree.

**The listing's root node:** create it from the title the seller types, the same way `vault ingest --feature-title` does on main today ([BMC-69](BMC-69.md)). Its node type is `feature` on main today, and [BMC-79](BMC-79.md) changes it to `listing`. It must be approved before publishing. The UI never calls it a feature.

**ENS records:** new code doesn't write `eth.buymychat.feature` or `eth.buymychat.hedera_account`. Sales are paid to the seller name's address.

**Overwrite warning:** one shared helper in `@buymychat/vault/core`, used by the web (here), the CLI ([BMC-64](BMC-64.md)) and the MCP ([BMC-65](BMC-65.md)). Whichever lands first writes it.

**Limits to show up front:** 512 KB per publish request (Chats go in their own requests, 4 MB per listing in total) and the per-seller listing cap (20 on main today; [BMC-79](BMC-79.md) raises it, proposed 100 per seller and 2,000 in the store). Split a big listing, or say plainly why it was refused.

**No server login.** "Who is this" is the connected wallet plus the browser device key. The page reads public data only (ENS, the store index, sales), so there's no login cookie to protect.

**Privacy copy** on the import step: "Your files stay in this browser. Only redacted text is sent for review."

**Demo:** this is scene 2 of the video ([BMC-35](BMC-35.md)). Keep the happy path fast.

**Components:** the UI kit ([BMC-37](BMC-37.md)): `EnsName`, `Price`, `SyntheticBadge`, `NodeTypeChip`, `StatTile`, `TxLink`, `CopyCommand`, `EmptyState`.

</details>

## Commit plan

 1. `BMC-63: /sell layout with onboarding, sell and my-listings sections`
 2. `BMC-63: onboarding through the wallet panel, with Your ENS name`
 3. `BMC-63: import chats in the browser, with the chat id from inside each file`
 4. `BMC-63: redaction review with spans, add and restore`
 5. `BMC-63: run extraction through the model routes; drafts in IndexedDB`
 6. `BMC-63: review: approve, reject, edit, move nodes, and also sell the full chat`
 7. `BMC-63: price and publish: optional project, overwrite warning, store upload, then ENS records`
 8. `BMC-63: my listings with status, prices and sales; change price; withdraw`
 9. `BMC-63: members box for projects this wallet owns`
10. `BMC-63: done screen, empty, loading and error states`

## Comments

**Tyra**, 2026-12-05 12:44 UTC:

> Route decision: skip a separate `/start` page. Sellers go directly to `/sell`; if setup is incomplete, show the connect, name, device approval, and funding steps inline, then show the creator dashboard when ready. “Sell a chat” opens `/sell/new`. Buyers go directly to `/buy`, and browsing stays at `/market`.

**Kunal**, 2026-12-05 13:52 UTC:

> The routes for `/sell` exist on BMC-61's branch (Agent context §7.4):
> * `GET /api/listings?owner=<ens>`: the creator's listings.
> * `GET /api/sales?owner=<ens>`: their sales, newest first, 50 per page, paged with `?before=`. Each row has `kind`, `amount` (tinybars), `payerAccount`, `txId` and `hashscan`.
>
> (Edited Dec 5: there's no `team` flag. Kunal dropped `TEAM_ACCOUNT_IDS`.)

**Tyra**, 2026-12-05 17:46 UTC:

> **What was implemented:**
> - Put seller setup, dashboard, and the upload-to-publish workbench on `/sell`, including graph approval, pricing, publish, ENS writes, retry, and completion; `pnpm --filter @buymychat/web typecheck` passed.
>
> **Additional / changed from the issue:**
> - `/sell/new` redirects to `/sell`; folder upload, redaction-span restore, draft deletion, price updates, and share commands remain incomplete. Publish uses the connected owner signature.
>
> **PR & adapted commit plan (In Progress; no PR opened):**
> - PR: none. Local branch: `tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`; base commit: `a6af340`; not pushed.
> - Commits: `fc55d24` (review and publish), `d238009` (creator dashboard), `c97281b` (keep seller flow on `/sell`).

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names and products (Kunal approved; Agent context §7.14, §9).
>
> * UI words: **seller**, "Your ENS name" (not "Creator ENS name"), **Import chats** (not "Bring a session in" or "Choose a transcript"), **chat** (not session or transcript).
> * At price and publish, the seller sets up to three prices: Ask, Pack and Chats. Leaving one empty means that product isn't for sale.
> * During review, each chat gets an "Also sell the full chat" option (BMC-67).

**Kunal**, 2026-12-05 18:47 UTC:

> Dec 6, projects and members (Kunal approved; Agent context §6):
>
> * **Price and publish step:** the seller picks a project where they're a member, or creates one, which makes them its first member. A project that doesn't list them isn't offered.
> * **My listings:** a **Members** box for each project this wallet owns, to add or remove sellers. MetaMask signs the change, using BMC-60's `membersCalls`.
> * **Copy:** owners decide who's a member. Only members can publish into a project. Nobody is paid for being an owner or a member: each listing pays its own seller.

**Kunal**, 2026-12-05 19:28 UTC:

> Dec 6, listing model (Kunal approved; Agent context §9, "How they relate"):
>
> * **Words:** there's no "feature" element. The page talks about **listings**: "Import chats into a listing", and the review groups nodes by listing. "Feature" appears only as plain English ("this listing covers one feature").
> * **Scope:** the seller chooses each listing's scope: one feature, one fix, or a whole small project. A project built in one chat can be a single listing.
> * **New listing:** the seller types its label (the permanent ENS label, which is also its id) and its title (which can change later). The label is checked as a valid ENS label.
> * **Project is optional** at publish. A solo seller can skip it. If one is picked, the seller must be a member.
> * **"Also sell the full chat":** warn that the whole chat is sold, including any parts about other work.
> * Moving nodes between listings during review comes after submission (BMC-79).

**Kunal**, 2026-12-05 20:07 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the title now says seller and import. Also new:
> * the chat id comes from inside the file, and a file with no id is refused
> * the label is set at the first import, and the project is optional (only projects that list this seller are offered, and a label can't collide with a project name)
> * the "Also sell the full chat" option warns about the whole chat, and each chat goes up in its own signed request
> * the overwrite warning before publish, Withdraw (BMC-80) and the Members box
>
> Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:07 UTC:

> Hi Tyra, a heads-up on `origin/tyra/bmc-22-bmc-39-bmc-43-bmc-63-web-pages`, which holds the work for BMC-22, BMC-39, BMC-43 and this ticket. It's 117 commits behind main, and its last commit is from Dec 5, 23:13 IST, so most of it predates the names we agreed that evening. Here's what doesn't match the updated descriptions yet:
>
> * **Forks and royalties:** the shared footer (`apps/web/components/SiteChrome.tsx`, shown on `/sell` too) says "Turn expired coding-agent sessions into verifiable, forkable knowledge packs with upstream royalties." Forks and royalties were dropped on Dec 5. The same line is also on main's landing page, so BMC-42's copy check covers that one.
> * **Routes:** `/listing`, `/market` and `/buy` exist next to `/listings`. The app has three pages only, so those go or redirect to `/listings` (BMC-22).
> * **Copy to change:**
>   * "Build your creator profile." → seller
>   * "Creator ENS name" → "Your ENS name"
>   * "Creator <name>" on cards and on `/l/<name>` → seller
>   * "Add HBAR" and "Create pocket and add HBAR" → Top up
>   * "Approve this browser…" → Connect
>   * "Approve the feature…", "Listing title becomes the feature node title", "Feature <id>" and "FEATURE / LISTING TITLE" → listing
> * **ENS record:** `apps/web/app/sell/sell-workbench.tsx` and `apps/web/lib/sell-ens.ts` write `eth.buymychat.feature`. New code doesn't write it.
> * **Chat id:** it comes from the file name (`sourceName.replace(/\.jsonl$/i, "")`), and the source is guessed from "claude" in the file name. Claude Code names its files by id, and the agreed rule is to read the session id from inside the file and refuse a file that has none.
> * **Publish signature:** publish is signed with MetaMask (`signPublish(body, metaMaskTypedDataSigner(account))`) instead of the browser's device key. Every client is a device, so the browser key signs it (BMC-43).
> * **Buying without a name:** buying fails with "Approve this browser with an ENS name on the listing before buying." The new onboarding has the wallet panel walk the buyer through claiming a free `<label>.buymychat.eth` instead (BMC-43). Since 02:00, only `*.buymychat.eth` names are accepted.
> * **One branch, four tickets:** AGENTS.md asks for one branch and one PR per ticket. Splitting it per ticket, rebased on main, would make each review smaller.
>
> The updated descriptions of BMC-22, BMC-39, BMC-43 and this ticket spell out the target. Thanks for all the work on these pages.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts. "Your ENS name" now means the seller's own `<label>.buymychat.eth`, claimed or already held; other ENS names aren't accepted. Its address is locked to the wallet, and every sale pays it. So publish has no payout field, shows "Paid to <seller name>", and never writes `eth.buymychat.hedera_account`. The `payoutAccount` field on Tyra's branch goes.
