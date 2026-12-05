# BMC-13: Link separate sessions into features

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Graph
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-13-link-separate-sessions-into-features`
- **Linear:** https://linear.app/buymychat/issue/BMC-13/link-separate-sessions-into-features

We start a fresh session per feature because context windows rot. The graph has to put those sessions back together.

**Done when**

* Sessions are grouped into Features by branch, files touched, time and session title, with an LLM naming each group.
* Sessions in the same feature are linked with `CONTINUES`.
* Commits are matched to sessions by time and files, and linked with `SHIPPED_AS`.
* The creator can merge or split a feature by hand if the grouping is wrong.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, sections 7.2 and 7.3.

**Where:** `packages/vault/src/cluster.ts`.

**Signals, strongest first:**

1. The same `gitBranch`.
2. Overlapping files in `Edit`, `Write` and `MultiEdit` tool inputs.
3. Similar `ai-title` values.
4. A time gap of under about 2 hours.

A Haiku call names each cluster.

**Commits:** run `git log --name-only --format=%H%x09%aI%x09%s` in the repo, and match commits to sessions by time window and file overlap. Create `commit` nodes, with `SHIPPED_AS` edges from the feature.

**Manual fixes:** a CLI with `vault feature merge <a> <b>` and `vault feature split <id> <sessionHash...>`. [BMC-17](BMC-17.md) can add buttons for these later.

**Tip:** early sessions are mostly on `main`, so files and titles matter more than branches at first. From now on, use one branch per issue (the Linear branch name). It makes clustering easier and the demo cleaner.

</details>

### Commit plan

1. `BMC-13: collect branch, file and time signals per session`
2. `BMC-13: cluster sessions into features and name them`
3. `BMC-13: match commits to features`
4. `BMC-13: add feature merge and split commands`

## Comments

**Tyra**, 2026-12-04 05:46 UTC:

> **What was implemented:**
> - Grouped sessions into `feature` nodes with `BUILT_IN` / `CONTINUES` edges (`claude-haiku-5-5` naming), matched `git log` commits via `SHIPPED_AS`, added `vault cluster` and `vault feature merge|split` (`packages/vault/src/{cluster,cli,db,index}.ts`), and verified `pnpm typecheck`, `build`, `34/34` tests, plus manual CLI runs (`cluster`, `feature split`, and `feature merge` against two real project sessions in local SQLite).
>
> **Additional / changed from the issue:**
> - Added `SAVEPOINT` nesting in `withTransaction` (`db.ts`), `TargetFile` / `AbsolutePath` path matching, `synthetic` cluster isolation, full `CONTINUES`/`SHIPPED_AS`/`DECIDED_FOR` sync on merge/split, `vault cluster` CLI command, and adapted the 4 commits stacked on BMC-12.
>
> **PR & adapted commit plan (In Review, merge with a merge commit):**
> - PR #4: https://github.com/Team-Managed/buymychat/pull/4 (`tyra/bmc-13-link-separate-sessions-into-features`)
> - Commits: `a14a646` (savepoint transactions), `c8bc59a` (clustering, commit matching, merge/split), `c257c3c` (CLI commands), `b4f01e6` (unit/CLI tests).

**Kunal**, 2026-12-04 16:57 UTC:

> **Contract change from BMC-10, affecting PR #4**
>
> Linking sessions uses the extraction model and `ANTHROPIC_API_KEY`. Under Agent context 7.11 that's now OpenAI `gpt-6-luna`, through `OPENAI_API_KEY`. The product makes no Anthropic API calls.
>
> PR #4 sits on the PR #2 stack, which needs a rebase onto BMC-10's new head `62ecd92`. The BMC-12 comment has the details, the expected conflicts and the OpenAI request shape.

**Kunal**, 2026-12-04 18:37 UTC:

> **Dec 5 update (cloud store: BMC-47).** After `vault feature merge` or `split`, republish the affected features. `vault publish` replaces a feature's rows in one transaction, so no stale rows stay in the cloud.

**Kunal**, 2026-12-04 18:58 UTC:

> **What to update before merging PR #4 (Dec 5 architecture decisions)**
>
> 1. **Merge `main` into the branch.** `main` now has PR #1 (Claude Code parser, OpenAI redaction) and PR #2 (OpenAI extraction, frozen approved nodes), so this PR conflicts.
> 2. **Remove the old Anthropic code.** The product makes no Anthropic API calls (Agent context §7.11).
>    - Delete `packages/vault/src/anthropic.ts`.
>    - Remove the `claude-haiku-5-5` and `claude-sonnet-5-5` constants from `packages/vault/src/constants.ts`.
>    - Remove `ANTHROPIC_API_KEY` from `.env.example` and from `tests/cluster.test.ts`.
>    - Use `main`'s OpenAI client instead.
> 3. **Model calls.** Any model call in clustering goes through the same client, which BMC-47 routes through `/api/model/*`.
> 4. **Keep the merge order:** #4, #5, #6, #7, #8, then #9. Use merge commits, not squash.

**Kunal**, 2026-12-05 17:02 UTC:

> **PR #4 closed without merging (Kunal's decision, Dec 5).** Tyra's branch `tyra/bmc-13-link-separate-sessions-into-features` is kept at `b4f01e6`.
>
> * Main now groups sessions into a feature by hand with `vault ingest --feature-id <id> --feature-title "<title>"` (BMC-69). The first live listing was built that way, so the demo doesn't need automatic clustering.
> * The vault CLI has moved on (`review`, `publish`, `trajectory`, device commands, strict argument checks), so `vault cluster` would need a rewrite. As written, it also re-redacts every session through the paid model route.
> * Cluster naming used Claude Haiku through `anthropic.ts`, and the product makes no Anthropic calls (§7.11).
>
> If automatic grouping comes back, `cluster.ts`, the savepoint support in `withTransaction` and the tests should carry over almost unchanged. Everything `cluster.ts` needs from `db.ts` still exists on main. I'm moving this issue to Canceled.
