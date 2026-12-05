# BMC-66: Docs: every flow in every client, web upload, and the browser as a device

- **Status:** Done (completed 2026-12-05)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-66-docs-every-flow-in-every-client-web-upload-and`
- **Linear:** https://linear.app/buymychat/issue/BMC-66/docs-every-flow-in-every-client-web-upload-and-the-browser-as-a-device

On Dec 5 Kunal decided that a user can onboard, sell and buy end to end from any one client: the web app, the CLI or the MCP. The web app gets a chat upload flow too. The repo docs still describe a local-only studio and graph explorer, so they need to catch up.

**Done when**

* `docs/PLAN.md`:
  * "How it runs" and "Web app" describe the three clients plus other teams' agents, the browser as a device, and web upload that keeps raw chats in the browser.
  * The route list drops `/studio` and adds `/start`, `/sell`, `/sell/new` and `/wallet`.
  * A risk row for web upload.
* `README.md`: the bullets and repo table say the same. The diagram shows three clients on one API.
* `AGENTS.md`: the `apps/web` row no longer says "local graph explorer and studio".
* Agent context §6, §7.1, §7.6, §7.12 and a new §7.16 (the flow matrix) are already updated in Linear. The repo docs point to them rather than copying them.

<details>
<summary>Agent notes</summary>


Docs only, one small PR, merge commit. Reviewed with `/ponytail:ponytail-review` before Kunal merges, the same as [BMC-51](BMC-51.md).

</details>

### Commit plan

1. `BMC-66: PLAN describes the three clients, web upload and the browser device`
2. `BMC-66: README and AGENTS match`

## Comments

**Kunal**, 2026-12-05 09:46 UTC:

> PR #16 is open: https://github.com/Team-Managed/buymychat/pull/16. It has two commits, `a024e89` (PLAN) and `c8c79d4` (README and AGENTS). A `/ponytail:ponytail-review` is running, and its fixes will come back for Kunal's OK before the merge.

**Kunal**, 2026-12-05 09:52 UTC:

> I pushed `50c936c` to PR #16, which fixes everything the ponytail review found:
> * The MCP tools are named `review_list` and `review_set`. The README had said `review`.
> * The diagram now shows buyers calling `/ask` and `/pack` directly, not only through the broker.
> * The working graph can be SQLite or IndexedDB.
> * There's one answer to who signs a publish: the owner's key, or a device it approved.
> * Features that aren't built yet are tagged with their BMC numbers.
> * `packages/governed` is in both repo tables.
> * Smaller wording fixes: "rule-redacted" in the browser, the MetaMask steps, `run_panel`.
>
> The review's training-data point is covered by BMC-67, because Kunal decided training data works in every client. The PR is ready for Kunal to merge.

**Kunal**, 2026-12-05 10:13 UTC:

> Merged as `52cb77e` (PR #16, a merge commit), after Kunal confirmed. `docs/PLAN.md`, `README.md` and `AGENTS.md` now describe every flow in every client, web upload and the browser as a device, with unbuilt parts tagged by issue. The worktree and branch are removed.
