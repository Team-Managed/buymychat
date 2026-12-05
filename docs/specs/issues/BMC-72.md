# BMC-72: POST /api/publish: refuse a listing whose top node isn't in the body

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-72-post-apipublish-refuse-a-listing-whose-top-node`
- **Linear:** https://linear.app/buymychat/issue/BMC-72/post-apipublish-refuse-a-listing-whose-top-node-isnt-in-the-body

The store takes a listing's title from its top node (`packages/agents/src/store.ts`, `SUMMARY_COLUMNS`). If a publish leaves that node out, the listing goes live with a null title in `/api/listings`, the preview and the project filter on `/listings`.

PR [BMC-57: vault review: approve or reject graph nodes from the terminal](https://linear.app/buymychat/review/bmc-57-vault-review-approve-or-reject-graph-nodes-from-the-terminal-15e99eb5d4eb) ([BMC-57](BMC-57.md)) closes this for the CLI only: `buildPublishBody` refuses when the top node isn't approved. A web publish (`/sell`, [BMC-63](BMC-63.md)) or an MCP publish ([BMC-65](BMC-65.md)) builds its own body, so it can still leave the node out. Found by the review of PRs [BMC-57: vault review: approve or reject graph nodes from the terminal](https://linear.app/buymychat/review/bmc-57-vault-review-approve-or-reject-graph-nodes-from-the-terminal-15e99eb5d4eb) to [BMC-71: paid answers search any word of the question](https://linear.app/buymychat/review/bmc-71-paid-answers-search-any-word-of-the-question-b78073208b78) on Dec 5.

## Done when

* `POST /api/publish` returns 400 when `nodes` has no top node for the listing. The error names the rule in listing words, for example "The listing's top node is missing from this publish." It never says "feature".
* The check accepts the top node's type before and after [BMC-79](BMC-79.md): `feature` today, `listing` once [BMC-79](BMC-79.md) renames it. [BMC-79](BMC-79.md) also switches the id it matches from `featureId` to the label.
* A test in `packages/agents/tests/publish.test.ts` covers it.
* Agent context §6 (publish validation) lists the rule.

<details>
<summary>Agent notes</summary>


**Where:** `packages/agents/src/publish.ts`, next to the existing node, edge and quote validation (about line 43). One check, written so it works on both sides of [BMC-79](BMC-79.md): `signed.nodes.some((n) => n.id === signed.featureId && (n.type === "feature" || n.type === "listing"))`. `featureId` and node type `feature` are today's code names; the label fills `featureId` until [BMC-79](BMC-79.md).

**Contract:** this is a new publish-validation rule, so update Agent context §6 first and tell the coordination session.

**Callers:** every client publishes through this route, so this one check covers them all. The CLI already refuses earlier (PR [BMC-57: vault review: approve or reject graph nodes from the terminal](https://linear.app/buymychat/review/bmc-57-vault-review-approve-or-reject-graph-nodes-from-the-terminal-15e99eb5d4eb)).

</details>

## Commit plan

1. `BMC-72: refuse a publish without its listing's top node`
2. `BMC-72: test the missing top node`

## Comments

**Kunal**, 2026-12-05 19:29 UTC:

> Dec 6, listing model (Kunal approved; Agent context §9): read this ticket as "refuse a **listing** whose own top node isn't in the body". The top node's type stays `feature` until BMC-79 renames it to `listing`.

**Kunal**, 2026-12-05 20:07 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: retitled to "listing" and its top node, moved to the Day 3 milestone and Todo, and the error text says "listing". The check accepts node type `feature` today and `listing` after BMC-79; the web publish is `/sell` (BMC-63), not `/sell/new`. Older comments are folded in; where they disagree, the description wins.
