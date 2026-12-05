# BMC-69: vault ingest --feature-title: create the feature node on ingest

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Labels:** Graph
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-69-vault-ingest-feature-title-create-the-feature`
- **Linear:** https://linear.app/buymychat/issue/BMC-69/vault-ingest-feature-title-create-the-feature-node-on-ingest

No merged command creates a `feature` node, so the CLI can't produce anything to review or publish. `vault ingest --feature-id X` only links sessions to a feature node that already exists, and it throws `Feature node not found` otherwise. `vault cluster`, which creates features automatically, is still in PR [Team-Managed/buymychat#4](https://github.com/Team-Managed/buymychat/pull/4) ([BMC-13](BMC-13.md)), and that PR is stale. This blocks the first listing ([BMC-24](BMC-24.md)).

Kunal chose this small fix over waiting for PR [Team-Managed/buymychat#4](https://github.com/Team-Managed/buymychat/pull/4) (Dec 5). The first listing needs only one hand-named feature.

**Done when**

* `vault ingest --feature-id <id> --feature-title "<title>"` creates the feature node if it doesn't exist, then links each ingested session to it with `BUILT_IN`, as today.
* The new node is `proposed`, so `vault review` ([BMC-57](BMC-57.md)) shows it and a person approves it. `vault publish` needs the feature node approved, because the store takes the listing title from it (PR [Team-Managed/buymychat#21](https://github.com/Team-Managed/buymychat/pull/21)).
* If the node already exists, ingest leaves it as it is: the title flag doesn't rename it.
* Without `--feature-title`, a missing feature still fails before any model call, and the message names the flag.
* `--feature-title` without `--feature-id` fails with a clear message.
* One test covers creating the node, linking it, and the error without a title.

<details>
<summary>Agent notes</summary>


**Where:** `packages/vault/src/extract.ts` (`ExtractOptions.featureTitle`, `ingestSessionToDb`) and `packages/vault/src/cli.ts` (flag and help). Create the node inside `ingestSessionToDb`'s existing transaction, after extraction, so a failed model call leaves no empty feature. Keep the fail-fast check before extraction for the no-title case. The MCP's `ingest` tool ([BMC-65](BMC-65.md)) gets this for free, because it calls `ingestSessionToDb` too.

**Node shape:** `type: "feature"`, the given title, an empty body, `status: "proposed"`, and `synthetic` from the session. The title is public (it becomes the listing title), and `vault review` runs the leak scanner on it before approval.

**Not in scope:** automatic clustering, merge and split. Those are [BMC-13](BMC-13.md) (PR [Team-Managed/buymychat#4](https://github.com/Team-Managed/buymychat/pull/4)), and this doesn't conflict with `vault cluster`.

**Unknown flags** must keep failing the way the other commands do (commit 40bdaaa).

</details>

### Commit plan

1. `BMC-69: ingest creates the feature node from --feature-title`
2. `BMC-69: test feature creation on ingest`

## Comments

**Kunal**, 2026-12-05 14:07 UTC:

> Started. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-69-vault-ingest-feature-title-create-the-feature` on `kunal/bmc-69-vault-ingest-feature-title-create-the-feature`, from `origin/main` at `f3b2f3b`. I'm working it from the BMC-57 session (Herdr space BMC-57) and will continue to BMC-24 next.

**Kunal**, 2026-12-05 14:09 UTC:

> PR open: https://github.com/Team-Managed/buymychat/pull/22 (2 commits, as planned).
>
> `vault ingest --feature-id <id> --feature-title "<title>"` creates the feature node (proposed, empty body, synthetic from the session) inside ingest's transaction after extraction succeeds, then links sessions with `BUILT_IN`. It never renames an existing node. Without the title, a missing feature still fails before any model call, and the message names the flag. `ExtractOptions.featureTitle` is there for BMC-65's ingest tool. 61 vault tests pass, one of them new.
>
> It touches `cli.ts` near PR #21 (BMC-57), so whichever merges second may need a small conflict fix.

**Kunal**, 2026-12-05 15:10 UTC:

> **Second review of PR #22 (Dec 5). One fix pushed, Kunal approved it:** `4531191` The CLI now checks for a missing feature, when no title is given, right after opening the graph, before the session loop. Before, the redaction model review ran first, so `vault ingest --feature-id typo` spent redaction calls before failing. The `runCli` ingest test now counts model requests and asserts that a mistyped ID costs none. Without the fix it saw 3. Vault 61/61. A trial merge with #21 passes 65/65. CI is green.

**Kunal**, 2026-12-05 15:12 UTC:

> **Merged (Dec 5).** Kunal approved the merge. PR #22 was merged to `main` as `170f620`, as a merge commit (4 commits kept), right after #21. The trial merge of both had passed 65/65. `--feature-title` was already used to create the feature node of the first live listing (BMC-24). If PR #18 (BMC-58) merges after this, the session handling Tyra's PRs carries `featureTitle` into `extract-node.ts`, as agreed. Done.
