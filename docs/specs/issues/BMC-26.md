# BMC-26: Redact the planning chat before it's listed

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Graph
- **Created:** 2026-12-03
- **Branch:** `kunal/bmc-26-redact-the-planning-chat-before-its-listed`
- **Linear:** https://linear.app/buymychat/issue/BMC-26/redact-the-planning-chat-before-its-listed

If we sell our planning chats, they become their own listing about the planning, titled "How we planned BuyMyChat", in our project `buymychat.kunal.buymychat.eth`. They contain things that must never be sold, so a human reads the redacted result before it's published.

The listing is published by 17:00 IST (E1), or it doesn't ship.

**Known items to remove**

* A work email address.
* Company project and customer names pulled in while checking the wrong Linear workspace.
* Local paths and counts from the machine's other Claude Code chats.

**What it sells:** Ask and Pack. Chats only if Kunal opts these chats in, with the consent of everyone in them, and the redacted files fit the 4 MB Chats limit per listing. That's unlikely, since the two chats hold about 2.6M tokens. If Chats is for sale, all the D6 rules apply: strict redaction, a full model review with no fallback, each approval bound to the file's sha256, a warning that the whole chat is sold (it covers other work too), a free datasheet in the preview, and each approved chat uploaded in its own signed request.

**Decide here (Kunal and Tyra), and** [BMC-45](BMC-45.md) **follows:** what goes in the repo. Either a redacted copy in `docs/specs/planning-chat.md` after this review, or only a summary with a link to the listing. If Chats is for sale, a free full copy in the repo would give it away.

**Done when** a human has read the redacted output end to end, nothing above remains, the review is noted in this issue, and the listing is published. It's also a good live redaction example for the demo ([BMC-35](BMC-35.md)).

<details>
<summary>Agent notes</summary>


**Known to be in the planning chats.** The actual values aren't copied here.

* Kunal's work email, in system context and in tool output.
* Project, customer and team names returned while checking a company Linear workspace by mistake.
* GitHub organization names from `gh org list`.
* Local paths, folder names and chat counts from `~/.claude/projects`.
* Names of other connected tools and MCP servers in system messages.

**Model cap (E10).** The two planning chats hold about 1.0M and 1.6M tokens. Import sends a chat through the model twice (the redaction check and extraction), which goes over the 2M daily cap. Either Kunal raises `MODEL_DAILY_INPUT_TOKENS` in Vercel, or a team member imports with a local `OPENAI_API_KEY`.

**Flow:**

1. **Drop whole tool results first,** not just the matching strings: the Linear `list_projects` and `list_teams` calls on the wrong workspace, `gh org list`, and the `~/.claude/projects` listings.
2. `buymychat import --listing <label> --title "How we planned BuyMyChat"` with both planning chats. The label can't be a project's name.
3. `buymychat review` shows each node with its quotes and redaction marks, and refuses quotes that trip the leak scanner. On the web, the same review steps are on `/sell` ([BMC-63](BMC-63.md)). Then read the entire output by eye.
4. Record the review: comment "reviewed by <name>, <time>" here.
5. Only then: `buymychat publish <label> --project buymychat.kunal.buymychat.eth`. Publishing sends the approved nodes and their quotes to our server ([BMC-47](BMC-47.md)). The project's `eth.buymychat.members` must list `kunal.buymychat.eth` first ([BMC-60](BMC-60.md), on-chain, Kunal's OK).
6. If Chats is for sale: `buymychat chats approve` for each chat ([BMC-49](BMC-49.md)), then set `chats_price` on ENS.

Until [BMC-64](BMC-64.md) lands, the CLI is still called `vault` (`vault ingest`, `vault review`, `vault publish`).

**Also check:** dummy and real data are labeled correctly, and no `system-reminder` or system context text made it into the turns.

**Precedent:** [BMC-24](BMC-24.md)'s first listing was reviewed this way. On Dec 5, Kunal reviewed every proposed node himself with `vault review` ([BMC-57](BMC-57.md)) and rejected 205 off-topic nodes. Before that, the leak scanner refused none, every turn had a full model redaction review, and a wider sweep (emails, home paths, keys, account IDs) found nothing private. That covered [BMC-24](BMC-24.md)'s listing, not the planning chats.

</details>

## Commit plan

None here. The repo copy or summary goes in through [BMC-45](BMC-45.md), per the choice above.

## Comments

**Kunal**, 2026-12-05 08:09 UTC:

> Dec 5: the creator studio (BMC-40) is canceled, so the human review of the planning chat moves:
>
> * **CLI:** `vault review` (BMC-57) shows each node with its quotes and redaction marks, and refuses quotes that trip the leak scanner.
> * **Web:** the review steps in `/sell/new` (BMC-62), once that lands.
>
> Record who reviewed it and when in a comment here, as before.

**Kunal**, 2026-12-05 14:38 UTC:

> **Record of a human review done the BMC-26 way, for BMC-24's first listing (not the planning chat itself).** Kunal reviewed every proposed node of feature `x402-hedera-blocky402` himself with `vault review` (BMC-57), on his laptop, finishing at about 20:06 IST on Dec 5. The feature comes from our own BMC-48, BMC-15 and BMC-53 sessions. He rejected 205 off-topic nodes and approved 231. Before that, the leak scanner refused none, every turn had a full model redaction review, and a wider sweep (emails, home paths, keys, account IDs) found nothing private. The listing went live as `x402-hedera-blocky402.kunal.buymychat.eth`; details are on BMC-24. The planning chat itself still needs its own review under this issue.

**Kunal**, 2026-12-05 20:04 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: if sold, the planning chats are their own listing ("How we planned BuyMyChat") in our project, it's Ask and Pack unless Chats is opted in under the D6 rules, the E10 model-cap workaround is added, review moves to `buymychat review` or `/sell`, and the BMC-45 repo choice is made here. Older comments are folded in; where they disagree, the description wins.
