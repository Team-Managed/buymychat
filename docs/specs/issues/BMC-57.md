# BMC-57: vault review: approve or reject graph nodes from the terminal

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Graph
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-57-vault-review-approve-or-reject-graph-nodes-from`
- **Linear:** https://linear.app/buymychat/issue/BMC-57/vault-review-approve-or-reject-graph-nodes-from-the-terminal

Right now nobody can publish anything. `vault publish` uploads only approved nodes, and nothing in the CLI approves a node. `setNodeStatus()` in `packages/vault/src/db.ts` exists, but no command calls it. The local studio ([BMC-40](BMC-40.md)) and graph explorer ([BMC-17](BMC-17.md)) were going to do this. Both are canceled, because a hosted app can't read the laptop's graph.

This command is the review step for the CLI (Agent context §7.16, step 6). The plan says a person reviews everything before it's published, so it's also a safety step.

**Done when**

* `vault review` lists the features in `data/graph.sqlite` with their counts of proposed, approved and rejected nodes.
* `vault review <featureId>` walks through the feature's proposed nodes one at a time. Each shows its type, title, body and provenance quotes (the quotes get published with the node), plus any redaction marks on those quotes. The keys are approve, reject, skip and quit.
* `vault review <featureId> --approve-all` and `--reject <nodeId>` work without prompts, so the MCP and scripts can use them.
* It refuses to approve a node whose quote still trips the leak scanner, and says why.
* At the end it prints what to run next: `vault publish <featureId> --listing <name>`.
* Tests cover approve, reject, approve-all, and the leak-scanner refusal.

<details>
<summary>Agent notes</summary>


**Where:** `packages/vault/src/cli.ts` plus a small `review.ts`. Reuse `setNodeStatus()` and `getFeatureSubgraph()` from `db.ts`. Don't add a second status writer.

**Prompts:** use `node:readline/promises`, not a new dependency. When stdin isn't a TTY, require the flag forms and fail with a clear message.

**Leak check:** reuse the scanner the trajectory flow uses ([BMC-50](BMC-50.md) rules in `redact.ts` and `trajectory.ts`). Don't write a new one.

**MCP:** the MCP's seller tools call the same functions, so keep the logic in `review.ts`, away from the readline code.

**Unknown flags** must fail the way the other commands do (commit 40bdaaa).

**Unblocks** [BMC-26](BMC-26.md) (review the planning chat) and [BMC-24](BMC-24.md) (first listing).

</details>

### Commit plan

1. `BMC-57: list features with node counts by status`
2. `BMC-57: review one feature's nodes interactively`
3. `BMC-57: add --approve-all and --reject for scripts`
4. `BMC-57: refuse nodes whose quotes trip the leak scanner`
5. `BMC-57: tests for review`

## Comments

**Kunal**, 2026-12-05 13:38 UTC:

> Started. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-57-vault-review-approve-or-reject-graph-nodes-from` on `kunal/bmc-57-vault-review-approve-or-reject-graph-nodes-from`, from `origin/main` at `e41c253`. Herdr space BMC-57. BMC-24 follows in its own worktree once this merges.

**Kunal**, 2026-12-05 14:04 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/21 (8 commits: the 5 in the commit plan plus 3 fixes from the ponytail review).
>
> **What's in it**
> - `vault review` lists features with proposed, approved and rejected counts. `vault review <featureId>` walks the proposed nodes (approve, reject, skip, quit) and shows each node's quotes and redaction marks. `--reject <nodeId>`, which can repeat, and `--approve-all` work without prompts. Without a terminal, the prompt form refuses and names those flags.
> - Approval is refused when `scanForLeaks` (redact.ts) still finds something in the node's title, body, data or quotes. `--approve-all` skips those nodes, lists them and exits 1.
> - The logic lives in `packages/vault/src/review.ts` and is exported for BMC-65's `review_list` and `review_set`. `setNodeStatus()` is still the only status writer.
> - Found in review: `vault publish` now refuses a feature whose own feature node isn't approved. The store takes the listing title from that node (`store.ts` SUMMARY_COLUMNS), so a listing published without it would go live with a null title.
> - Approve-all loads the graph once: 1,511 nodes take 0.47 s. The first version took 26 s for 600.
>
> **Blocker for BMC-24 (outside this issue):** no merged command creates `feature` nodes. `vault ingest --feature-id` needs the feature node to exist already, and `vault cluster` is still in PR #4 (BMC-13), which is stale. Until then `vault review` lists nothing for real graphs. Raising it on BMC-24.

**Kunal**, 2026-12-05 15:10 UTC:

> **Second review of PR #21, with an independent reviewer (Dec 5). Three fixes pushed, Kunal approved each commit:**
>
> - `91d7313` The review list now includes a `synthetic` field (AGENTS.md: the synthetic label must show everywhere). Only the interactive walk showed it before. This list is the same function BMC-65's `review_list` will use.
> - `3783c7e` `visible()` also prints C1 controls (U+0080–U+009F) and bidi overrides as `\uXXXX`. These could run as terminal commands or reorder the text a reviewer reads.
> - `4345410` `--reject` checks every ID against one graph load, then rejects them all in one transaction. A mistyped ID now rejects nothing. On the real 436-node graph, 205 rejects take 0.22 s instead of 3.4 s.
>
> Vault 64/64. A trial merge of #21 + #22 onto main typechecks and passes 65/65. CI is green. Follow-up from the review: BMC-72, so the server also refuses a publish without its feature node (covers web and MCP).

**Kunal**, 2026-12-05 15:12 UTC:

> **Merged and deployed (Dec 5).** Kunal approved the merge. PR #21 was merged to `main` as `7c015fc`, as a merge commit, so all 11 commits are kept. Production deployed from `170f620`, which also includes #22 and #23. `vault review` was already used for the first live listing (BMC-24). Done.
