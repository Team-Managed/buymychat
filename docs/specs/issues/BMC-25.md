# BMC-25: Feature pack export and cited answers

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Graph
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-25-feature-pack-export-and-cited-answers`
- **Linear:** https://linear.app/buymychat/issue/BMC-25/feature-pack-export-and-cited-answers

The two products the knowledge agent sells.

**Done when**

* **Pack:** a feature exports as JSON (subgraph plus redacted excerpts) and as a Markdown file an agent can load as a skill.
* **Answer:** Claude Sonnet 5.5 answers from the retrieved nodes only, cites node IDs, and says when the graph doesn't cover the question.
* We record the token count of a typical answer and pack, for the benchmark.

<details>
<summary>Agent notes</summary>


**Where:** `packages/vault/src/pack.ts` for the export, and `packages/agents/src/knowledge/answer.ts` for synthesis.

**Pack format:**

* JSON, as defined in Agent context section 7.4.
* A Markdown file with YAML frontmatter (`name`, `description`, `source: <ens name>`, `synthetic`) that sums up the decisions, dead ends and fixes. An agent can load it as context or as a skill.

**Answer prompt rules:**

* Use only the nodes provided, and cite them as `[node:<id>]`.
* If the nodes don't cover the question, say so in one sentence.
* Stay under about 400 words.

**Measure:** record the input and output tokens for a typical answer and a typical pack, and comment them here for [BMC-32](BMC-32.md).

</details>

### Commit plan

1. `BMC-25: export pack as JSON`
2. `BMC-25: export pack as a Markdown skill`
3. `BMC-25: add answer prompt with citations`
4. `BMC-25: log token counts for answers and packs`

## Comments

**Tyra**, 2026-12-04 07:08 UTC:

> **What was implemented:**
> - Approved-only JSON & Markdown pack export (`packages/vault/src/pack.ts`, `vault pack` CLI) plus cited answers (`packages/agents/src/knowledge/answer.ts`, `claude-sonnet-5-5`); `build`, `typecheck`, `pnpm test` (`42/42` vault, `4/4` agents) passed.
> - BMC-32 live tokens (`data/local-google-vault.ts`, 11-node feature): deterministic pack `0` API (`~2,566` JSON / `~623` MD est.), LLM pack `965` in / `492` out (`~484` MD est.), covered answer `831` in / `353` out, uncovered `790` in / `18` out.
>
> **Additional / changed from the issue:**
> - Added optional LLM pack synthesis alongside deterministic Markdown export and wired `packages/agents` (`@buymychat/vault`, `pnpm-lock.yaml`).
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - PR #5: https://github.com/Team-Managed/buymychat/pull/5 (`tyra/bmc-25-feature-pack-export-and-cited-answers` -> `tyra/bmc-13-link-separate-sessions-into-features`)
> - Commits: `556b4d4` (export pack as JSON), `2f91002` (export pack as a Markdown skill), `e08e5f0` (add answer prompt with citations), `595584c` (log token counts for answers and packs)

**Kunal**, 2026-12-04 16:57 UTC:

> **Contract change from BMC-10, affecting PR #5**
>
> - `SYNTHESIS_MODEL` (`claude-sonnet-5-5`) is gone from `packages/vault/src/constants.ts`, because the product makes no Anthropic API calls (Agent context 7.11).
> - The answer model is still open: `gpt-6-luna` ($0.10 / $0.50 per 1M tokens) or `gpt-6.1-terra` ($1 / $5). Decide it with BMC-14 and BMC-15, then add it to the constants file as an OpenAI model that uses `OPENAI_API_KEY`.
> - PR #5 sits on the PR #2 stack, which needs a rebase onto BMC-10's new head `62ecd92`. Details are in the BMC-12 comment.

**Kunal**, 2026-12-04 18:37 UTC:

> **Dec 5 update (cloud store: BMC-47 and BMC-48).** The hosted API (BMC-48) runs `pack.ts` against the published copy in Neon. `vault publish` (BMC-47) uploads everything `pack.ts` reads:
> - approved nodes
> - edges
> - provenance quotes
> - the synthetic flag
>
> The read helpers in the hosted API are async. See Agent context §7.3.

**Kunal**, 2026-12-04 18:58 UTC:

> **What to update before merging PR #5 (Dec 5 architecture decisions)**
>
> 1. **Merge `main` into the branch.** It conflicts after PR #1 and PR #2.
> 2. **Remove the vault's Anthropic code.** Delete `packages/vault/src/anthropic.ts` and the Claude constants, and drop `ANTHROPIC_API_KEY` from `.env.example`.
> 3. **Switch the answer model to OpenAI.** `packages/agents/src/constants.ts` sets `SYNTHESIS_MODEL = "claude-sonnet-5-5"`. Change it to the §7.11 OpenAI model, called with `OPENAI_API_KEY`. Update `tests/answer.test.ts`, which expects `claude-sonnet-5-5`.
> 4. **Answers run on the server.** Answers are generated inside the hosted `/api/l/<name>/ask` (BMC-48) with the server's key, and `pack.ts` reads the Neon copy through BMC-47's async store module.

**Kunal**, 2026-12-05 13:37 UTC:

> Done through PR #15 (BMC-48, merged Dec 5). Cited answers (`[node:<id>]`, `gpt-6-luna`) and pack export as JSON plus Markdown live in `packages/agents/src/knowledge.ts` (`askListing`, `packListing`) and are sold through `/api/l/<name>/ask` and `/pack`. PR #5 is closed. Its branch stays, so its tests can still be brought over if they cover a case PR #15 misses. The token counts for BMC-32 can come from the `tokens` field in `/ask` replies.
