# BMC-6: Keep this project's chats from being deleted

- **Status:** Todo
- **Milestone:** Day 0 · Thu Dec 3: Setup
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-6-keep-this-projects-chats-from-being-deleted`
- **Linear:** https://linear.app/buymychat/issue/BMC-6/keep-this-projects-chats-from-being-deleted

Our build chats are the product. By default, Claude Code deletes local chat files after 30 days.

**Done when** every teammate has:

* Set `"cleanupPeriodDays": 3650` in `~/.claude/settings.json`.
* Checked the same for every other coding agent they build with (Codex, Antigravity), so none of them deletes this project's chats.
* Run every build chat from the repo root or one of its git worktrees, so import finds it.

Personal and company chats are never listed.

**Status (Dec 6):** Kunal's `~/.claude/settings.json` has no `cleanupPeriodDays` yet, so the 30-day default applies, and his Dec 3 chats would be deleted around Jan 2. Kunal sets it himself. Tyra's machine hasn't been checked.

<details>
<summary>Agent notes</summary>


**How:** add `"cleanupPeriodDays": 3650` at the top level of `~/.claude/settings.json`. Never set it to 0. Check it with `grep cleanupPeriodDays ~/.claude/settings.json`. Agents never edit a teammate's settings; the teammate does it.

**Where chats go:** Claude Code files each chat as one `.jsonl` file in `~/.claude/projects/<folder path with every / replaced by ->/`. Subagent turns are in the same file, marked `isSidechain`.

**Where our chats are:** in the repo root's folder, and in the folders of the repo's git worktrees (ours are in `~/.herdr/worktrees/Agentic-Markets/`). A chat started from a subfolder inside the repo gets its own folder too. The parser from [BMC-10](BMC-10.md) reads each file, and [BMC-78](BMC-78.md) part 1 makes import find the worktree and subfolder folders (E5). Import never reads other repos.

**Other coding agents:** Codex stores chats by date, not by project. Its adapter keeps only chats whose working folder is this repo or one of its worktrees ([BMC-78](BMC-78.md)). Check Codex's and Antigravity's own retention settings, so they don't delete chats either.

**Planning chats:** Kunal's planning chats are in the repo root's folder.

</details>

## Commit plan

None. This is a setting on each machine, not code.

## Comments

**Kunal**, 2026-12-05 20:07 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: our chats live in the repo root and its worktree folders (import finds them through BMC-78 part 1), Kunal's `~/.claude/settings.json` has no `cleanupPeriodDays` yet (Kunal sets it), and Codex and Antigravity retention is added. Older comments are folded in; where they disagree, the description wins.
