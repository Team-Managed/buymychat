# BMC-79: Finish the listing model: import once, assign nodes in review, label as the id

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-79-finish-the-listing-model-import-once-assign`
- **Linear:** https://linear.app/buymychat/issue/BMC-79/finish-the-listing-model-import-once-assign-nodes-in-review-label-as

Kunal, Dec 6: the listing is the unit for sale, and its scope is the seller's choice: one feature, one fix, or a whole small project. "Feature" is plain English only, not a separate element (Agent context §9, "How they relate"). The names people see change in other tickets ([BMC-64](BMC-64.md) CLI flags, [BMC-63](BMC-63.md) page words, [BMC-60](BMC-60.md) no longer writes `eth.buymychat.feature`). This ticket finishes the model underneath, and it ships today: everything merges by 17:00 IST.

## Done when

* **Import once, assign in review.** A chat is read and its nodes are extracted once. In review, the seller moves each node to the listing it belongs to; by default that's the listing picked at import. A chat is then linked to every listing that holds its nodes (`listing_chats`, from [BMC-49](BMC-49.md)). Today, importing a chat into a second listing reads it again (a second model cost) and duplicates its nodes.
* **Import resumes.** Import saves its progress after each chunk. If it stops (a crash, or the daily model cap), the next run resumes where it stopped.
* **Re-import reads only new messages,** matched by message uuid. That also covers resumed chats that repeat earlier messages.
* **The label is the id everywhere.** Storage, the API and the signed publish message use the listing's label (or its ENS name) instead of `feature_id` and `featureId`. The root node type `feature` becomes `listing`. The ENS reader drops `eth.buymychat.feature`, which only repeats the label. The store change is migration `011`.
* **The publish check from** [BMC-72](BMC-72.md) moves with it: the top node is found by the listing's label and the type `listing`.
* **Higher publish caps:** 100 listings per seller and 2,000 in the store (today 20 and 500).
* Local databases (`data/graph.sqlite`) migrate when the vault opens them, so existing drafts keep working.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context §9 (names, relations, rename map) and §7.14 (Chats storage: each chat is stored once and linked to listings).

**Start after** [BMC-49](BMC-49.md)'s PR 1 merges. It renames `features` to `listings`, adds `listing_chats`, and adds the local database migration on open, which this ticket extends. [BMC-60](BMC-60.md) (009) and [BMC-80](BMC-80.md) (010) touch the same tables, so rebase on them if they merge first. Migration numbers are fixed per ticket: 006 [BMC-49](BMC-49.md), 007 [BMC-76](BMC-76.md), 008 [BMC-59](BMC-59.md), 009 [BMC-60](BMC-60.md), 010 [BMC-80](BMC-80.md), 011 this ticket.

**Code today:**

* `packages/vault/src/db.ts` and `types.ts` (the `features` table, `feature_id`, node type `feature`)
* `packages/vault/src/extract-core.ts` and `redact-core.ts` (the chunks an import sends to the model), and `parse-core.ts` (turn ids are the record uuids)
* `packages/vault/src/review.ts` ([BMC-57](BMC-57.md)) and the web review in [BMC-63](BMC-63.md)
* `packages/vault/src/sign.ts` (the `Publish` type with `featureId`) and `packages/agents/src/auth.ts` (`verifyPublish`)
* `packages/agents/src/publish.ts`: `PUBLISH_LIMITS` (`maxFeaturesPerOwner: 20`, `maxFeaturesTotal: 500`) and [BMC-72](BMC-72.md)'s top-node check
* `packages/agents/sql/` (the `feature_id` columns) and `packages/agents/src/ens.ts` (`ENS_TEXT_KEYS.feature`)

**Big chats:** resuming per chunk matters most for our planning chats (about 1.0M and 1.6M tokens). Import sends a chat through the model twice (redaction check, extraction), which is over the 2M daily cap. For those, Kunal raises `MODEL_DAILY_INPUT_TOKENS` in Vercel, or a team member imports with a local `OPENAI_API_KEY`.

**Live data:** the live listing's feature id is `x402-hedera-blocky402`, which is already its label, so its data moves over unchanged.

</details>

## Commit plan

1. `BMC-79: save import progress per chunk and resume where it stopped`
2. `BMC-79: re-import reads only new messages, by message uuid`
3. `BMC-79: extract a chat once and move nodes between listings in review`
4. `BMC-79: migration 011: the listing label is the id in storage and the API`
5. `BMC-79: sign publishes with the listing label`
6. `BMC-79: rename the root node type to listing, move the top-node check, and migrate local databases`
7. `BMC-79: raise the publish caps to 100 per seller and 2,000 in the store`

## Comments

**Kunal**, 2026-12-05 20:07 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: this ships today (title no longer says "After submission"; milestone Day 3; status Todo). Added: import resumes per chunk, re-import reads only new messages by uuid, publish caps of 100 per seller and 2,000 in the store, migration 011, and moving BMC-72's top-node check. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:33 UTC:

> Scope addition (coordination session, Dec 6 ~02:40, agreed with BMC-49's session): BMC-49's rename PR keeps the signed messages and the publish body's wire fields as they are. This ticket renames them all at once, together with the label change, so clients break only once:
> - `Publish` and `ModelCall` (EIP-712): `owner` becomes `seller`. `AuthorizeDevice` keeps `owner`, because there it means the wallet (§9).
> - `Publish`: `featureId` becomes the listing's label (already in this ticket).
> - Publish body: `provenance[].sessionHash` becomes `chatHash`, and `owner` becomes `seller`.
> Update the web, CLI and MCP signers in the same PR, and say the break in the PR description.
