# BMC-65: MCP: onboarding and seller tools, so an agent can sell a chat end to end

- **Status:** Todo
- **Milestone:** Day 3 · Sun Dec 6: Ship
- **Labels:** Face
- **Created:** 2026-12-05
- **Branch:** `kunal/bmc-65-mcp-onboarding-and-seller-tools-so-an-agent-can`
- **Linear:** https://linear.app/buymychat/issue/BMC-65/mcp-onboarding-and-seller-tools-so-an-agent-can-sell-a-chat-end-to-end

> [!IMPORTANT]
> **Dec 6 (Kunal):** tool names follow Agent context §9: `connect` (not login), `import` (not ingest), and listing (never feature) in every tool. A project is optional. Onboarding is the same in every client: connect MetaMask, claim your `<label>.buymychat.eth` (or use the one you already have), connect this device, top up. **Dec 6, 02:00:** only `*.buymychat.eth` names. Every sale pays the seller's name (its locked ETH address), so no tool takes a payout account. Withdraw comes from [BMC-80](BMC-80.md), and the overwrite warning before publish is shared with the web and the CLI.

Kunal, Dec 5: someone who only uses Claude Code (or any MCP client) can get set up, sell and buy without leaving it (Agent context §7.16). [BMC-23](BMC-23.md) covers the buyer tools. This ticket adds onboarding and selling to the same MCP server.

The MCP server runs on the user's machine (stdio), so like the CLI it can read the user's own chats. It's the same code as the CLI ([BMC-64](BMC-64.md)), exposed as tools.

**Done when** the BuyMyChat MCP has these tools on top of [BMC-23](BMC-23.md)'s:

* **Onboarding:**
  * `connect({ name?, claimLabel? })`: connects this MCP device (its own key file, §7.15) and returns the local link for the user to open in the browser with MetaMask. It needs one of the two. `name` must be an existing `*.buymychat.eth` name whose ETH address is this wallet (a returning user on a new device). Other ENS names are refused. `claimLabel` claims a new `<label>.buymychat.eth` for free first ([BMC-59](BMC-59.md): one MetaMask signature, no Sepolia ETH). The claim sets the name's ETH address to this wallet and locks it, and the tool says so before claiming. With neither, it asks the user which they want. The server keeps requiring a name at `POST /api/devices`. [BMC-23](BMC-23.md) lists `connect` too: whichever ticket starts first builds it.
  * `status()`: name, device, pocket balance, budget left.
  * `topup()`: returns the local link where MetaMask tops up this device's pocket.
* **Sell:**
  * `import({ listing, title, chats? })`: imports chats into a listing. `listing` is its label: the permanent ENS label, which is also its id. It's set at the first import and checked as a valid ENS label. `title` can be changed at any time. By default it reads only the current project's chats, found the same way as the CLI (this repo plus its git worktrees and subfolders). Any other folder must be named explicitly. It never scans all of `~/.claude/projects`.
  * `review_list({ listing? })` and `review_set({ nodeIds, status })`: list proposed nodes with their quotes, and approve or reject them (the same `review.ts` functions as [BMC-57](BMC-57.md)). The tool descriptions tell the agent to show the quotes to the user and get a yes before approving.
  * `publish({ listing, project?, askPrice?, packPrice?, chatsPrice?, tags })`: prices are in USD, and a missing price means that product isn't for sale. There's no payout parameter: every sale pays the seller's name, and publish never writes `eth.buymychat.hedera_account`.
    * Before publishing, it checks whether the server holds nodes the local draft lacks. If so, it warns that publish replaces the whole listing, and asks the user to confirm.
    * Then it uploads the listing and returns the local signing link for the ENS records ([BMC-60](BMC-60.md)).
    * `project` is optional. When it's set, the seller must be a member: publish refuses a project that doesn't exist on ENS or doesn't list the seller. It also refuses a label that is a project's name.
  * `price({ listing, askPrice?, packPrice?, chatsPrice? })`: returns the MetaMask signing link that changes the listing's prices on ENS, and nothing else (no payout parameter) ([BMC-60](BMC-60.md)).
  * `project_create({ label, members? })` and `project_members({ project, add?, remove? })`: both return the MetaMask signing link, the same as `publish`. Their descriptions say the user must confirm the member list first. Creating a project makes the seller its first member. Project creation refuses a listing's name.
  * `withdraw({ listing, chat? })`: withdraws a listing, or one chat from its Chats ([BMC-80](BMC-80.md)). It runs only after the user says yes, and its description says so.
  * `my_listings()` and `sales({ listing? })`: from [BMC-61](BMC-61.md). Each listing shows which products it sells.
  * The Chats tools `chats_prepare` and `chats_approve` come from [BMC-67](BMC-67.md).
