# BMC-46: Add the In Review status to the agent workflow

- **Status:** Done (completed 2026-12-04)
- **Milestone:** Day 1 · Fri Dec 4: Graph and agents
- **Assignee:** Kunal
- **Created:** 2026-12-04
- **Branch:** `kunal/bmc-46-add-the-in-review-status-to-the-agent-workflow`
- **Linear:** https://linear.app/buymychat/issue/BMC-46/add-the-in-review-status-to-the-agent-workflow

The BMC team now has an **In Review** status, between In Progress and Done. An issue moves there when its PR opens and stays there until the PR is merged to `main`. Only then does it move to Done.

The Agent context doc (rule 6) already says this. `AGENTS.md` still tells agents to move issues straight to Done.

**Done when** `AGENTS.md` describes the In Review step, and the PR is merged.

### Commit plan

1. `BMC-46: move issues to In Review while their PR is open`

## Comments

**Kunal**, 2026-12-04 03:59 UTC:

> PR opened: https://github.com/Team-Managed/buymychat/pull/3
>
> * `AGENTS.md`: issues now move to In Review when their PR opens, and to Done only after the PR is merged to `main`. One commit, `BMC-46: move issues to In Review while their PR is open`.
> * Rule 6 in the Agent context doc was already updated to match.
> * The In Review status was added to the BMC team in Linear settings. BMC-10 and BMC-12 moved there, because their PRs (#1, #2) are still open.
>
> Next: a person reviews #3 and merges it with a merge commit, not squash.

**Kunal**, 2026-12-04 04:02 UTC:

> Merged: https://github.com/Team-Managed/buymychat/pull/3 (merge commit `15fa18a`).
>
> The review found a gap: the new rule only covered issues that end in a PR. A second commit, `BMC-46: say how to close issues that have no PR`, closes it. Issues with no PR (BMC-8, BMC-18, BMC-24 and others) get a summary comment and go straight to Done. Rule 6 in the Agent context doc says the same.
>
> The commit plan grew from one commit to two.
