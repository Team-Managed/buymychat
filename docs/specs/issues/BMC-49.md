# BMC-49: Chats: the third product on every listing, plus the rename pass

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Assignee:** Kunal
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-49-chats-the-third-product-on-every-listing-plus`
- **Linear:** https://linear.app/buymychat/issue/BMC-49/chats-the-third-product-on-every-listing-plus-the-rename-pass

> [!IMPORTANT]
> Updated Dec 6 (Kunal). This ticket ships as two PRs, both today:
>
> * PR 1, the rename pass. Merge it first and fast (target 04:00 IST), so other branches rebase only once.
> * PR 2, Chats on sale.
>
> Linear closes this ticket when PR 1 merges. Reopen it then, and close it when PR 2 merges.

Chats is the third product on every listing, next to Ask and Pack, each with its own price. It replaces the separate dataset listing and the `/api/datasets` and `/api/d/...` routes, which are never built (Agent context §7.14). Names were unified in Agent context §9, and this ticket carries the rename pass over code that's already merged. Kunal and Tyra do it.

Already on `main` from this ticket's first PR ([Team-Managed/buymychat#11](https://github.com/Team-Managed/buymychat/pull/11)): strict redaction, the new secret patterns, export of fully reviewed chats, the review copy, approval bound to the file's hash with consent names, and the CLI's export and approve commands (`vault trajectory export` and `vault trajectory approve` today). [BMC-58](BMC-58.md) then moved the pure parts into `@buymychat/vault/core`.

**Why.** Companies that build coding agents buy full chats: a person asks, the model plans, calls tools, reads the results and fixes mistakes. Nodes keep the lessons and drop those steps. Chats sells the steps too, strictly redacted.

## PR 1: the rename pass

**Done when**

* Everything in the rename map in Agent context §9 is renamed: the database, API parameters, ENS keys in code, formats, local file paths and code names. In detail:
  * **Database**, one migration, `006`: `features` becomes `listings`. `transcripts` becomes `chats`, keyed `(seller, chat_hash)`, with a new link table `listing_chats (listing, chat_hash)`. Each chat is stored once per seller and linked to every listing that uses it (Kunal, Dec 6). `session_hash` becomes `chat_hash`, `owner` becomes `seller` (`devices.owner` stays, because it means a wallet), sale kind `dataset` becomes `chats`, and node type `session` becomes `chat`.
  * **API:** `?owner=` becomes `?seller=`. Keep accepting `?owner=` as another name for `?seller=`, because the seeded names' ENS `url` records still use it. The broker's `maxSlices` becomes `maxAsks`.
  * **ENS keys:** the code reads `eth.buymychat.ask_price`, and falls back to `eth.buymychat.price` when it's missing. It also reads the new `eth.buymychat.chats_price`. With the fallback, the live listing never goes off sale while [BMC-60](BMC-60.md) switches its records.
  * **Format and licence:** `buymychat-chats-v1`. `docs/licence/buymychat-dataset-v1.md` becomes `docs/licence/buymychat-chats-v1.md`, and `DATASET_LICENCE` in `packages/vault/src/trajectory-core.ts` is renamed with it. The licence also says that downloading again gives the current version, and that withdrawn content is gone ([BMC-76](BMC-76.md), [BMC-80](BMC-80.md)).
  * **Local files:** `data/chats/` and `data/chat-approvals.json`.
  * **Env var:** `CREATOR_ENS_NAME` becomes `SELLER_ENS_NAME`. Keep reading `CREATOR_ENS_NAME` as a fallback, so existing `.env` files keep working, and update `.env.example`. Today it's read in `packages/vault/src/api.ts` and `device-cli.ts`.
* **Chat id:** a chat's id is a hash of the source agent plus that agent's own session id. The shared parser reads the session id from inside the file (Claude Code writes `sessionId` on every line), never from the file name, and refuses a file that has none. Antigravity chats (`local-agent` today) hash with the source id `antigravity`, which [BMC-78](BMC-78.md) adopts, so their ids don't change twice. After this merges, re-import and republish the live listing once, and approve any local Chats exports again.
* **Local drafts:** the vault migrates a local `data/graph.sqlite` when it opens it, so existing drafts keep working.
* **Fork leftovers are removed** (forks were dropped on Dec 5): node type `pack`, edge `DERIVED_FROM`, `parent` in the Pack payload, and `LISTING_KEYS.parent`.
* **Rename by meaning, not by find-and-replace.** "Session" keeps one meaning only: one run of a client, as in the spend cap `BUYMYCHAT_MAX_SPEND`. `owner` stays only where it means a wallet. Each coding agent's own field names (such as Claude Code's `sessionId`) stay inside its source adapter. The package `@buymychat/vault` keeps its name.
* **Not in this PR:** CLI command renames belong to [BMC-64](BMC-64.md), except `chats export` and `chats approve` (PR 2). The listing label as the id in storage and in the signed publish message, and root node type `listing`, belong to [BMC-79](BMC-79.md) (migration 011, also today). Until then `feature_id`, `featureId` and node type `feature` stay.
* The migration and the new code go live together. Renaming tables while the old code still serves breaks the live API.
* Tests pass, including: the chat id comes from inside the file, `?owner=` still works, `ask_price` falls back to `price`, and an old local `graph.sqlite` opens. A search for the old names in our own code finds only the exceptions that §9 lists.

## PR 2: Chats on sale

**Done when**

* The CLI's `trajectory export` and `trajectory approve` become `chats export` and `chats approve` (still run as `vault` until [BMC-64](BMC-64.md) adds `buymychat`). Approving still binds to the file's sha256 and records everyone's consent. It now also warns that the whole chat is sold, which may cover other work.
* `publish` uploads the listing's approved chats after its nodes. Each chat goes up in its own signed request, so the publish body stays under its 512 KB cap. Each chat lands once per seller in `chats` and is linked to the listing in `listing_chats`. The server accepts only chats that some of the listing's nodes came from, and refuses a chat whose sha256 changed since approval.
* A listing's Chats total at most 4 MB. The upload refuses a chat that would pass that, and says why.
* `GET /api/l/<name>/chats` (x402 at `chats_price`) returns every approved chat of the listing as one JSONL file, plus the licence. The sale's kind is `chats`.
* When Chats is on sale, the free preview includes its datasheet (§7.14).
* **A missing price means not for sale,** for `ask_price`, `pack_price` and `chats_price` alike. The paid routes answer 404 for a product that isn't on sale.
* Tests: an unapproved or changed chat is never uploaded or served; Chats over 4 MB are refused; a product without a price can't be bought.

Download again is [BMC-76](BMC-76.md). Withdrawing a chat is [BMC-80](BMC-80.md). Selling and buying Chats from the web and the MCP is [BMC-67](BMC-67.md).

**Measured on the planning chat:** 690 turns and 952k characters. 85% of the tool output is third-party (Linear alone is 431k). After dropping it and capping the rest, the chat is about 385k characters.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §7.8 (prices), §7.14 (Chats) and §9 (names, rename map, kept names, pluggable coding agents).

**Code today:**

* `packages/vault/src/trajectory.ts`, its core `trajectory-core.ts` in `@buymychat/vault/core` (with `DATASET_LICENCE`), and the `trajectory` commands in `cli.ts`
* `packages/vault/src/parse-core.ts` (`hashSessionId` hashes the session id alone) and `parse.ts` and `discover.ts` (they take the session id from the file name through `deriveSessionIdFromPath`)
* `packages/agents/sql/001_init.sql` (`features`, `transcripts`, `provenance.session_hash`) and `005_sales.sql` (the `kind` check)
* `packages/agents/src/sales.ts`, `@buymychat/agents/paid` (`sell()`, `LISTING_KEYS`), and the routes under `apps/web/app/api/l/[name]/`
* Fork leftovers: `"pack"` in `NodeType` and `"DERIVED_FROM"` in `EdgeType` (`packages/vault/src/types.ts`, and the check in `db.ts`), `parent` in `packListing` (`packages/agents/src/knowledge.ts`), and `LISTING_KEYS.parent` in `packages/agents/src/paid.ts`
* The publish body cap: `PUBLISH_LIMITS.maxBytes` (512,000) in `packages/agents/src/publish.ts`

**Migration numbers are fixed per ticket:** 006 this ticket, 007 [BMC-76](BMC-76.md) (`sales.buyer_wallet`), 008 [BMC-59](BMC-59.md) (`name_claims`), 009 [BMC-60](BMC-60.md) (nullable `project`), 010 [BMC-80](BMC-80.md) (publisher wallet, withdraw), 011 [BMC-79](BMC-79.md) (label as the id). `006` uses `ALTER TABLE ... RENAME` for tables and columns, and adds the new `sales.kind` check, the new `chats` key and the `listing_chats` table. Apply it to production with Kunal's OK, right as the merge's deploy goes live.

**Chats upload route:** it's a new shared contract, signed like a publish (EIP-712 in the `BuyMyChat` domain). Add the route and its signed type to Agent context §6 first.

`sell()` (from [BMC-61](BMC-61.md), Agent context §7.5): `sell(request, offer, deliver, deps, options)`. The fourth argument is `{ sql, seller }` (`PaidDeps`), and `options` is `{ upfront?, kind? }`. The Chats route passes `kind: "chats"`, and reuses `@buymychat/agents/paid` for the price conversion, single-use payments (409) and settling before sending.

**Browser:** keep the Chats pipeline functions free of file and database calls where you can, so [BMC-58](BMC-58.md)'s browser code and [BMC-67](BMC-67.md) run them without a second copy of the rules.

**ENS:** the on-chain part of the price key switch is [BMC-60](BMC-60.md)'s, with Kunal's OK per transaction. Order: [BMC-60](BMC-60.md) writes `ask_price` on the live listing; PR 1 reads `ask_price` with `price` as the fallback; after PR 1 deploys, [BMC-60](BMC-60.md) removes `price`. [BMC-60](BMC-60.md) also rewrites the seeded names' `url` records from `?owner=` to `?seller=`. The alias stays either way.

**Chat id:** re-importing and republishing the live listing (`x402-hedera-blocky402.kunal.buymychat.eth`) after PR 1 is a one-time step. The web upload's refusal of a file with no session id is [BMC-63](BMC-63.md); the parser part is here.

**Pluggable coding agents:** the tool allow list for Chats belongs to each source adapter (§9, [BMC-78](BMC-78.md)), not to shared code.

**Our own data:** our own Chats come only from this project's chats (AGENTS.md rule 1). Before approving the planning chat's export, add `[redacted]-ai` to `data/redactions.json` and export again.

</details>

## Commit plan

Done (first PR, [Team-Managed/buymychat#11](https://github.com/Team-Managed/buymychat/pull/11)): strict redaction, secret patterns, export, review copy and hash-bound approval, CLI export and approve.

PR 1, the rename pass:

1. `BMC-49: migration 006: rename tables and columns, add chats and listing_chats`
2. `BMC-49: rename packages/agents and the API to the agreed names, keeping ?owner= as an alias`
3. `BMC-49: read ask_price with price as a fallback, and read chats_price`
4. `BMC-49: chat id from the source agent and the session id inside the file`
5. `BMC-49: rename packages/vault, local files, the licence and SELLER_ENS_NAME to the agreed names`
6. `BMC-49: migrate local graph.sqlite files when the vault opens them`
7. `BMC-49: remove the fork leftovers (pack node type, DERIVED_FROM, parent)`
8. `BMC-49: rename apps/web to the agreed names`

PR 2, Chats on sale:

 9. `BMC-49: chats export and chats approve, with the whole-chat warning`
10. `BMC-49: upload each approved chat in its own signed request, at most 4 MB per listing`
11. `BMC-49: sell Chats at /api/l/<name>/chats and add the datasheet to the preview`
12. `BMC-49: treat a missing price as not for sale`
13. `BMC-49: test approvals, the size cap and prices`

## Comments

**Kunal**, 2026-12-05 03:40 UTC:

> PR opened: https://github.com/Team-Managed/buymychat/pull/11 (shared with BMC-47 and BMC-50). Five BMC-49 commits:
>
> * Drop third-party tool output and cap local tool output at 2,000 characters.
> * Redact Slack, Stripe and JWT tokens and private share links.
> * `exportTrajectory`: OpenAI-format JSONL records, one per chain. It refuses on any unreviewed turn or leak.
> * A review copy, plus a sign-off tied to the file's sha256 with consent names.
> * New commands: `vault trajectory export` and `vault trajectory approve`.
>
> Real run on the planning chat: 0 leaks, 0 unreviewed turns, 263 third-party outputs dropped, 9 outputs capped.
>
> Two items for the creator review before approving that file:
>
> * `[redacted]-ai` (an employer org name) survived redaction in one sentence. Add it to `data/redactions.json`.
> * `kunalshah017` appears too; it's Kunal's public GitHub handle.
>
> Still to build here: uploading approved trajectories (`transcripts` rows through `/api/publish`) and the dataset routes (`/api/datasets`, `/api/d/<name>`, paid downloads).

**Kunal**, 2026-12-05 05:53 UTC:

> Commits 1 to 5 of this issue's commit plan are merged in https://github.com/Team-Managed/buymychat/pull/11 (merge commit `3791d40`), plus one review fix:
>
> * Trajectories now keep tool output only from an allow list of local tools: Claude Code's terminal, file and todo tools plus `AskUserQuestion`, and Antigravity's terminal and file tools.
> * Everything else is replaced by `[DROPPED:third_party]`: subagent reports (they summarize web pages), artifact reads, skills, `ListAgents` session listings (they showed titles of unrelated private sessions), MCP resource tools, and any unknown tool.
>
> Still to do here, so back to In Progress:
>
> * Commit 6: upload approved trajectories to the `transcripts` table through `/api/publish`, refusing a file whose sha256 changed since approval.
> * Commit 7: the dataset routes (`/api/datasets` and `/api/d/<name>` free, paid downloads behind x402). These wait for BMC-48's x402 routes.
> * Commit 8: a test that an unapproved or edited trajectory is never published or served.
>
> Before approving the planning-chat export, add `[redacted]-ai` to `data/redactions.json` and re-export.

**Kunal**, 2026-12-05 09:45 UTC:

> Dec 5: BMC-48 is merged (PR #15), so the upload of approved trajectories and the dataset routes are unblocked. Kunal also decided that training data must be sellable and buyable from the web and the MCP too. That's BMC-67, which builds on this issue's upload route, dataset routes and pipeline. Keep the pipeline functions free of file and database calls where you can, so BMC-58 and BMC-67 can run them in the browser without a second copy of the rules. The dataset paid routes should reuse `@buymychat/agents/paid` from PR #15 (same price conversion, 409 single-use payments, settle before sending).

**Kunal**, 2026-12-05 13:52 UTC:

> Heads-up from BMC-61 (Agent context §7.5): `sell()` in `@buymychat/agents/paid` changed to `sell(request, offer, deliver, deps, options)`. The fourth argument is now `{ sql, seller }` (your `PaidDeps`) instead of `seller`, and `options` is `{ upfront?, kind? }`. The dataset paid routes should pass `kind: "dataset"`, so their sales land in the `sales` table with the right kind.

**Kunal**, 2026-12-05 18:39 UTC:

> Heads-up for the rename pass (found Dec 6): the seeded names' ENS `url` records point at `/api/listings?owner=<name>` (Agent context §7.8, "Live ENS names"). When `?owner=` becomes `?seller=`, either keep accepting `?owner=` until BMC-60 rewrites those records (on-chain, with Kunal's OK), or rewrite them right after this merges. Otherwise those links return the wrong results.

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the ticket is now two PRs today (PR 1 the rename, with the chat id from inside the file, the `?owner=` alias, the `ask_price` fallback, the licence rename, local database migration and fork-leftover removal; PR 2 Chats on sale, with one signed upload per chat and the 4 MB cap). Reopen the ticket when PR 1 merges. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:32 UTC:

> Starting PR 1 (the rename pass), Dec 6 02:05 IST.
>
> Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-49-chats-the-third-product-on-every-listing-plus`, branch `kunal/bmc-49-chats-the-third-product-on-every-listing-plus`.
>
> Plan, following the commit plan (steps 1 to 8):
>
> * Migration 006 renames the tables and columns and stays compatible with the code live now: old-name views and synced old columns, so it can be applied just before the deploy without breaking the live API. A small cleanup migration drops them once the new code is live.
> * The migration runner records which files ran, so a rename runs once.
> * `?owner=` stays as another name for `?seller=`; `ask_price` falls back to `price`; `SELLER_ENS_NAME` falls back to `CREATOR_ENS_NAME`.
> * Chat id = hash of source agent + the session id read inside the file.
> * Local `graph.sqlite` migrates when the vault opens it.
> * Fork leftovers removed.
> * apps/web: only API routes, no page files (Tyra's pages merge in parallel).