* Tool descriptions say seller, chat and listing, never creator, session or feature.
* Each tool's result is short plain text plus structured content, with no raw chat text beyond the quotes being reviewed.
* A tested config snippet for Claude Code (`claude mcp add ...`) and for a generic MCP client goes in the README.

<details>
<summary>Agent notes</summary>


**One server, not two.** `packages/mcp` is still empty (only `package.json` on main). If [BMC-23](BMC-23.md) hasn't started, scaffold the server here and leave the buyer tools to [BMC-23](BMC-23.md), or do both and comment on [BMC-23](BMC-23.md). Coordinate in the issue comments so two sessions don't scaffold twice.

**SDK:** use the official MCP TypeScript SDK with stdio transport. Read its installed docs before writing code.

**No silent approvals.** An agent must not approve nodes, change members or withdraw on its own. `review_set` takes explicit node IDs, and the descriptions of `review_set`, `project_members` and `withdraw` say the user must confirm. Approval is our safety step (PLAN risks: secrets survive redaction).

**Review code on main today** (names change in [BMC-49](BMC-49.md) and [BMC-79](BMC-79.md)): `packages/vault/src/review.ts` exports `listFeatureReviews`, `proposedNodes`, `setReviewStatus`, `approveAll`, `rejectNodes(db, featureId, ids)` and `leakFindings`. Build on these rather than writing new ones. `rejectNodes` checks every ID first and writes them all in one transaction, so a bad ID changes nothing. `listFeatureReviews` rows carry `synthetic`, so show it in `review_list`. The listing's root node (type `feature` on main today, `listing` after [BMC-79](BMC-79.md)) must be approved too, or publish refuses, because the listing title comes from it.

**Import code on main today:** `vault ingest --feature-title` ([BMC-69](BMC-69.md)) passes `ExtractOptions.featureTitle`. That creates the root node when it's missing (proposed, empty body) and never renames an existing one. The `import` tool passes `title` there. Without a title, a new listing fails before any model call, so the tool asks the user for one.

**Listing model** ([BMC-79](BMC-79.md), ships today): a chat is imported once, nodes can move between listings in review, and the label is the id in storage and in the signed publish message.

**Chat id:** the hash of the source agent plus that agent's own session id, read from inside the file, never from the file name ([BMC-49](BMC-49.md)'s shared parser).

**Overwrite warning:** one shared helper in `@buymychat/vault/core` reads the listing's published node ids from the free preview and compares them with the draft. It's used by the web ([BMC-63](BMC-63.md)), the CLI ([BMC-64](BMC-64.md)) and this MCP. Whichever lands first writes it.

**Spend cap** for any paid tool stays `BUYMYCHAT_MAX_SPEND` (§7.6).

**Chats rule:** our own agents, when they build our listings, read only this repo's chat folders (AGENTS.md). The default `import` scope follows the same idea for every user: only the project you're in. Each coding agent's chats come in through its own source adapter (§9). The Codex adapter keeps only chats whose working folder is this repo or one of its worktrees.

**Landing page:** when the MCP ships, put its one-line Claude Code config on the landing page's MCP card in `apps/web/app/page.tsx` (the "Use it from anywhere" section, from PR [Team-Managed/buymychat#14](https://github.com/Team-Managed/buymychat/pull/14)) as a `CopyCommand`. Until then the card says "Coming soon".

</details>

## Commit plan

1. `BMC-65: MCP server scaffold with stdio transport (if BMC-23 hasn't)`
2. `BMC-65: connect (if BMC-23 hasn't), status and topup tools`
3. `BMC-65: import tool scoped to the current project`
4. `BMC-65: review_list and review_set tools`
5. `BMC-65: publish tool with the overwrite warning and the ENS signing link`
6. `BMC-65: price, project_create and project_members tools`
7. `BMC-65: withdraw tool`
8. `BMC-65: my_listings and sales tools`
9. `BMC-65: tests and the Claude Code config snippet`

