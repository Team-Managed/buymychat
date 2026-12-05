# BMC-51: Update PLAN, README and AGENTS for the hosted architecture

- **Status:** Done (completed 2026-12-04)
- **Milestone:** Day 2 · Sat Dec 5: Revenue
- **Assignee:** Kunal
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-51-update-plan-readme-and-agents-for-the-hosted`
- **Linear:** https://linear.app/buymychat/issue/BMC-51/update-plan-readme-and-agents-for-the-hosted-architecture

**Why.** The architecture changed on Dec 4–5 ([BMC-47](BMC-47.md), [BMC-48](BMC-48.md)), and the repo docs still describe knowledge agents running on laptops behind a tunnel. Kunal wants the doc changes in their own small PR, merged to `main` quickly after a review, instead of riding along with [BMC-47](BMC-47.md)'s code.

**What.** Docs only, no code:

* `docs/PLAN.md`**:**
  * the storage paragraph, plus new "Where data lives" and "How it runs" sections
  * a money-flow note on hosted payouts and fork splits
  * the ENS access sentence ("creator's key")
  * the Web app paragraph
  * the "Not building" line on databases
  * two risk rows: node bodies leaking from the cloud copy, and abuse of the hosted model calls
* `README.md`**:** the architecture diagram, the Vault, Knowledge agent and Broker bullets, and the repo table.
* `AGENTS.md`**:** the repo table, plus one line on where published data lives.

**Not in this PR:** the training-data docs (product row, licence, risk rows) stay with [BMC-50](BMC-50.md)'s own PR.

**Done when** the PR is reviewed with `/ponytail:ponytail-review` and merged with a merge commit. [BMC-47](BMC-47.md)'s branch then drops its own copies of these doc edits.

<details>
<summary>Agent notes</summary>


* The source text comes from the docs the [BMC-47](BMC-47.md) session drafted, plus `scratchpad/cloud-db-proposal.md` ("Repo docs").
* Work in a separate git worktree based on `origin/main`. The main checkout holds the [BMC-47](BMC-47.md) session's uncommitted work.
* Contracts referenced: Agent context §6, §7.1, §7.3, §7.4, §7.10, §7.11 and §7.12.

</details>

## Commit plan

1. `BMC-51: add where data lives and how it runs to the plan`
2. `BMC-51: describe hosted payouts, publishing and the new risks in the plan`
3. `BMC-51: redraw the README architecture for the hosted API`
4. `BMC-51: update the repo tables in README and AGENTS`

## Comments

**Kunal**, 2026-12-04 19:08 UTC:

> **PR opened:** https://github.com/Team-Managed/buymychat/pull/10, from `kunal/bmc-51-update-plan-readme-and-agents-for-the-hosted` into `main`.
>
> **Commits** (adjusted from the plan to one per file, so no hunk splitting was needed):
> - `0800d95` BMC-51: describe the hosted architecture in the plan
> - `600ceb6` BMC-51: redraw the README architecture for the hosted API
> - `93b3ab6` BMC-51: update the AGENTS repo table for the hosted API
>
> **Training-data docs** are left for BMC-50's PR.
>
> **Review:** `/ponytail:ponytail-review` ran on the PR. It flagged three one-line accuracy fixes:
> - `AGENTS.md`: the OpenAI-key wording contradicts Agent context §7.10 and today's code.
> - `README.md`: "no API key needed" isn't true until BMC-47 lands.
> - `PLAN.md`: lineage is written by the forking creator, not the hosted knowledge routes.
>
> These go in before merge if Kunal approves. Merge with a merge commit.

**Kunal**, 2026-12-04 19:17 UTC:

> **Merged:** PR #10 went into `main` as merge commit `349cb5e`, approved by Kunal. It has 5 commits:
> - `0800d95` plan
> - `600ceb6` README
> - `93b3ab6` AGENTS
> - `bbf43b9` five fixes from the ponytail review
> - `6c531c9` open-market wording
>
> The docs now cover the hosted architecture (Neon, one Next.js app on Vercel, hosted model calls) and the Dec 5 open market. The training-data docs are still with BMC-50.
