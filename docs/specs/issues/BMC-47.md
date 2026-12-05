# BMC-47: Neon store, vault publish, and hosted model calls for redaction and extraction

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Graph
- **Assignee:** Kunal
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-47-neon-store-vault-publish-and-hosted-model-calls`
- **Linear:** https://linear.app/buymychat/issue/BMC-47/neon-store-vault-publish-and-hosted-model-calls-for-redaction-and

**Why.** Listings must stay buyable when the creator's laptop is off. That also keeps the live demo link up, which the ENS prize requires. Kunal decided on Dec 4 to move marketplace data to a cloud database during the hackathon.

**What.**

* A Neon Postgres store for published content, added through the Vercel Marketplace.
* A server-only store module with read helpers and full-text search.
* `vault publish <featureId>` on the creator's laptop. It builds the payload from the local graph, signs it with the creator's EVM key, and sends it to `POST /api/publish`.
* `POST /api/publish` in `apps/web`. It checks the signature against ENS, then replaces that feature's rows in one transaction.
* Hosted model calls (added Dec 5): `POST /api/model/redact` and `POST /api/model/extract` run gpt-6-luna on our server. That way our OpenAI key never ships to a creator's machine. The vault calls these routes with the same signed requests as publish.

**What gets published, and nothing else:**

* approved nodes only
* edges whose two ends are both approved
* those nodes' provenance rows: `session_hash`, `message_id`, and the redacted `quote` (at most 240 characters)
* the synthetic flag
* the feature ID and the listing's ENS name

**Never sent:**

* proposed or rejected nodes
* `data/keep.json` and `data/redactions.json`
* raw transcripts

Turns are not part of a listing. Selling whole redacted transcripts as training data has its own tickets: [BMC-49](BMC-49.md) (code) and [BMC-50](BMC-50.md) (decision and upload rules). [BMC-50](BMC-50.md) sets the rules for uploading turns.

**Stays the same.** Parsing, the exact redaction rules, approval and the working graph stay on the laptop. The exact rules run first, so keys, emails and paths never leave it.

**Moves to the cloud:** only the model step. The vault sends rule-redacted text to our API, which calls gpt-6-luna and returns the result. The API never stores or logs that text. `data/graph.sqlite` with `node:sqlite` stays the working copy.

**Done when:**

* Running `vault publish <featureId>` on Kunal's laptop makes the feature's titles appear at `/api/l/<name>/preview` on the deployed URL ([BMC-48](BMC-48.md)).
* Republishing after a feature merge or split ([BMC-13](BMC-13.md)) leaves no stale rows.
* A publish signed by a key that doesn't control the creator's subname gets a 403.
* A test proves no unapproved node or raw field ever goes into the payload.
* With no `OPENAI_API_KEY` on the laptop, `vault ingest` redacts and extracts through the deployed API.
* A model request without a valid creator signature gets a 403, and a creator over the daily cap gets a 429.

Contracts: Agent context §6, §7.1, §7.3, §7.10, §7.11 and §8 (updated Dec 5).

<details>
<summary>Agent notes</summary>


**Read first:**

* The Agent context doc: [https://linear.app/buymychat/document/agent-context-read-this-before-starting-any-bmc-issue-9dc480462cf3](<https://linear.app/buymychat/document/agent-context-read-this-before-starting-any-bmc-issue-9dc480462cf3>)
* PR [BMC-12: Extract graph nodes from redacted project sessions](https://linear.app/buymychat/review/bmc-12-extract-graph-nodes-from-redacted-project-sessions-bf4b9843847c) ([BMC-12](BMC-12.md)), for the local schema and `db.ts`. The local schema follows §7.3, with external-content FTS5 and triggers.
* PR [BMC-25: Feature pack export and cited answers](https://linear.app/buymychat/review/bmc-25-feature-pack-export-and-cited-answers-00975de6f727) `pack.ts buildExcerpts()` and PR [BMC-14: Knowledge agent server with free preview, ENS pricing, and x402-gated /ask and /pack](https://linear.app/buymychat/review/bmc-14-knowledge-agent-server-with-free-preview-ens-pricing-and-x402-ec8f86abdda2) `knowledge/answer.ts formatQuotes()`. Both read only `provenance.quote`.

**Postgres schema (cloud copy):**

* `features(owner text, feature_id text, listing text not null, synthetic boolean not null, content_hash text not null, published_at timestamptz not null, primary key (owner, feature_id))`
* `nodes(owner text not null, feature_id text not null, id text not null, type text not null, title text not null, body text not null default '', synthetic boolean not null, data jsonb not null default '{}', created_at timestamptz not null, search tsvector generated always as (to_tsvector('english', title || ' ' || body)) stored, primary key (owner, feature_id, id), foreign key (owner, feature_id) references features on delete cascade)`, with a GIN index on `search`.
* `edges(owner text not null, feature_id text not null, src text not null, dst text not null, type text not null, primary key (owner, feature_id, src, dst, type), foreign key (owner, feature_id) references features on delete cascade)`
* `provenance(owner text not null, feature_id text not null, node_id text not null, session_hash text not null, message_id text not null, quote text, primary key (owner, feature_id, node_id, message_id), foreign key (owner, feature_id, node_id) references nodes on delete cascade)`
* Every table is keyed by `(owner, feature_id, ...)`, changed on Dec 5. With a global `nodes.id` key, one creator could publish a node ID another creator already uses and overwrite it, and shared file and library nodes in two features would clash. Deleting a `features` row cascades to that feature's rows, so republishing is a delete plus an insert.
* Type and edge-type checks match §7.3. There's no `status` column, because only approved rows exist here.
* `owner` is the creator's ENS name, for example `kunal.buymychat.eth`.

**Publish request:** `{ owner, featureId, listing, synthetic, nodes, edges, provenance, contentHash, signedAt }`.

* The signature is EIP-712 over `{ owner, featureId, contentHash, signedAt }`.
* The server recomputes `contentHash` from the body and rejects a `signedAt` older than 5 minutes.
* It recovers the signer and checks that the signer holds Enhanced Access Control rights on `owner`, using [BMC-16](BMC-16.md)'s `verifySubtreePermissions` (PR [BMC-16: ENS subnames, text/data records, seeding, and Enhanced Access Control under buymychat.eth](https://linear.app/buymychat/review/bmc-16-ens-subnames-textdata-records-seeding-and-enhanced-access-751a38e2a5ef)).
* It then deletes the feature's rows and inserts the new ones in one transaction.
* The CLI refuses to publish a feature with no approved nodes.

**Env:**

* Server: `DATABASE_URL`, set by the Vercel Neon integration. Server only, never `NEXT_PUBLIC_`.
* Laptop: `BUYMYCHAT_API_URL`, plus `CREATOR_EVM_PRIVATE_KEY` (the creator's key that holds subtree rights from [BMC-16](BMC-16.md)).
* Add these to `.env.example` in this PR.

**Code layout:**

* Store helpers go in a module marked with `import "server-only"`, so importing it from browser code fails the build. Logic lives in `packages/*`, and the route file stays thin.
* Use Neon's serverless driver (`@neondatabase/serverless`) or `pg`. Read helpers are async.
* If `apps/web` doesn't exist on `main` yet, coordinate with [BMC-37](BMC-37.md) and [BMC-17](BMC-17.md) (Tyra). Whoever lands first scaffolds it in a `(generated)` commit.

**Hosted model calls (added Dec 5, Kunal):**

* `POST /api/model/redact`: takes the batch that `redactWithPii` builds today (rule-redacted turns, with random-looking tokens sent only as outlines) and returns the model's spans.
* `POST /api/model/extract`: takes one batch of redacted turns and returns proposed nodes, edges and provenance. The output is the same as the local extraction today.
* The server holds the prompts, the model ID (`OPENAI_MODEL`, default gpt-6-luna) and `OPENAI_API_KEY`. Clients send turns, never prompts, so the API can't be used as a general OpenAI proxy.
* Auth uses the same EIP-712 signature and `verifySubtreePermissions` check as `/api/publish`. Share one verifier between them.
* Cap usage per creator per day with a `model_usage(owner, day, input_tokens, output_tokens)` table in Neon. Return 429 when a creator is over the cap.
* Cap size: defaults of 2,000,000 input and 400,000 output tokens per creator per day, overridable with `MODEL_DAILY_INPUT_TOKENS` and `MODEL_DAILY_OUTPUT_TOKENS`.
  * At gpt-6-luna prices ($0.10 / $0.50 per 1M) that's at most about $0.40 per creator per day.
  * It fits a full-session trajectory review for [BMC-49](BMC-49.md) (the planning chat is about 385k characters, roughly 100k tokens plus prompt overhead) plus a full extraction, with room to spare.
  * [BMC-49](BMC-49.md) treats a 429 as a refusal to export, not as a fallback to rules only. Its review must fit in one day's cap.
* Never persist or log request text. Log only owner, token counts and status.
* Keep each request to one batch and one model call, well inside Vercel's 300-second function limit. The vault already batches by size.
* Switch point: the vault's OpenAI client module. If `OPENAI_API_KEY` is set locally, call OpenAI directly (team development only). Otherwise call the API at `BUYMYCHAT_API_URL`.

**Docs (commit 1):** update `docs/PLAN.md`, README and `AGENTS.md`:

* the "Where data lives" table (laptop, cloud store, ENS, HCS)
* the storage paragraph
* the README diagram (approve, then publish, then Neon, then `/api`)
* a risk row for body leaks from the cloud copy
* the repo table rows for `packages/vault`, `packages/agents` and `apps/web`

**Don't:**

* upload anything the creator hasn't approved
* put DB credentials on laptops
* return node bodies from any free route

</details>

## Commit plan

 1. `BMC-47: document the cloud store in PLAN, README and AGENTS`
 2. `BMC-47: add Neon schema and migration for published listings`
 3. `BMC-47: add server-only store module with read helpers and full-text search`
 4. `BMC-47: build the publish payload from approved rows in the local graph`
 5. `BMC-47: sign publish payloads with the creator's EVM key`
 6. `BMC-47: verify publish signatures against ENS subtree rights`
 7. `BMC-47: add POST /api/publish that replaces a feature's rows`
 8. `BMC-47: add vault publish CLI command`
 9. `BMC-47: test that unapproved nodes and raw fields are never published`
10. `BMC-47: add store env vars to .env.example`
11. `BMC-47: add POST /api/model/redact and /api/model/extract with signed requests`
12. `BMC-47: cap model usage per creator per day`
13. `BMC-47: route vault model calls through the API, keep direct OpenAI for local dev`
14. `BMC-47: test that model routes reject unsigned requests and never store text`

## Comments

**Kunal**, 2026-12-04 19:10 UTC:

> **Neon is set up (Dec 5).** Kunal ran the install himself.
>
> - **Resource:** `buymychat` (`store_5YXBYdKGXb4OPJMl`), installation `icfg_e4HkI27Dg26HXTHygpKOAH9e`.
> - **Account:** Kunal's personal Vercel Hobby scope `kunal-shahs-projects-f2d2ea9f`. Not a team.
> - **Plan and region:** Neon Free plan (`free_v3`), region `iad1`, the same as Vercel's default function region. Neon Auth is off.
> - **Not connected to a project yet.** Once `apps/web` has a Vercel project (BMC-48), run:
>   - `vercel integration resource connect buymychat <project>`, which sets `DATABASE_URL` in that project's env
>   - then `vercel env pull` for local migrations
> - **Dashboard:** https://vercel.com/d/dashboard/integrations/neon/icfg_e4HkI27Dg26HXTHygpKOAH9e/resources/store_5YXBYdKGXb4OPJMl
> - Never paste the connection string into Linear, PRs or logs.

**Kunal**, 2026-12-04 19:13 UTC:

> **Dec 5 contract change: open market** (Agent context §6, §7.3 and §7.8; Kunal approved it)
>
> - **The publish body gains `project`,** the project's ENS name. `features.project` and `transcripts.project` are indexed.
> - **Auth works for any ENS name.** The signer must match the owner name's ETH address record, resolved through the Universal Resolver. It no longer goes through `verifySubtreePermissions`. The check is pluggable.
> - **Team projects:** if the project isn't under the publisher's own name, the publisher's ENS name must be in the project's `eth.buymychat.members` record.
> - **The store is the index** of projects and listings, titles only. The routes resolve every value live from ENS.
>
> The BMC-47 session confirmed this matches its implementation.

**Kunal**, 2026-12-05 03:22 UTC:

> Dec 5 update: the creator key is being replaced by a device login.
>
> * Kunal ruled out asking creators to put `CREATOR_EVM_PRIVATE_KEY` in `.env`: in an open market, nobody should paste a wallet key into a file.
> * BMC-54 replaces it. Each CLI or MCP device has its own key (the same one as its pocket in BMC-53), and the owner approves the device once from MetaMask. Either the funding transaction or an EIP-712 `AuthorizeDevice` signature counts as approval.
> * The verifier built here stays. It's pluggable (`ControllerCheck`), the signed request types stay, and only the signing key changes. `CREATOR_EVM_PRIVATE_KEY` leaves `.env.example` in BMC-54.
>
> Status of this issue's branch (not yet committed; commits are waiting for Kunal's go-ahead):
>
> * The API is live at https://buymychat.vercel.app (Vercel project `buymychat`, root `apps/web`). Neon is connected and migrated: `features`, `nodes`, `edges`, `provenance`, `transcripts` and `model_usage`.
> * Verified live:
>   * free routes return 200 or 404, titles only;
>   * an unsigned request gets 400, and a stranger's key gets 403;
>   * a signed model call works, and its logs hold only owner and token counts;
>   * a signed synthetic publish reached Neon in about 2 s with no body text exposed. The test rows were removed afterwards.
> * Contract changes: every cloud table is keyed by `(owner, feature_id, …)`, and a project is an ENS name (`<package>.<owner>`), with team members listed in the project's `eth.buymychat.members` record.

**Kunal**, 2026-12-05 03:40 UTC:

> PR opened: https://github.com/Team-Managed/buymychat/pull/11 (shared with BMC-49 and BMC-50). 26 small commits on top of `main`, all in the PR.
>
> * **Schema:** composite keys plus ENS-named projects.
> * **Store:** server-only; free helpers return titles only, bodies only through `getNodes`.
> * **Publishing:** approved-only publish body, EIP-712 signing and verification, `POST /api/publish`, `vault publish`.
> * **Hosted model calls:** signed requests, the daily cap, and the vault switching to the API when there's no local key.
> * **`apps/web`:** API-only, live at https://buymychat.vercel.app.
>
> Tests from a clean state: `pnpm typecheck`, plus `pnpm test`: vault 56/56, agents 9/9 against real Postgres (PGlite). `next build` passes. The live checks are in the previous comment. Next: Kunal's review. The device login replacing `CREATOR_EVM_PRIVATE_KEY` is BMC-54.

**Kunal**, 2026-12-05 05:52 UTC:

> Merged: https://github.com/Team-Managed/buymychat/pull/11 (merge commit `3791d40`). Production is redeployed from `main` and verified live.
>
> Review fixes, 11 small commits, approved by Kunal:
>
> 1. **Names:** `owner` and `listing` must be normalized ENS names, which closes a daily-cap bypass through capital letters. The vault normalizes `CREATOR_ENS_NAME`.
> 2. **Model caps:**
>    * Tokens are reserved before each model call in one conditional update.
>    * A new all-creators cap sits next to the per-creator cap (`MODEL_GLOBAL_DAILY_INPUT_TOKENS` / `MODEL_GLOBAL_DAILY_OUTPUT_TOKENS`, defaults 20M / 4M).
>    * Failed calls give their reservation back.
> 3. Trajectories keep only local tool output (BMC-49).
> 4. Quotes stay well formed when cut at 240 characters; an emoji at the cut used to make publish fail.
> 5. **Model errors:** the server calls OpenAI once and returns fixed errors: 503 means retry, 422 means don't. OpenAI's error text never reaches callers.
> 6. The CLI rejects unknown arguments instead of falling back to a paid ingest.
> 7. **Publish limits:** 512 KB per request, 20 features per creator, 500 in the store.
> 8. Every node, edge and quote is validated, and a bad one returns 400 naming the field or rule.
> 9. New tests cover the ENS checks and every free route (no body or quote text comes back).
> 10. Free reads are cached at the CDN for 30 s, and ENS address lookups for 60 s.
> 11. The unused dataset-name helper is gone; `searchNodes` is flagged because it matches body text.
>
> **Tests from a clean state:** `pnpm typecheck` and `pnpm test` pass (vault 58/58, agents 18/18), and `next build` passes.
>
> **Live after deploy:**
>
> * A mixed-case owner gets 400.
> * A signed hosted review redacted a name.
> * `model_usage` holds the real usage on both the creator row and the all-creators row.
> * A signed publish with an emoji in a quote succeeded; a malformed node got 400 naming `nodes[1].createdAt`.
> * The preview showed titles only.
> * Repeated reads of `/api/listings` are CDN hits.
> * The smoke rows were removed.
>
> **Still open:** "`vault publish` from Kunal's laptop" now depends on BMC-54 (device login). `kunal.buymychat.eth` already resolves to his MetaMask (see BMC-16). Moving to Done.