## Comments

**Kunal**, 2026-12-05 13:59 UTC:

> When the MCP ships, put its one-line Claude Code config on the landing page's MCP card in `apps/web/app/page.tsx` (the "Use it from anywhere" section, from PR #14) as a `CopyCommand`. Until then the card says "Coming soon".

**Kunal**, 2026-12-05 14:05 UTC:

> From BMC-57 (PR #21): the review logic is exported from `packages/vault/src/review.ts`: `listFeatureReviews`, `proposedNodes`, `setReviewStatus`, `approveAll` and `leakFindings`. Build `review_list` and `review_set` on these rather than writing new ones. Remember that the feature's own `feature` node must be approved too, or `vault publish` refuses, because the listing title comes from it.

**Kunal**, 2026-12-05 14:07 UTC:

> From BMC-69 (Agent context §7.16): the MCP's `ingest` tool should take a `featureTitle` and pass it as `ExtractOptions.featureTitle`. That creates the feature node when it's missing (proposed, empty body) and never renames an existing one. Without a title, a missing feature fails before any model call, so the tool should ask the user for a title.

**Kunal**, 2026-12-05 15:15 UTC:

> From BMC-57's merge (`7c015fc`): `review_set` should use the new `rejectNodes(db, featureId, ids)` for rejections, alongside `setReviewStatus` and `approveAll`. It checks every ID first and writes them all in one transaction, so a bad ID changes nothing. `listFeatureReviews` rows now carry `synthetic`, so show it in `review_list`. BMC-69 is merged too (`170f620`), so `ExtractOptions.featureTitle` is on main for the `ingest` tool.

**Kunal**, 2026-12-05 18:08 UTC:

> Dec 5 names (Kunal approved; Agent context §9). Seller tools: `connect` (replaces `login`), `status`, `import` (replaces `ingest`), `review_list`, `review_set`, `publish`, `my_listings` and `sales`. Chats tools `chats_prepare` and `chats_approve` come from BMC-67. Say **seller** and **chat** in tool descriptions, never creator or session. Each coding agent's chats come in through its own source adapter (§9, pluggable agents).

**Kunal**, 2026-12-05 18:47 UTC:

> Dec 6, projects and members (Kunal approved; Agent context §6). Add `project_create({ label, members? })` and `project_members({ project, add?, remove? })`. Both return the MetaMask signing link, the same as `publish`, and their descriptions say the user must confirm the member list first. `publish` refuses a project that doesn't list the seller as a member.

**Kunal**, 2026-12-05 19:28 UTC:

> Dec 6, listing model (Kunal approved; Agent context §9): `import({ listing, title, chats? })` and `publish({ listing, project? })`. A listing's label is its id, and the project is optional (a member is required when one is set). Tool descriptions say listing, never feature.

**Kunal**, 2026-12-05 20:03 UTC:

> Description updated Dec 6 (coordination session) to match Agent context §9 and the work plan: the tools are now `connect` (needs a name or `claimLabel`), `status`, `topup`, `import({ listing, title, chats? })`, `review_list({ listing? })`, `review_set` and `publish({ listing, project?, askPrice?, packPrice?, chatsPrice?, tags })`, which warns before it overwrites. Also new: `price`, `project_create`, `project_members` and `withdraw` (BMC-80), and the commit plan uses the new names. Older comments are folded in; where they disagree, the description wins.

**Kunal**, 2026-12-05 20:13 UTC:

> Updated Dec 6, 02:00: names and payouts. In `connect({ name?, claimLabel? })`, `name` must now be an existing `*.buymychat.eth` name, other ENS names are refused, and a claim locks the name's address to the wallet. `publish` and `price` take no payout parameter, because every sale pays the seller's name; publish never writes `eth.buymychat.hedera_account`.

**Kunal**, 2026-12-05 20:33 UTC:

> BMC-23 is scaffolding the MCP server in `packages/mcp` now (stdio, `@modelcontextprotocol/sdk`), and builds `connect` too. Add the seller tools to the same server once BMC-23 merges.
