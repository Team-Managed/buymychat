# BMC-45: Keep specs, prompts and planning artifacts in the repo

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Assignee:** Kunal
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-45-keep-specs-prompts-and-planning-artifacts-in`
- **Linear:** https://linear.app/buymychat/issue/BMC-45/keep-specs-prompts-and-planning-artifacts-in-the-repo

ETHGlobal allows spec-driven development, but the specs, prompts and planning artifacts have to be in the submission repo, so judges can see how the team directed the AI. We direct every agent with the Linear context doc, the issue specs and `AGENTS.md`, so they belong in the repo.

Everything here merges by 17:00 IST (E1).

**Done when**

* `docs/specs/agent-context.md` is an export of the Linear document "Agent context: read this before starting any BMC issue".
* `docs/specs/issues/BMC-<n>.md` exists for every issue in the project: title, description, Agent notes, commit plan and final status.
* `docs/specs/README.md` explains how we worked: Linear as the spec source, the agents we used (Claude Code, Codex and others), and how specs became PRs.
* The export runs on Sunday, each run as its own commit: one in the morning and one just before 17:00, so the history shows the specs changing. Never backdate an export or name a commit after a day that has passed.
* No email addresses appear in the export.
* The planning chats are handled as [BMC-26](BMC-26.md) decides: a redacted copy or a summary with a link to their listing.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 4a ("Specs in the repo").

**How:** an agent with the Linear MCP (`linear-buymychat`) reads the document and every `BMC` issue in the project and writes the Markdown files. A small script in `scripts/export-specs.ts` using the Linear API is fine too, if someone has an API key.

**Strip email addresses.** Linear returns assignees, creators and comment authors as email addresses, and one of them is the work email that [BMC-26](BMC-26.md) removes from the planning chats. Replace each with the person's first name (Kunal, Tyra), and search the export for `@` before committing.

**The planning chats:** the rules mention prompts, and the planning chats are the biggest prompts we have. [BMC-26](BMC-26.md) makes the choice between the two options:

* **Option A:** commit a redacted copy in `docs/specs/planning-chat.md`, after [BMC-26](BMC-26.md)'s review. This is full transparency. The listing then sells the Ask and the Pack, and its Chats aren't for sale, since the repo gives them away.
* **Option B:** commit only a summary, with a link to the listing.

**Never** include secrets, the company Linear data, or anything [BMC-26](BMC-26.md) removed.

</details>

## Commit plan

1. `BMC-45: add docs/specs README`
2. `BMC-45: export specs (Sun morning)`
3. `BMC-45: export specs (before submission)`
4. `BMC-45: add planning chat (redacted)` or `BMC-45: add planning chat summary`, per [BMC-26](BMC-26.md)

## Comments

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: exports run on Sunday (morning, and before 17:00 IST) with no backdated Fri or Sat commits, email addresses are stripped from exports, the planning-chat choice now lives in BMC-26, and "agent access" became Ask and Pack. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:40 UTC:

> Started. Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-45-keep-specs-prompts-and-planning-artifacts-in`, branch `kunal/bmc-45-keep-specs-prompts-and-planning-artifacts-in`.
>
> Plan:
>
> 1. `docs/specs/README.md`: how we worked (Linear as the spec source, the agents, specs to PRs).
> 2. `scripts/export-specs.ts`, run with `pnpm specs:export`. It reads the two project docs ("Agent context" and "Work plan to submission") and every issue in the project, with comments in a compact form, from the Linear API, and writes `docs/specs/agent-context.md`, `docs/specs/work-plan.md` and `docs/specs/issues/BMC-<n>.md`. It replaces people with first names, strips email addresses, user ids and anything that looks like a key, and refuses to write if any slip through.
> 3. Export run 1 now (Sunday morning), its own commit. Run 2 just before 17:00 IST, its own commit.
> 4. The planning chat follows BMC-26's choice.
>
> The script needs a Linear API key (`LINEAR_API_KEY` in `.env`, read-only is enough). Asked the coordination session for one.
