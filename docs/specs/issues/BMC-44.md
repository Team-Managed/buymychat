# BMC-44: Set repo rules: no squash merges, protect main from force-push, PR template

- **Status:** Done (completed 2026-12-03)
- **Milestone:** Day 0 · Thu Dec 3: Setup
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-44-set-repo-rules-no-squash-merges-protect-main`
- **Linear:** https://linear.app/buymychat/issue/BMC-44/set-repo-rules-no-squash-merges-protect-main-from-force-push-pr

ETHGlobal may disqualify submissions with large single commits or missing history. With several agents (Claude, Codex) and two people committing in parallel, the repo itself has to make the safe path the default.

**Done when**

* In the GitHub repo settings, squash merging is **disabled** and merge commits are enabled, so a PR's small commits stay visible on `main`.
* `main` can't be force-pushed or deleted. **PRs are expected but not enforced.** Kunal asked for loose rules, so direct pushes still work and no reviews are required. A person still checks each PR before merging.
* `.github/pull_request_template.md` exists, with sections for what changed, how it was tested, new versus reused code, AI usage, and a checklist.
* `AGENTS.md` has a "Commits and PRs" section that every agent reads.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 4a.

**Who:** Kunal, as the repo admin. Changing repo settings needs his say-so. An agent can make the change through `gh api` once he confirms.

**Settings via the GitHub API:**

* Applied: `PATCH /repos/Team-Managed/buymychat` with `allow_squash_merge=false`, `allow_merge_commit=true`, `allow_rebase_merge=true`, `delete_branch_on_merge=true`.
* Applied: branch protection on `main` that blocks force pushes and deletions only. PRs, reviews and status checks aren't required, and admins aren't bound by it.

**First commits:** the setup in [BMC-5](BMC-5.md) goes in as several small commits, straight to `main` before protection is switched on, because an empty repo can't have a PR. After that, everything goes through PRs.

</details>

### Commit plan

1. `BMC-44: add PR template`
2. `BMC-44: add commit and PR rules to AGENTS.md`
3. Repo settings change (no commit)

## Comments

**Kunal**, 2026-12-03 18:33 UTC:

> Done. Kunal asked for loose rules: PRs are the normal path to `main`, but nothing blocks direct pushes.
>
> **Repo settings applied (Dec 4):**
> - Squash merging is **off**, so a PR's small commits stay visible on `main` (the ETHGlobal history rule). Merge commits and rebase merges are both on.
> - Branches are deleted automatically after merging.
>
> **Branch protection on `main`:**
> - Force-pushes and deleting the branch are blocked. Admins aren't bound by this.
> - No PRs are required, and there are no required reviews or status checks.
>
> **PR template:** `143844a` BMC-44: add PR template.
>
> **Rules for agents:** these were already in `AGENTS.md` ("Commits and PRs").
>
> If any of this gets in the way, remove it under Settings → Branches, or ask an agent to run `gh api -X DELETE repos/Team-Managed/buymychat/branches/main/protection`.
