# BMC-12: Extract graph nodes from sessions, with sources

- **Status:** Done (completed 2026-12-04)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Graph
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-12-extract-graph-nodes-from-sessions-with-sources`
- **Linear:** https://linear.app/buymychat/issue/BMC-12/extract-graph-nodes-from-sessions-with-sources

Turn clean turns into graph nodes with Claude Haiku 5.5, and store them in SQLite.

**Node types:** Feature, Session, Decision (chosen, rejected, why), Dead end (tried and dropped, why), Fix (symptom and resolution), File, Library, Commit, Pack.

**Edges:** `BUILT_IN`, `CONTINUES`, `DECIDED_FOR`, `FAILED_IN`, `SOLVES`, `TOUCHES`, `DEPENDS_ON`, `SHIPPED_AS`, `DERIVED_FROM`.

**Done when**

* Three tables exist: `nodes`, `edges` and `provenance`. Every node points back to its session and message.
* Nodes start as "proposed". Only the creator can mark them "approved", following Kernal's rule that the machine proposes and the creator decides.
* Running it on the planning chat gives sensible Decisions and Dead ends.
* FTS5 search over node text works.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 7.3 (schema), section 7.11 (models) and section 4, rule 1.

**Where:** `packages/vault/src/db.ts` for the schema, migrations and read helpers, and `packages/vault/src/extract.ts`.

**Approach:**

1. Split each session's turns into chunks of about 40 turns, or by a token budget.
2. Call `claude-haiku-5-5` with a tool or JSON schema that returns `{ decisions, deadEnds, fixes, files, libraries }`. Each item carries the `messageIds` it came from.
3. Insert the items as `proposed` nodes, and write `provenance` rows with a short `quote`.

**Dedupe:** within a feature, merge nodes that have the same type and the same normalized title. Don't spend time on anything smarter.

**IDs:** make them deterministic, for example `sha256(type + normalizedTitle + featureId).slice(0, 12)`, so running ingest again doesn't duplicate nodes.

**FTS:** keep `nodes_fts` in sync on every insert and update, with triggers or explicit writes.

**Cost:** log the tokens used per session, and comment the total for the planning chat here.

</details>

### Commit plan

1. `BMC-12: add SQLite schema and db helpers`
2. `BMC-12: keep FTS index in sync`
3. `BMC-12: add extraction prompt and output schema`
4. `BMC-12: chunk sessions and insert nodes with provenance`
5. `BMC-12: dedupe nodes and use deterministic IDs`
6. `BMC-12: add ingest CLI`

## Comments

**Tyra**, 2026-12-03 22:43 UTC:

> ## What was implemented
>
> - Added SQLite graph storage, versioned migrations, FTS5 indexes, and helpers for nodes, edges, and provenance.
> - Added chunked extraction of decisions, dead ends, fixes, files, and libraries from redacted turns, with source validation, deterministic IDs, deduplication, and token tracking.
> - Added `vault ingest` to discover project sessions, parse and redact them, reject remaining leaks, and persist proposed graph nodes with provenance.
>
> ## Verification
>
> - `pnpm typecheck` — passed.
> - `pnpm --filter @buymychat/vault build` — passed.
> - `pnpm test` — 29/29 passed.
> - Live Google AI Studio validation through the local ignored runner processed two project sessions into 5 proposed nodes, 3 edges, and 8 provenance rows. Re-ingesting one session kept the graph at 5 nodes and returned 2 FTS5 hits. The runner and `data/graph.sqlite` were not committed.
>
> ## PR and commits
>
> - PR #2: [BMC-12: Extract graph nodes from redacted project sessions](https://github.com/Team-Managed/buymychat/pull/2) (`tyra/bmc-12-extract-graph-nodes-from-sessions-with-sources` → `main`).
> - `c73e06a` graph types/client; `b527334` SQLite schema and FTS5; `9962630` DB tests; `a28e1c2` extraction engine; `9087045` CLI integration and tests.
>
> The PR is ready for review. Keeping BMC-12 In Progress until it is reviewed and merged.

**Kunal**, 2026-12-04 03:55 UTC:

> Moved from Done to the new **In Review** status, because PR #2 (https://github.com/Team-Managed/buymychat/pull/2) is still open and not merged to `main`. It moves to Done once it's reviewed and merged.

**Kunal**, 2026-12-04 16:57 UTC:

> **Contract change from BMC-10, affecting PR #2 and the PRs stacked on it**
>
> Decided Dec 4 (Agent context 7.10, 7.11, 7.13): the product makes no Anthropic API calls. Redaction and extraction use OpenAI `gpt-6-luna`, through `OPENAI_API_KEY` and `OPENAI_MODEL`. The answer model is still open (see BMC-14, BMC-15 and BMC-25).
>
> PR #1 got 14 new commits (`b416b61` to `62ecd92`). PRs #2, #4, #5, #6, #7 and #8 are one stack built on BMC-10's old head `fabc4cb`, so each needs a rebase onto `62ecd92`, or onto `main` once PR #1 merges.
>
> **What changes for this branch**
> - **Conflicts:** a trial rebase of PR #2 stopped in `packages/vault/src/redact.ts`, where this branch moved the API call into `anthropic.ts`. `cli.ts` changed on both sides too.
> - **Constants:** `packages/vault/src/constants.ts` now exports `EXTRACTION_MODEL = "gpt-6-luna"` and `OPENAI_CHAT_URL`. `ANTHROPIC_API_URL` and `SYNTHESIS_MODEL` are gone.
> - **API shape** (OpenAI Chat Completions):
>   - `Authorization: Bearer <key>`
>   - `response_format: { type: "json_schema", json_schema: { name, strict: true, schema } }`
>   - `max_completion_tokens` and `reasoning_effort: "low"`
>   - the reply is in `choices[0].message.content`
>   - `finish_reason` is `"length"` when the reply is cut off
>
>   The review call in `redactWithPii` (`redact.ts`) is a working example with batching and retries. Turning `anthropic.ts` into a shared `openai.ts` would serve redaction, extraction and answers.
> - **Keys:** `ANTHROPIC_API_KEY` becomes `OPENAI_API_KEY` in code, tests and `.env.example`.
> - **Redaction API:**
>   - `redactContextualPii` is gone.
>   - `redactWithPii` no longer throws when there's no key. It falls back to rules-only and returns `unreviewedTurnIds` and `reviewError`.
>   - `verifyTranscriptBelongsToRepo` is gone. Explicit Antigravity chats must be in `data/sessions.json`.
> - **Parsing:** `parseSessionWithMeta` defaults to Claude Code; pass `source: "local-agent"` for Antigravity, and the CLI takes `--source`. Claude Code turn ids are record uuids, so a provenance `message_id` maps to them.
>
> **Cost for reference:** reviewing the planning chat (690 turns) with `gpt-6-luna` cost $0.04.

**Kunal**, 2026-12-04 17:40 UTC:

> **Merged to `main`:** PR #2, merge commit `da38678` (https://github.com/Team-Managed/buymychat/pull/2). It was a merge commit, not a squash.
>
> **What changed after review** (Kunal with Claude Code, commits `4feb919` to `fa26990`):
> - `main` merged in, with the conflicts in `cli.ts` and `redact.ts` resolved.
> - Extraction moved to OpenAI `gpt-6-luna` with strict JSON-schema output. `anthropic.ts` is deleted; `openai.ts` is the vault's one model client, shared with redaction.
> - The session node is built from `redactSession` metadata: a redacted title and summary, and hashed parent IDs.
> - Approved and rejected nodes never change on re-ingest, quotes included.
> - Items must cite a real turn, and quotes are kept only if they appear in that turn.
>
> **Planning chat, as "Done when" asks:**
> - 174 proposed nodes: 88 decisions, 6 dead ends, 5 fixes, 41 files and 33 libraries. 173 edges and 302 provenance rows, and FTS search works.
> - The decisions match what we decided. Most dead ends are failed web fetches, so a follow-up prompt tweak would help.
> - **Tokens for extraction: 179,051 input and 31,925 output (210,976 total), in 24 chunks.** The whole ingest, including redaction, cost about $0.08 and took about 6 minutes.
> - 0 leaks in any node or quote. 245 of 302 quotes were kept.
>
> **Tests:** 41/41 on macOS and Linux (Node 22).
>
> **Next:** Tyra's stacked PRs (#4, #5, #6, #7, #8) need to merge `main` again and drop their Anthropic calls. The cloud database plan is being drafted in the Agent context doc (planning session).

**Kunal**, 2026-12-04 18:37 UTC:

> **Dec 5 update (cloud store: BMC-47).** The local schema stays as it is.
>
> The cloud copy is Postgres, with the same node, edge and provenance shapes plus `owner` and `feature_id`. It holds approved content only, and searches with `tsvector` instead of FTS5. See Agent context §7.3.

**Kunal**, 2026-12-04 18:43 UTC:

> **Dec 5 update (Kunal): the extraction model call moves to the cloud.** This keeps our OpenAI key off users' machines.
>
> - Extraction will send each batch of redacted turns to `POST /api/model/extract` instead of calling OpenAI directly. That route is built in BMC-47.
> - The result is the same set of proposed nodes, edges and provenance, so the local graph code doesn't change.
> - Calling OpenAI directly stays as a local dev fallback when `OPENAI_API_KEY` is set.
>
> See Agent context §7.11.
