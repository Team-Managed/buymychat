# BMC-78: Source adapters: import chats from any coding agent (Claude Code, Antigravity, Codex)

- **Status:** In Progress
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Assignee:** Kunal
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-78-source-adapters-import-chats-from-any-coding`
- **Linear:** https://linear.app/buymychat/issue/BMC-78/source-adapters-import-chats-from-any-coding-agent-claude-code

Kunal, Dec 5: our names, structure and code stay flexible, and pluggable across coding agents such as Claude Code, Codex and Antigravity (Agent context §9). Today the source is a `--source claude-code|local-agent` option, and its checks are spread through `parse-core.ts`, `discover.ts`, `types.ts` and the Chats tool allow list in `trajectory-core.ts`. Codex isn't supported.

This ticket has two parts. Part 1 is no longer a stretch goal: [BMC-24](BMC-24.md) needs it.

## Part 1: import from worktrees and subfolders (Kunal, Dec 6)

Our work happens in git worktrees and sometimes in subfolders of the repo. Claude Code keeps each of those chats in its own folder, named after the folder Claude Code started in. Today discovery reads only the repo root's folder, so those chats are missed.

**Done when**

* Discovery also reads the Claude Code folders of the repo's git worktrees (from `git worktree list`) and of subfolders inside the repo.
* It still never reads other repos. A chat counts only when it was started in the repo, one of its worktrees, or a folder inside one of them.
* Tests: a worktree's chats and a subfolder's chats are found; a chat from another repo whose path starts the same way (such as `Agentic-Markets-old`) is not.

## Part 2: one source adapter per coding agent

**Done when**

* One `ChatSource` interface holds everything source-specific: its id, how to find its chat files, how to read the session id inside a file, `parse(text)` returning our turns (§7.2), and its tool allow list for Chats (§7.14).
* Claude Code moves behind it with no change in output. A test compares turns and chat ids before and after on a fixture.
* Antigravity moves behind it under the id `antigravity`, which replaces the vague `local-agent`. Its chat ids don't change, because [BMC-49](BMC-49.md) already hashes them with `antigravity`.
* A Codex source turns Codex chat files into the same turns. Codex stores chats by date, not by project, so the adapter keeps only chats whose working folder is this repo or one of its worktrees. Check the format on a real Codex chat from this repo before writing the parser.
* Codex gets its own tool allow list for Chats: only local tools such as the terminal and file edits. Everything else is dropped as third-party, as for the other agents.
* The CLI's `--source`, the MCP's `import` and the web import accept every source id.
* Only adapters know an agent's own field names (such as `sessionId`). Everything else uses the §9 names.
* Our own listings still use only this project's chats (AGENTS.md rule 1).

<details>
<summary>Agent notes</summary>


**Start after** [BMC-49](BMC-49.md)'s PR 1 (the rename pass) merges. It renames the same files (session becomes chat), and it already changes the chat id to a hash of the source agent plus the session id read from inside the file, in the shared parser. This ticket moves "read the session id" into each adapter without changing the result.

**Code:** `packages/vault/src/parse-core.ts` (the `source` switch), `parse.ts`, `discover.ts` (`claudeCodeProjectDir` and `discoverClaudeCodeSessions` read one folder and skip files outside it), `types.ts` (`source: "local-agent" | "claude-code"`), `trajectory-core.ts` (the allow list, which becomes `chats-core.ts` after the rename), and the `--source` parsing in `cli.ts`.

**Worktrees and subfolders:** take worktree paths from `git worktree list --porcelain`, because worktrees can live outside the repo folder. Claude Code names each folder after its start folder, with every character that isn't a letter or digit turned into `-`. So the folder name alone can't tell `repo/sub` from `repo-sub`. Confirm each candidate with the working folder (`cwd`) that Claude Code writes inside the chat file.

**Codex:** Codex keeps chats by date (under `~/.codex/sessions/`), and each file records its working folder. Check both on a real Codex chat from this repo.

**Browser:** the interface and the parsers go in `@buymychat/vault/core`. They must stay free of `node:` imports, and [BMC-58](BMC-58.md)'s tests enforce that. Discovery stays Node-only.

**Cut order:** Part 1 ships first. Part 2 is lower in the cut order than the demo flows: if Sunday runs late, it's cut and doesn't ship (see the work plan document).

</details>

## Commit plan

1. `BMC-78: find chats from the repo's worktrees and subfolders`
2. `BMC-78: test that worktree and subfolder chats are found and other repos' chats are not`
3. `BMC-78: add the ChatSource interface and move Claude Code behind it`
4. `BMC-78: move Antigravity behind it as the antigravity source`
5. `BMC-78: add a Codex source that keeps only this repo's chats`
6. `BMC-78: accept every source in the CLI, the MCP and the web import`

## Comments

**Kunal**, 2026-12-05 19:28 UTC:

> Dec 6 (Kunal approved; Agent context §9, chat row): a chat's id becomes a hash of the **source agent plus that agent's session id**. Today `hashSessionId(sessionId)` in `parse-core.ts` hashes only the session id, so ids from Claude Code and Codex could collide. Changing it changes existing chat ids. Re-approving any local Chats exports is enough. The live listing's quotes get the new ids when it's next published.

**Kunal**, 2026-12-05 20:06 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: part 1 is now importing from the repo's worktrees and subfolders (no longer a stretch goal; BMC-24 needs it). The chat id change moved to BMC-49, so Claude Code's output really is unchanged here. Codex keeps only chats from this repo and its worktrees, and gets its own Chats tool allow list. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:31 UTC:

> Part 1 started (Claude Code session for Kunal). Worktree: `~/.herdr/worktrees/Agentic-Markets/kunal-bmc-78-source-adapters-import-chats-from-any-coding`.
>
> Plan, in `packages/vault/src/discover.ts` and its tests only:
> - Take the repo's worktrees from `git worktree list --porcelain`.
> - Look at Claude Code folders named after the repo, a worktree, or a folder inside one of them.
> - Keep a chat only when the first `cwd` written in the file is the repo, a worktree, or a folder inside one. That rejects `Agentic-Markets-old` and other look-alike folders.
> - Tests: worktree chats and subfolder chats are found; a look-alike repo's chats are not.
>
> Found while checking: chats from worktrees that were already removed (bmc-15, bmc-20, bmc-48, bmc-53, bmc-61, tyra-bmc-37) still sit in Claude Code's folders, but `git worktree list` no longer shows those paths. Part 1 as written won't find them. Raised with the coordination session.
