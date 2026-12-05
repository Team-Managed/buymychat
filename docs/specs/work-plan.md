# Work plan to submission (Sun Dec 6)

Exported from Linear (https://linear.app/buymychat/document/work-plan-to-submission-sun-dec-6-aa0aae3de013). Last edited there on 2026-12-05.

> [!IMPORTANT]
> Written Sat Dec 5 at midnight IST. **Updated Sun Dec 6, about 01:45, after Kunal's decisions:** nothing waits until after submission, because the codebase freezes when we submit. Everyone onboards with their own `<label>.buymychat.eth`, whose address is their wallet, set once and locked, and every sale pays the seller's name (02:00). Revenue wording stays in the README, video and submission only. Every finding from the "Plan fixes" review is decided (below). Each track is one session: one ticket at a time, each in its own worktree and Herdr space. Kunal and Tyra start the sessions.

## Times (IST, Sunday)

| When | What |
| -- | -- |
| Now to 04:00 | Track A merges [BMC-49](issues/BMC-49.md)'s **rename PR** (PR 1). It hadn't started at 01:30. Every other branch rebases onto `main` once, after it lands. |
| 04:00 to 13:00 | All tracks build in parallel (below). |
| By 10:00 | Kunal posts our listings to other teams ([BMC-24](issues/BMC-24.md)), pointing buyers at the broker, as soon as buying works from the MCP ([BMC-23](issues/BMC-23.md)) or the web ([BMC-43](issues/BMC-43.md)). |
| 13:00 | **Demo freeze:** everything the video shows is merged. Only fixes to it after this. |
| 13:00 to 16:00 | Record the video ([BMC-35](issues/BMC-35.md)), finish the README ([BMC-34](issues/BMC-34.md)) and the specs export ([BMC-45](issues/BMC-45.md)). |
| 17:00 | **Everything else merged.** Nothing is left for after submission. |
| **18:00** | **Submit** ([BMC-36](issues/BMC-36.md)). |
| 22:30 | Hard deadline. No commits after this until prizes are paid. |

## What must ship

Every ticket below ships today. The tiers only set the cut order: if time runs out, a cut ticket doesn't ship at all.

**Must** (the prizes and the demo):

* Buying on the web: the wallet panel, which is everyone's onboarding ([BMC-43](issues/BMC-43.md)), the listing page ([BMC-39](issues/BMC-39.md)) and the listings page ([BMC-22](issues/BMC-22.md)). The ENS prize needs this live demo.
* Free names ([BMC-59](issues/BMC-59.md)). Everyone's onboarding gets a name here, so nobody new can buy without it.
* The buyer MCP ([BMC-23](issues/BMC-23.md)), which is how other teams' agents buy.
* [BMC-49](issues/BMC-49.md)'s rename PR, which everything else builds on.
* Listing records written from the seller's own wallet ([BMC-60](issues/BMC-60.md)): the live listing's `ask_price`, our project's `members` record, and sales paid to the seller name's address instead of the per-listing payout record.
* Importing chats from git worktrees ([BMC-78](issues/BMC-78.md) part 1). Most of our feature chats live there, and [BMC-24](issues/BMC-24.md) publishes each feature as its own listing.
* Outside buyers and one paid broker call on the live site ([BMC-24](issues/BMC-24.md)).
* README, video, specs in the repo and the submission ([BMC-34](issues/BMC-34.md), [BMC-35](issues/BMC-35.md), [BMC-45](issues/BMC-45.md), [BMC-36](issues/BMC-36.md)).

**Should:**

* Chats on sale ([BMC-49](issues/BMC-49.md)'s second PR) and Chats in every client ([BMC-67](issues/BMC-67.md)).
* The sell page, end to end in the browser ([BMC-63](issues/BMC-63.md)), the CLI ([BMC-64](issues/BMC-64.md)) and the seller MCP ([BMC-65](issues/BMC-65.md)).
* Download again ([BMC-76](issues/BMC-76.md)), and withdraw ([BMC-80](issues/BMC-80.md)).
* The full listing model: import once, move nodes between listings in review, the label as the id, resumable imports, higher caps ([BMC-79](issues/BMC-79.md)), and publish refusing a listing without its top node ([BMC-72](issues/BMC-72.md)).
* The planning chat as its own listing ([BMC-26](issues/BMC-26.md)), and UX polish with the copy check ([BMC-42](issues/BMC-42.md)).

**Could** (cut these first):

* Pack as a skill ([BMC-77](issues/BMC-77.md)), the Codex and Antigravity adapters (the rest of [BMC-78](issues/BMC-78.md)), adaptive broker pricing ([BMC-21](issues/BMC-21.md)), ERC-8004 ([BMC-29](issues/BMC-29.md)), landing stats ([BMC-68](issues/BMC-68.md)), dummy chats and the Review Panel ([BMC-27](issues/BMC-27.md), [BMC-31](issues/BMC-31.md)), the benchmark ([BMC-32](issues/BMC-32.md)), mainnet ([BMC-33](issues/BMC-33.md)).

## Tracks

| Track | Tickets, in order | Starts | Watch out for |
| -- | -- | -- | -- |
| **A. Rename and Chats** | [BMC-49](issues/BMC-49.md) PR 1: the rename, the chat id, the fork leftovers, the `?owner=` alias and the `ask_price` fallback. Then PR 2: Chats on sale | Now | PR 1 merged by 04:00, on its own. Migration 006 goes live with the deploy, with Kunal's OK. Reopen [BMC-49](issues/BMC-49.md) after PR 1 (Linear closes it on the first merge). Tell Kunal when it's merged, so the other tracks rebase. |
| **B. Web (Tyra)** | [BMC-43](issues/BMC-43.md), then [BMC-39](issues/BMC-39.md), [BMC-22](issues/BMC-22.md), [BMC-63](issues/BMC-63.md), the web parts of [BMC-67](issues/BMC-67.md), then [BMC-42](issues/BMC-42.md) | Now | One branch and one PR per ticket. Rebase once, after A's PR 1. Page copy uses the §9 names; [BMC-63](issues/BMC-63.md) has a comment listing the old copy and extra routes found on the current branch. |
| **C. MCP** | [BMC-23](issues/BMC-23.md), then [BMC-65](issues/BMC-65.md) | Now | New package, so new names from the start. Rebase after A's PR 1. |
| **D. CLI** | [BMC-64](issues/BMC-64.md) | After A's PR 1 | It owns every command rename except `chats export` and `chats approve` ([BMC-49](issues/BMC-49.md)). `vault` stays as an alias. |
| **E. Purchases** | [BMC-76](issues/BMC-76.md), then [BMC-80](issues/BMC-80.md), then [BMC-77](issues/BMC-77.md) | After A's PR 1 | Migrations 007 ([BMC-76](issues/BMC-76.md)) and 010 ([BMC-80](issues/BMC-80.md)). |
| **F. ENS and names** | [BMC-59](issues/BMC-59.md) (now), then [BMC-60](issues/BMC-60.md) (after A's PR 1) | Now | On-chain steps need Kunal's OK for each transaction: the registrar role for free names, the live listing's `ask_price` (write it before the code reads it), our project's `members`, locking our names' addresses, and the broker name's address. Check first whether Blocky402 accepts a wallet address as payTo; if not, look up its `0.0.x` account on the mirror node. Migrations 008 and 009. |
| **G. Import and the listing model** | [BMC-78](issues/BMC-78.md) part 1 (worktrees and subfolders), then [BMC-79](issues/BMC-79.md), then [BMC-72](issues/BMC-72.md) | After A's PR 1 | [BMC-24](issues/BMC-24.md) needs part 1 by 10:00. Migration 011. |
| **H. Chats everywhere** | The CLI and MCP parts of [BMC-67](issues/BMC-67.md) | After A's PR 2 | The web part is in track B. |
| **I. Stretch** | The rest of [BMC-78](issues/BMC-78.md), then [BMC-21](issues/BMC-21.md), [BMC-29](issues/BMC-29.md), [BMC-68](issues/BMC-68.md), [BMC-27](issues/BMC-27.md), [BMC-31](issues/BMC-31.md), [BMC-32](issues/BMC-32.md), [BMC-33](issues/BMC-33.md) | Only if A to H are on track by 10:00 | — |
| **Kunal** (not an agent) | Post to teams ([BMC-24](issues/BMC-24.md)); approvals (migrations 006 to 011, ENS transactions, the npm publish); raise `MODEL_DAILY_INPUT_TOKENS` in Vercel for the planning chat ([BMC-26](issues/BMC-26.md)); set `cleanupPeriodDays` so our chats aren't deleted ([BMC-6](issues/BMC-6.md)); the video ([BMC-35](issues/BMC-35.md)); submit ([BMC-36](issues/BMC-36.md)) | — | — |
| **Coordination session** | The repo docs on [BMC-34](issues/BMC-34.md)'s branch, the specs export ([BMC-45](issues/BMC-45.md)), and keeping Linear and the Agent context doc in step | — | — |

The "Plan fixes" session's list was decided in the coordination session on Dec 6, so that session has nothing left to do.

## Decisions (Kunal, Dec 6)

**The model** (Agent context §9, "How they relate"):

* **A listing is the unit for sale.** The seller chooses its scope: one feature, one fix, or a whole small project. "Feature" is plain English only. A listing's label is its id from the first import, and it's a draft until it's published.
* **A project is optional.** When a listing names one, the seller must be a member. Pages show a listing's project from our store, only while the seller is still a member.
* **Each chat is stored once** and linked to every listing that uses it. A chat's id is a hash of its source agent plus the session id read inside the file, never the file name ([BMC-49](issues/BMC-49.md)).
* **One seller per listing,** paid at the seller name's address. There are no shared team payout accounts.
* **Everything in the model ships today** ([BMC-79](issues/BMC-79.md)): import a chat once and move nodes between listings in review, the label as the id in storage and in the signed publish message, resumable imports that read only new messages, and higher publish caps.

**Names and payouts** (Kunal, 02:00): everyone, buyer or seller, onboards in every client by connecting MetaMask, claiming their own `<label>.buymychat.eth` for one signature (our server registers it), connecting this device and topping up. Own ENS names such as `alice.eth` aren't supported. The name's ETH address is the user's wallet, set at onboarding and locked, so neither the user nor a device can change it. Every sale of every listing pays the seller's name, so the per-listing payout record `eth.buymychat.hedera_account` goes. Free names don't expire and a label is never re-issued, so a name can't change hands in a way that redirects sales. Once payouts use the name's address, the ParticleCS guard protects them too. Only plain x402 agents buy without a name.

**Revenue wording:** only in the README's economic model, the video and the submission, with our own test buys labeled as ours. No revenue numbers in the UI.

**Edge cases found in the code, now in tickets:**

* Import reads only the repo's own Claude Code folder, so worktree chats are refused ([BMC-78](issues/BMC-78.md) part 1).
* Web import took a chat's id from the file name ([BMC-49](issues/BMC-49.md) and [BMC-63](issues/BMC-63.md)).
* Publishing replaces the whole listing, so every client warns when the server holds nodes the local draft lacks ([BMC-63](issues/BMC-63.md), [BMC-64](issues/BMC-64.md), [BMC-65](issues/BMC-65.md)).
* No client could take a listing down ([BMC-80](issues/BMC-80.md)).
* Our two planning chats are over the daily model cap per seller ([BMC-26](issues/BMC-26.md), [BMC-79](issues/BMC-79.md)).

**The "Plan fixes" list, all accepted:**

* each approved chat goes up in its own signed request, and a listing's Chats stay under 4 MB
* `ask_price` is written on ENS first, the code reads it with `price` as the fallback, then `price` is removed; the API keeps accepting `?owner=` next to `?seller=`
* project tags come from our store
* a listing label can't take a project's name, or the reverse
* a bought Pack says it's third-party notes and grants no tool permissions, and its folder includes the seller
* rename by meaning ("session" means one run of a client)
* local `graph.sqlite` files migrate on open
* download again gives the current version, and withdrawn content is gone
* the Codex adapter keeps only this repo's chats
* the fork leftovers go

**Migration numbers:** 006 [BMC-49](issues/BMC-49.md), 007 [BMC-76](issues/BMC-76.md), 008 [BMC-59](issues/BMC-59.md), 009 [BMC-60](issues/BMC-60.md), 010 [BMC-80](issues/BMC-80.md), 011 [BMC-79](issues/BMC-79.md).

## Rules for every session

* Read `AGENTS.md`, then the Agent context doc (§9 names first), then your ticket with its comments. Descriptions were brought up to date on Dec 6; where an older comment disagrees, the description wins.
* One ticket, one worktree under `~/.herdr/worktrees/Agentic-Markets/`, one Herdr space. Add a row to the active-worktrees list when you start.
* Follow the ticket's commit plan: small commits, merge commits only, never squash.
* Kunal's agents ask before every commit, push, PR and merge. Never run an on-chain transaction or a production migration without Kunal's OK for that one.
* Never write "later" or "after submission" for work. If something can't make it, say so on the ticket and tell Kunal.
* If you change a shared contract (a route, a record key, a table), comment it on your ticket and tell Kunal. The coordination session updates the Agent context doc.
* Our own listings and Chats come only from this project's chats: the repo root and its git worktrees.

**Starting prompt for a session** (replace the ticket ID): "Read AGENTS.md and the Linear Agent context doc, starting with §9 (names), then BMC-<n> with all its comments. Work only in this worktree, follow the commit plan, and ask me before every commit, push, PR or merge."
