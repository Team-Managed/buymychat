# BMC-10: Parse Claude Code transcripts into clean, redacted turns

- **Status:** Done (completed 2026-12-04)
- **Milestone:** Day 0 · Thu Dec 3: Setup
- **Labels:** Graph
- **Assignee:** Tyra
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-10-parse-claude-code-transcripts-into-clean`
- **Linear:** https://linear.app/buymychat/issue/BMC-10/parse-claude-code-transcripts-into-clean-redacted-turns

Read the `.jsonl` session files in `~/.claude/projects/<this repo's folder>/` and turn each one into a clean list of turns.

**Redaction rules**

* **Drop:** `accountUuid`, `organizationUuid`, `ownerAccountUuid`, `requestId`, `api-request` blobs, `file-history-snapshot`, attachment payloads.
* **Rewrite:** absolute paths, including `cwd`, become repo-relative. `sessionId` is hashed.
* **Scan:** tool outputs for API keys, private keys and `.env` contents, using gitleaks-style patterns.
* **Keep:** user and assistant text, tool calls, `gitBranch`, timestamps, `aiTitle`.

**Done when** the parser runs on the planning chat and the output has no email address, account ID or absolute home path. A small test covers that.

<details>
<summary>Agent notes</summary>


**Read first:** Agent context, section 4 (rules 1 and 2) and section 7.2 (the `Turn` type).

**Where:** `packages/vault/src/parse.ts` and `packages/vault/src/redact.ts`, with tests next to them. Add a `tsconfig.json` that extends `../../tsconfig.base.json`. Use `node:test` and `node:assert`; no test framework.

**Input:** each line of a session file is one JSON record with a `type`. A real transcript contains these types: `user`, `assistant`, `system`, `attachment`, `ai-title`, `file-history-snapshot`, `queue-operation`, `last-prompt`, `mode`, `permission-mode`, `session-owner`, `api-request`, `api-request-shape`, `api-request-blob`, `tools-used`, `bridge-session`. **Keep only** `user`**,** `assistant` **and** `ai-title`**.**

**Message content:** `message.content` is either a string or an array of Anthropic content blocks: `text`, `tool_use`, `tool_result` or `thinking`.

* Drop `thinking` blocks.
* A `tool_use` block fills `toolName` and `toolInput`.
* A `tool_result` block becomes its own turn with role `tool_result`.

