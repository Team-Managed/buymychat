# BMC-17: Graph explorer with approve and reject

- **Status:** Canceled (canceled 2026-12-05)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Labels:** Face, UI
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-17-graph-explorer-with-approve-and-reject`
- **Linear:** https://linear.app/buymychat/issue/BMC-17/graph-explorer-with-approve-and-reject

> [!IMPORTANT]
> **Dec 5 update (cloud store,** [BMC-47](BMC-47.md) **and** [BMC-48](BMC-48.md)**).** Any deployed view reads titles from `/api/l/<name>/preview`, not from an exported JSON. "Publish listing" now runs `vault publish <featureId>`, which uploads to the cloud store, and then writes the feature's ENS records. The approve and reject buttons can be server actions. The local SQLite is still never deployed. Where this note conflicts with the text below, this note wins.

Judges need to see the graph, and the creator needs a place to approve it.

**Done when**

* `apps/web` is generated with Next.js and added to the workspace.
* A graph view (React Flow) shows features, their sessions, and their Decision, Dead end and Fix nodes.
* Clicking a node shows its source message.
* Approve and Reject buttons change the node's status, and only approved nodes can be sold.
* "Publish listing" writes the feature's ENS records.

<details>
<summary>Agent notes</summary>


**Where:** `apps/web`. Create it with `pnpm create next-app apps/web` (TypeScript, App Router, Tailwind). Read the bundled Next.js docs in `node_modules/next/dist/docs/` before writing code. Use `@xyflow/react` (React Flow) for the graph view.

**Two modes:**

* **Local, for the creator:** reads `data/graph.sqlite` through the Vault's read helpers and shows everything, including bodies and provenance. Approve, Reject and Publish only work here.
* Deployed, for the public ([BMC-22](BMC-22.md)): shows only the titles, types and edges of approved nodes, taken from ENS, HCS or an exported JSON. Node bodies stay behind x402. Never deploy the local SQLite.

**Approve flow:** clicking a node shows its body and source quote. Approve or Reject updates its `status`. "Publish listing" calls the [BMC-16](BMC-16.md) helper to write the feature's ENS records.

**Synthetic:** show a visible badge on any node or listing with `synthetic = 1`.

</details>

**Update (Dec 3):** the explorer lives at `/studio/graph`, a local-only route guarded by `BUYMYCHAT_LOCAL=1`. The creator studio ([BMC-40](BMC-40.md)) reuses its graph view. Use UI kit components from [BMC-37](BMC-37.md). See Agent context section 7.12 for the full route map.

### Commit plan

The generated scaffold goes in its own commit, so it's clear what we wrote and what the tool generated.

1. `BMC-17: scaffold apps/web with create-next-app (generated)`
2. `BMC-17: add local-only guard for studio routes`
3. `BMC-17: load graph data from the vault`
4. `BMC-17: render graph with React Flow`
5. `BMC-17: show node detail with source quote`
6. `BMC-17: approve and reject nodes`
7. `BMC-17: publish a feature as a listing`

## Comments

**Kunal**, 2026-12-05 08:08 UTC:

> Canceled on Dec 5 (Kunal approved, from Tyra's request). This was a local-only page that read the laptop's graph file, and the hosted app can't do that. Its two jobs moved:
>
> * **Approving nodes** is now BMC-57 (`vault review`) for the CLI, BMC-62 (`/sell/new` review step) for the web, and BMC-65 (`review_list` / `review_set`) for the MCP.
> * **Showing judges the graph** is now the read-only graph of titles and edges on the listing page, BMC-39.
>
> The React Flow notes in this description still apply to BMC-39 and BMC-62. The full plan is in Agent context §7.16.