**Fields to carry:** `uuid`, `parentUuid`, `sessionId` (hashed), `timestamp`, `gitBranch`, `cwd` (made repo-relative), `isSidechain`, and `message.usage` ([BUY-32](https://linear.app/buymychat/issue/BUY-32/benchmark-the-same-task-with-and-without-a-purchased-pack) needs it).

**Extra redaction patterns**, on top of the issue's list. Redact any string that matches:

* an email address
* a `~/...` or `~/...` path
* `sk-ant-` and other API key shapes
* `0x` followed by 64 hex characters (a private key)
* a Hedera DER private key, which starts with `302e020100300506032b6570` (ED25519) or `3030020100300706052b8104000a` (ECDSA)

**Test:** build a fixture containing a fake email, a home path, a fake key and a thinking block, and assert every one is gone. Then run the parser on the real planning chat and grep the output for `@`, `/Users/`, and `0x` followed by 64 hex characters.

</details>

**Update (Dec 3):** `redact()` also returns `RedactionSpan[]`, so the creator studio ([BMC-40](BMC-40.md)) can show what was removed. See Agent context section 7.13.

### Commit plan

1. `BMC-10: add Turn type, tsconfig and test script to vault`
2. `BMC-10: read session JSONL and keep user, assistant and ai-title records`
3. `BMC-10: turn content blocks into turns, dropping thinking`
4. `BMC-10: drop account fields, rewrite paths, hash session IDs`
5. `BMC-10: redact emails, paths and keys, and return redaction spans`
6. `BMC-10: add fixture and tests for redaction`

## Comments

**Tyra**, 2026-12-03 20:44 UTC:

> **What was implemented:**
> - Added local transcript parser, redactor, TypeScript setup, and tests in `packages/vault` (`parse.ts`, `redact.ts`, `types.ts`).
> - Drops thinking text and system noise, hashes session IDs, normalizes tool calls/results, and makes repo paths relative.
> - Redacts emails, home paths, API/private/Hedera keys, `.env` values, and account/request IDs while recording `RedactionSpan` ranges without keeping secrets.
> - Verified deterministic + local checks (`pnpm typecheck`, `pnpm --filter @buymychat/vault build`, `21/21` unit tests passing); live AI PII pass requires `ANTHROPIC_API_KEY` in `.env`.
>
> **Additional / changed from the issue:**
> - Targets local coding-agent session transcripts first alongside the shared `Turn` format (`gitBranch` stays optional so Claude Code shares the same contract later).
> - Added project-only session lookup (`discover.ts`) filtered by `projectId` and repo path so unrelated chats are never read.
> - Optimized `redact.ts` with precompiled single-pass scanning and direct key redaction inside `toolInput` objects.
> - Added unknown random-secret detection, Windows/escaped paths, CSRF/PEM/AWS/`RPC_URL`/credentialed-URL rules, `data/redactions.json` manual rules, and `scanForLeaks`.
> - Made the post-strip AI PII check (`redactWithPii` / `redactContextualPii`, requiring `ANTHROPIC_API_KEY`) mandatory for catching personal names and client details.
> - Added `cli.ts` as a temporary verification tool until BMC-12 adds the real `ingest` CLI, and placed tests in `packages/vault/tests/`.
>
> **PR & adapted commit plan (ready for review, merge with a merge commit):**
> - PR #1: https://github.com/Team-Managed/buymychat/pull/1 (`tyra/bmc-10-parse-claude-code-transcripts-into-clean` -> `main`)
> - Commits: `0879f59` (vault config/types/constants), `3ce4a6c` (parser + tests), `d997fcf` (redactor), `6f227a1` (redaction tests), `9d948d5` (discovery + tests), `fabc4cb` (exports + temporary CLI).

**Kunal**, 2026-12-04 03:55 UTC:

> Moved from Done to the new **In Review** status, because PR #1 (https://github.com/Team-Managed/buymychat/pull/1) is still open and not merged to `main`. It moves to Done once it's reviewed and merged.

**Kunal**, 2026-12-04 16:50 UTC:

> **PR #1 update: Claude Code support and an OpenAI review with rules as fallback** (Kunal with Claude Code)
>
> PR: https://github.com/Team-Managed/buymychat/pull/1, now titled "BMC-10: Parse Claude Code and Antigravity transcripts into clean, redacted turns".
> 14 new commits, pushed: https://github.com/Team-Managed/buymychat/compare/fabc4cb...62ecd92 (`b416b61` to `62ecd92`).
>
> **What changed**
> - **Claude Code parser:**
>   - Keeps `user`, `assistant` and `ai-title` records. Drops thinking, meta, attachment and API records.
>   - Links each tool result to its tool call.
>   - Counts usage once per message, including cached tokens.
>   - Reads subagent chats as sidechain turns.
> - **Discovery:** sessions are found through the repo's own folder under `~/.claude/projects`. The CLI now defaults to Claude Code; Antigravity runs with `--source local-agent`.
> - **macOS and Linux fix:** two tests failed outside Windows. The repo-root match also leaked a sibling folder's name (`/repo-old/x.ts` became `.-old/x.ts`).
> - **Antigravity allowlist:** chats named with `--file` or `--conversation` must be in `data/sessions.json`. The "mentions the repo path" check is gone.
> - **Hedera IDs:** `0.0.x` IDs are kept, since they're public.
> - **Session metadata:** titles and summaries are redacted, and raw IDs are hashed in CLI output.
> - **New leak fixed:** Claude Code's dashed home paths (`-Users-<name>-repo`) and long `0x` hex runs are now redacted. Both turned up on the real chat.
> - **AI pass moved from Claude Haiku to OpenAI `gpt-6-luna`:**
>   1. Exact rules run first, on the laptop.
>   2. The model finds names and client details, and judges the "random-looking" tokens from an outline only, never the value.
>   3. Anything the model can't review keeps the rules-only result.
> - **Public names:** the project's name and the names in `data/keep.json` are never redacted by the model.
>
> **Measured on the planning chat (690 turns)**
> - 0 emails, home paths, `0x` keys, raw session IDs and leak-scanner hits. Every turn was reviewed.
> - Wrong "random token" removals (git branch names) went from 442 to 1.
> - Kept: "Kunal" in 85 of 95 mentions, "Tyra" in 72 of 77, "BuyMyChat" in 364 of 366.
> - $0.04, about 2¼ minutes, 18 requests.
> - Tests pass 32/32 on macOS and Linux, and every commit builds and passes on its own.
>
> **Contract changes**, already made in the Agent context doc:
> - 7.2: `Turn.id` and `usage` notes
> - 7.10: `OPENAI_API_KEY` and `OPENAI_MODEL` replace `ANTHROPIC_API_KEY`
> - 7.11: redaction and extraction use `gpt-6-luna`
> - 7.13: redaction order, keep list, parse source
> - Open question: the answer, synthesis and Panel model. It's decided in BMC-15 and the knowledge agent issue.
>
> **Follow-ups**
> - Tyra: create your own `data/keep.json`, and run Antigravity with `--source local-agent`.
> - `d997fcf` adds the redactor in one 1,059-line commit. Splitting it needs a force-push, so that's Tyra's call.
> - Still waiting on a decision: review findings 8 to 10, which are cleanups. Duplicate regex builders, the leak scanner copying the redaction regexes, and `includes()` pre-checks.
> - Known limit: the model can miss names in long tool output. `data/redactions.json` removes a name every time.
>
> Status stays In Review until the PR is merged.

**Kunal**, 2026-12-04 17:04 UTC:

> **Merged to `main`:** PR #1, merge commit `8cd62e7` (https://github.com/Team-Managed/buymychat/pull/1). It was a merge commit, not a squash, so all 21 BMC-10 commits stay in the history.
>
> - **Last commit before merge:** `b405254` makes every exact redaction rule run on every string. The old `includes()` pre-checks could skip one, which would have sent a known secret format (for example a GitHub token without "gh" in it) to the model to judge.
> - **Final checks:** 33/33 tests on macOS and Linux, root `pnpm typecheck` and `pnpm test` pass. A trial merge into the current `main` was clean and passed the same tests.
> - **Next:** Tyra's stacked PRs (#2, #4, #5, #6, #7, #8) need a rebase onto `main` and the switch to OpenAI. The steps are in the BMC-12 comment.

**Kunal**, 2026-12-04 18:43 UTC:

> **Dec 5 update (Kunal): the redaction model call moves to the cloud.** This keeps our OpenAI key off users' machines.
>
> - The exact rules still run locally first.
> - `redactWithPii` will send its batches to `POST /api/model/redact` instead of calling OpenAI directly. That route is built in BMC-47.
> - Calling OpenAI directly stays as a local dev fallback when `OPENAI_API_KEY` is set.
>
> See Agent context §7.11.
