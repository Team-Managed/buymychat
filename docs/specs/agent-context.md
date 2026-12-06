# Agent context: read this before starting any BMC issue

Exported from Linear (https://linear.app/buymychat/document/agent-context-read-this-before-starting-any-bmc-issue-9dc480462cf3). Last edited there on 2026-12-05.

> [!IMPORTANT]
> Every agent working on BuyMyChat reads this page first, then the issue's own description and its "Agent notes". If you change anything under **Shared contracts**, update this page in the same session and comment on every issue the change affects.

> [!IMPORTANT]
> **Names were unified on Dec 5 (§9).** There's one word for each thing, the same in the UI, CLI, MCP, API, ENS, database and code: seller, buyer, wallet, device, pocket, chat, node, listing, project, member, and the products Ask, Pack and Chats. "Feature" is plain English only, never an element (Dec 6). §9 maps every old name to its new one. Until [BMC-49](issues/BMC-49.md)'s rename pass merges, existing code and some sections below still use the old names. Write all new code, copy and docs with the new ones.

> [!IMPORTANT]
> **Decided Dec 6 (Kunal).** Nothing waits until after submission: the codebase freezes when we submit, so every open ticket ships today. What the demo video shows is merged by 13:00 IST, everything else by 17:00, and we submit at 18:00 (§2). Everyone onboards with their own `<label>.buymychat.eth`, in every client, and every sale pays the seller's name: its address is the user's wallet, set once at onboarding and locked (§6, §7.16). Revenue wording appears only in the README, the video and the submission (§4 rule 7). The review findings from the "Plan fixes" list are all decided and written into §6, §7 and §9.

## 1. What we're building

BuyMyChat is our entry for ETHGlobal Agentic Markets (async, Dec 3–10, 2026). Agents buy the parts of other developers' AI build history they need, one feature or one question at a time.

* The **vault** (`@buymychat/vault`) turns chats from any coding agent into nodes (decisions, dead ends, fixes and more), on the seller's own device.
* Each **listing** sells up to three products behind x402 payments on Hedera: **Ask** (one cited answer), **Pack** (all its nodes in one file) and **Chats** (the redacted full chats).
* The **broker** answers buyers' questions by buying Asks from listings.
* **ENS** names are how sellers, projects and listings are found, and where sales are paid. Every user has their own `<label>.buymychat.eth`.
* It's an **open market** (decided Dec 5). Any seller can sell chats from their own work. A listing may belong to a **project**, an ENS name whose members publish into it under their own names (§6).

Pitch line: "I won ETHGlobal with this repo. Buy my chat and win your next hackathon." The hook: every coding-agent chat holds lessons someone already paid for (decisions, dead ends, fixes), and once the chat ends, the next agent pays to work them out again. Our own story shows it: x402 on Hedera took us dead end after dead end at this hackathon, and our first listing sells those fixes. The hook names no single coding agent, because BuyMyChat works with all of them (Kunal, Dec 6).

## 2. Deadline and schedule (all times IST)

| When | What |
| -- | -- |
| Thu Dec 3, 10:30 pm | Hacking started |
| Fri Dec 4, 8:30 pm | ENS workshop: "ENSv2: Identity for Apps, Agents and Beyond" ([BMC-18](issues/BMC-18.md)) |
| Fri Dec 4, 9:30 pm | ParticleCS workshop: governed accounts with Bloxchain (only relevant to [BMC-28](issues/BMC-28.md)) |
| Fri Dec 4, 11:30 pm | ETHGlobal Project Feedback Session ([BMC-19](issues/BMC-19.md)) |
| Sun Dec 6, by 10:00 am | Post our listings to other teams, pointing buyers at the broker ([BMC-24](issues/BMC-24.md)) |
| Sun Dec 6, 1:00 pm | **Demo freeze:** everything the video shows is merged. Only fixes after this |
| Sun Dec 6, 5:00 pm | **Everything else merged.** Nothing waits until after submission, because the codebase freezes when we submit (Kunal, Dec 6) |
| **Sun Dec 6, 6:00 pm** | **Our target to submit** ([BMC-36](issues/BMC-36.md)) |
| **Sun Dec 6, 10:30 pm** (12:00 pm EST) | **Hard submission deadline.** No commits after this until prizes are paid. |

## 3. Team, tools and where things live

* **People:** Kunal and Tyra, plus each person's coding agents. Roles (Graph, Money, Face) are assigned in [BMC-7](issues/BMC-7.md).
* **Repo:** [https://github.com/Team-Managed/buymychat](<https://github.com/Team-Managed/buymychat>) (public). pnpm workspace: `packages/vault`, `packages/agents`, `packages/mcp`, and `apps/web` (added in [BMC-17](issues/BMC-17.md)).
* **Linear:** workspace BuyMyChat, team `BMC`, project "BuyMyChat: Agentic Markets". There is one milestone per day. The labels are Graph, Money and Face (a single-select Role group) plus Stretch.
* **Deploys:** the Vercel project `buymychat` has been connected to the GitHub repo since Dec 5, with production branch `main` and root `apps/web`. Every merge to `main` deploys production at [https://buymychat.vercel.app](<https://buymychat.vercel.app>) automatically, so nobody runs `vercel deploy --prod` by hand any more. Each PR gets a preview deployment behind Vercel login, plus a Vercel comment on the PR. Server secrets (database URL, OpenAI key, model caps) live in the Vercel project's env.
* **Worktrees (Dec 5):** one ticket, one git worktree, one Herdr space. On Kunal's machine worktrees live in `~/.herdr/worktrees/Agentic-Markets/<branch with / as ->`, made from `origin/main`, and the main checkout stays on a clean `main`. Copy `.env` (and `apps/web/.env.local`) from the main checkout, then `pnpm install`. When the PR merges: move the issue to Done, keep anything needed from the worktree's gitignored `data/` in the main checkout's `data/`, then `git worktree remove` and `git branch -d`. Comment your worktree path on the issue when you start. Claude Code sessions there also keep a live list in shared project memory (`active-worktrees`).
* **Design reference:** `docs/PLAN.md` in the repo, covering the problem, products, graph, ENS tree, prizes and risks.
* **Plan page (Kunal's, private):** [https://claude.ai/artifact/5pfYAhcpuxkP61cHBuuhks](<https://claude.ai/artifact/5pfYAhcpuxkP61cHBuuhks>)

## 4. Rules every agent follows

 1. **Our own listings come only from this project's chats.** BuyMyChat is an open market (decided Dec 5): any seller may publish chats from their own work, and the publish signature is their statement that they have the right to sell them. Our own agents never read, parse or list chats from any other repo. This repo's chats include those of its git worktrees (§7.13). Dummy chats are allowed only if they're marked `synthetic: true`, and that flag must show everywhere: graph, ENS records, UI and answers.
 2. **Run sessions from the repo folder.** Claude Code files transcripts by folder, so the Vault reads exactly this project's chats.
 3. **No secrets in git.** `.env`, keys and `data/` are gitignored. Never print a private key in a comment, issue or log.
 4. **Kunal's agents ask before every commit, push, PR or merge.** Tyra's agents should do the same unless Tyra says otherwise.
 5. **Branch and PR names:** use the issue's Linear branch name (for example `kunal/bmc-10-...`), and start PR titles with the issue ID (`BMC-10: ...`).
 6. **Linear hygiene:**
    * When you start, assign yourself and move the issue to In Progress.
    * Write findings, decisions and blockers as comments on the issue as you go. Don't wait until the end.
    * When you open the PR, comment what was done, with links (PR, HashScan, ENS name), then move the issue to **In Review**. It stays there while the PR is open.
    * Move it to Done only after the PR is merged to `main`.
    * If the issue has no PR, comment what was done, with links, and move it straight to Done.
    * If you find new work, create an issue in `BMC` in the right milestone with a role label. Don't widen the current issue.
 7. **Never fund or pay anyone to buy from us.** Hedera only counts revenue from people outside the team. Our own test buys are never outside revenue, so never present them as such. Code doesn't track team accounts; Kunal dropped `TEAM_ACCOUNT_IDS` on Dec 5. **Revenue wording** (Kunal, Dec 6) appears only in the README's economic model, the demo video and the submission, which Hedera's prize asks for, and our own test buys are labeled as ours there. The product UI shows no revenue numbers.
 8. **Measure before claiming.** Token or time savings go in the pitch only if [BMC-32](issues/BMC-32.md) measured them.
 9. **ETHGlobal AI rule:** document where and how AI tools were used, by file or section. The project must show meaningful team contribution, not be built entirely by AI. Keep notes for the README ([BMC-34](issues/BMC-34.md)).
10. **Turns leave the device only as approved Chats.** Whole chats may be sold as a listing's Chats under the upload rules in §7.14 (decided Dec 5 in [BMC-50](issues/BMC-50.md), built in [BMC-49](issues/BMC-49.md)): per-chat opt-in with consent, strict redaction, a full model review with no fallback, and a sign-off bound to the file's sha256. Nothing else from a chat is ever uploaded.

## 4a. ETHGlobal rules every agent follows

These come from the event's "Rules, project submission and judging" page ([https://ethglobal.com/events/agenticmarkets/info/details](<https://ethglobal.com/events/agenticmarkets/info/details>)), read on Dec 3. Breaking them can disqualify us.

**Commits.** ETHGlobal may disqualify submissions with large single commits or missing history, because the history has to show progress across the hackathon.

* Commit small and often. Each commit is one logical step that builds on its own. Push after every commit, or at least every hour or two of work.
* Never land a finished feature as one commit.
* **Never squash-merge a PR.** Squashing turns a branch into one big commit on `main`. Squash merging is switched off in the repo settings, so use a merge commit or a rebase merge.
* `main` isn't locked. PRs are the expected path, but direct pushes aren't blocked. Force-pushing or deleting `main` is blocked, so history can't be rewritten ([BMC-44](issues/BMC-44.md)).
* Generated code (create-next-app output, shadcn components, lockfile churn) goes in its own commit, and the message says so, for example `BMC-17: scaffold apps/web with create-next-app (generated)`.
* Commit messages look like `BMC-<n>: <what changed>`. When an AI tool helped, add a trailer naming it. Claude Code adds `Co-Authored-By` on its own; for Codex or other tools, add `AI-Assisted: <tool>`.
* Use one branch and one PR per issue, and fill in the PR template (`.github/pull_request_template.md`).
* Every Linear issue has a **Commit plan** listing the expected commits. Follow it, or adjust it in a comment.
* No commits after Sun Dec 6, 10:30 pm IST until prizes are paid.

**From scratch.** We're in the Classic "From Scratch" track. All project code, designs and assets are made after Thu Dec 3, 10:30 pm IST. Open-source libraries and starter kits are allowed, but the README must credit them and separate what's new from what's reused.

**AI attribution.** We must document where AI tools were used, down to files and code sections, and the team has to contribute meaningfully. A human reviews every PR before merging, and the PR template's AI usage section names the tool and what a person changed or checked. The README collects this into one section ([BMC-34](issues/BMC-34.md)).

**Specs in the repo.** We direct agents with specs (this document, the Linear issues, `AGENTS.md`), so ETHGlobal requires all spec files, prompts and planning artifacts in the repo. BMC-45 exports them to `docs/specs/`.

**Demo video.** Must be **between 2 and 4 minutes**; the upload fails outside that range.

* At least 720p, recorded on a computer, not a phone.
* Not sped up.
* A real human voice. No text-to-speech or AI voiceover.
* No music with captions in place of talking.
* Intro of 20 seconds or less, and no more than 4 bullets per slide.

**Partner prizes.** At most 3. All of a partner's tracks count as one. The form asks, for each prize, how we integrated the partner, plus feedback and comments.

**Judging.** An async first round sends roughly the top 20% to live judging, which is a 4-minute demo plus 3 minutes of Q&A. Judges score technicality, originality, practicality, usability (UI/UX/DX) and wow factor.

## 5. Prize requirements we build to (paraphrased)

**Hedera, Most Profitable Agent ($4k / $2k / $1k).** The submitted agent is the **broker**.

* It has its own Hedera account that earns at least one payment for work and pays for at least one input.
* A revenue and cost ledger for the demo period, viewable on HashScan. Ours is the HCS topic `0.0.11744516` ([https://hashscan.io/testnet/topic/0.0.11744516](<https://hashscan.io/testnet/topic/0.0.11744516>)), from [BMC-20](issues/BMC-20.md).
* Revenue from counterparties other than the builders.
* A public repo whose README covers setup, architecture and the economic model.
* A demo video showing the broker earning and spending. ETHGlobal's own limit of 2 to 4 minutes also satisfies Hedera's 5-minute cap.
* Extra points: mainnet revenue, earning from other teams' agents, a ledger on HCS, discoverability by other agents, ERC-8004 or HCS-14 identity.

**ENS, Best AI Agents with ENSv2 ($2k / $1.5k / $1k / $500).**

* ENS must clearly improve identity or discoverability, not be cosmetic.
* Agent names registered on Sepolia or mainnet and resolving (mainnet earns bonus points).
* A functional demo with no hard-coded values.
* **A working live demo link is required. A video alone does not qualify.**
* Ideas they list: manage the agent fleet as a subtree, Enhanced Access Control, ENSIP-25/26/28/31.

**Finalist (top 10).** 1,000 USDC per person plus 500 USDC travel for teams of 3 to 5. 250 USDC each, plus 250 travel, for teams of 2.

Only one placement per prize, so the realistic ceiling is $4k + $2k + finalist, plus ParticleCS below.

**ParticleCS, Governed Agentic App ($1k / $500 / $250).** This is our third partner, decided on Dec 5 in [BMC-28](issues/BMC-28.md) and built in [BMC-55](issues/BMC-55.md). A Bloxchain governed account on Sepolia (`0x66B758f93C7119F7D13E413f1dB77240A252FFc5`) holds the records of a demo name, `governed.buymychat.eth`, through the name's ENSv2 `PermissionedResolver`. The name's token stays with the ENS admin key.

* The account holds every resolver role. The admin set the first records, then gave up its own roles.
* A device may sign `setText` only, so it can update listing records such as the price.
* A device's `setAddress` (the payout record) is rejected on-chain with `SignerNotAuthorized`.
* The account can't hold the name itself. ENSv2 names are ERC-1155 tokens, and `BasicAccount` reverts `onERC1155Received` with `NotSupported`. So it governs the records, which hold the listing data and the payout address, but not transfers of the name.
* Live on Sepolia: one allowed price update and one rejected `setAddress`. Transaction links are in `packages/governed/README.md` (PR [Team-Managed/buymychat#12](https://github.com/Team-Managed/buymychat/pull/12)).

Later: Hedera Agent Accounts ([BMC-56](issues/BMC-56.md)) replace the device pockets (§7.15). Blocky402 testnet already lists `transferExecutor` executors.

## 6. Architecture

```
Seller laptop:   chats (Claude Code, Codex, ... through source adapters) -> vault (parse, redact, extract) -> local SQLite draft -> seller reviews -> publish (signed by the device)
Seller browser:  picked chat files -> parse + redaction rules in the browser -> /api/model/* -> drafts in IndexedDB -> seller reviews -> POST /api/publish (browser device key)
Clients:         web, CLI, MCP and any x402 agent all call the same /api; every flow works from every client (7.16)
Cloud (Vercel):  apps/web = pages + public API under /api  ->  Neon Postgres (approved, redacted content only)
Chats:           opted-in chat -> strict redaction + full model review -> seller signs off (sha256) -> one signed upload per chat -> Neon chats + listing_chats -> GET /api/l/<name>/chats (x402)
Public:          ENS names (sellers, projects, listings, prices, payTo, API URL) <- read by the API, broker, web and MCP
Projects:        optional; project = ENS name with members in eth.buymychat.members; listings from many sellers; GET /api/p/<project>
Buyer:           onboard (name, device, top up) -> Ask, Pack or Chats from /api/l/<name>/*, or the broker /api/broker/ask, which buys Asks from listings (x402)
Ledgers:         broker earn/spend -> HCS ledger topic  (forks and royalties dropped Dec 5, see 7.9)
```

Decided Dec 4 ([BMC-47](issues/BMC-47.md), [BMC-48](issues/BMC-48.md)). Parsing, redaction, extraction and review run only on the seller's own device: the laptop for the CLI and MCP, or the seller's browser for web import (§7.16, added Dec 5). Raw chats never reach our server. Publishing (`vault publish <featureId>` today, `buymychat publish <label>` after [BMC-64](issues/BMC-64.md)) sends that listing's approved content, signed by the seller's device key, to `POST /api/publish`. One Next.js app on Vercel serves the pages and the public API for every seller, so a listing stays buyable when its seller's laptop is off. The broker lives in the same app.

The CLI, the buyer MCP, other teams' agents and the browser all use the same HTTP API. Only our own server imports the shared code directly. Node bodies come only from paid routes. There's no Cloudflare tunnel in the demo path; PR [Team-Managed/buymychat#8](https://github.com/Team-Managed/buymychat/pull/8)'s tunnel script stays as a local dev option.

**Open market (decided Dec 5).** Any seller can publish. Since Dec 6 (Kunal), every user's name is their own `<label>.buymychat.eth` ([BMC-59](issues/BMC-59.md)), and bring-your-own ENS names are dropped.

* A **project** is an ENS name, so it's unique across the market. The default is `<package-name>.<owner>`, for example `buymychat.kunal.buymychat.eth`. **A project is optional** (Kunal, Dec 6): a solo seller can publish a listing with no project. When a listing names a project, its seller must be a member.
* A project holds listings from many sellers. A listing's chats can come from any coding agent, and every quote cites its chat id.
* **Projects, owners and members (Kunal, Dec 6; this replaces the Dec 5 rule):**
  * **Owners** are the wallets that control the project's ENS name. That's the name's holder, plus any wallet it gives the right to change the name's records (ENSv2 roles, the same scoped Enhanced Access Control delegation [BMC-16](issues/BMC-16.md) uses), or the signers of a shared account that holds the name (a multisig, or a governed account like [BMC-55](issues/BMC-55.md)'s). So a codebase can have several owners. Our code keeps no owner list: whoever can change the ENS records controls the project.
  * **Members** are the sellers listed in the project's `eth.buymychat.members` record. **Only members can publish listings into a project.** Owners who sell add themselves, and creating a project makes its creator the first member. A project under the seller's own name no longer counts as membership by itself.
  * **Nobody is paid for being an owner or a member.** Each listing pays its own seller, at the seller name's address (Kunal, Dec 6). There are no shared team payout accounts.
  * Publish refuses a project name that doesn't exist on ENS, or that doesn't list the seller.
  * Membership is checked live: the project filter on `/listings` and the API show only listings whose seller is still a member, so removing a member takes their listings out of the project. The listings themselves stay on sale.
  * **A page shows a listing's project from our store** (checked at publish), and only while the seller is still a member. It never reads the listing's own `eth.buymychat.project` record for this, because the seller can write that freely (Kunal, Dec 6).
  * **A label can't take a project's name, or the reverse.** Listings and projects both live at `<label>.<seller>`, so publish refuses a label that's already a project, and creating a project refuses a listing's name (Kunal, Dec 6; [BMC-60](issues/BMC-60.md)).
  * Built in [BMC-60](issues/BMC-60.md) (ENS writes and the publish rule), [BMC-63](issues/BMC-63.md), [BMC-64](issues/BMC-64.md) and [BMC-65](issues/BMC-65.md) (editing members in every client) and [BMC-22](issues/BMC-22.md) (the live filter).
* **Publish auth:** the signer must match the ETH address record of the seller's name, resolved through the Universal Resolver. That record is the user's wallet, set at onboarding and locked, and it's also where the seller's sales are paid (§7.8). The check is pluggable. With device login (§7.15), a device key signs each request, and the owner it acts for is the address in that record.
* **Publish validation:** `owner` and `listing` must be normalized ENS names, and the listing must be a subname of the seller's name. Every node, edge and quote is validated, and a bad one returns 400 naming the field or rule. Today the limits are 512 KB per request, 20 listings per seller and 500 in the store; [BMC-79](issues/BMC-79.md) raises them (proposed: 100 per seller, 2,000 in the store). Republishing an existing listing always passes. [BMC-72](issues/BMC-72.md) makes `POST /api/publish` refuse a body without the listing's top node (type `feature` today, `listing` after [BMC-79](issues/BMC-79.md)), which the listing title comes from. The CLI already refuses this ([BMC-57](issues/BMC-57.md)).
* **Publishing replaces the whole listing** with what the device's draft holds. So before publishing, every client reads the listing's published node ids from the free preview, and warns when the server holds nodes the draft lacks, for example nodes imported on another laptop or in the browser (Kunal, Dec 6; one helper in `@buymychat/vault/core`, used by [BMC-63](issues/BMC-63.md), [BMC-64](issues/BMC-64.md) and [BMC-65](issues/BMC-65.md)).
* **Chats don't ride in the publish body.** Each approved chat goes up in its own signed request, and a listing's Chats total at most 4 MB (§7.14).
* **Withdraw** ([BMC-80](issues/BMC-80.md), Dec 6): a seller can withdraw a listing or one chat from any client (`POST /api/withdraw`, signed like a publish). A seller name can't change hands in a way that redirects sales: its address is locked, free names don't expire, and a label is never re-issued (Kunal, Dec 6).
* **Discovery:** ENS can't list names outside one parent, so the store is the index of projects and listings, with titles only. Every value shown or used is resolved live from ENS: price, payTo, members and the synthetic flag. Agents find and verify everything by ENS name.

## 7. Shared contracts (v0)

These are proposals that all code builds against. Change them here first.

### 7.1 Package boundaries

| Package | Owns | Exposes |
| -- | -- | -- |
| `packages/vault` | Parsing, redaction, extraction, clustering, the SQLite graph | `parseSession(path): Turn[]`, `redact(turns): Turn[]`, `extract(turns)`, `cluster()`, a CLI (`ingest`, `review`, `publish`), and read helpers over the local DB |
| `packages/agents` | Knowledge agent, broker, x402 wiring, Hedera transfers, HCS ledgers, ENS helpers | Knowledge and broker logic as plain functions that `apps/web` routes wrap (7.4, 7.5), the server-only store module ([BMC-47](issues/BMC-47.md)), and `ens.ts` helpers that web and mcp reuse. The paid code is a separate export, `@buymychat/agents/paid`, and the broker is `@buymychat/agents/broker` ([BMC-15](issues/BMC-15.md)), so free routes don't load the Hedera SDK ([BMC-48](issues/BMC-48.md)) |
| `packages/mcp` | MCP server (stdio): buyer tools ([BMC-23](issues/BMC-23.md)), setup and seller tools ([BMC-65](issues/BMC-65.md)) | Tools listed in 7.6 |
| `packages/wallet` | Device keys, pockets, x402 payments from a pocket, the local login page ([BMC-53](issues/BMC-53.md), [BMC-54](issues/BMC-54.md)); browser entry in [BMC-58](issues/BMC-58.md) | `@buymychat/wallet`, `@buymychat/wallet/pocket` ([BMC-20](issues/BMC-20.md)), `@buymychat/wallet/x402` ([BMC-15](issues/BMC-15.md)), `@buymychat/wallet/browser` ([BMC-58](issues/BMC-58.md)) |
| `packages/governed` | ParticleCS demo: a Bloxchain account governs `governed.buymychat.eth`'s records ([BMC-55](issues/BMC-55.md)) | Scripts only |
| `apps/web` | Pages and the public API under `/api` (Route Handlers, deployed on Vercel); three pages (landing, listings with each listing's own page, and sell) plus a wallet panel, see §7.12; upload and review run in the creator's browser; only `/kit` and `/kit/browser-check` are local | Pages, and the HTTP API in 7.4 and 7.5 |

**Browser-safe entries** ([BMC-58](issues/BMC-58.md), PR [Team-Managed/buymychat#18](https://github.com/Team-Managed/buymychat/pull/18), merged Dec 5 as `954bdeb`):

* `@buymychat/vault/core`: the parse, redact, extract and trajectory cores, `createBrowserModelCaller` and `sign.ts`.
* `@buymychat/wallet/browser`: `loadOrCreateBrowserDevice`, `readBrowserDevice`, `saveBrowserDevice`, `mirror.ts` and `x402.ts`.
* Tests fail if a `node:` import gets into either entry.
* `signPublish` and `signModelCall` take a viem `LocalAccount`, not a raw private key. `CreatorCredentials` holds `account` instead of `privateKey`.
* `deviceClient` moved from `pocket.ts` to `x402.ts`. `@buymychat/wallet/pocket` still re-exports it, so no import path changed.

The working graph lives at `data/graph.sqlite` on the creator's laptop (gitignored, `node:sqlite`). The published copy lives in Neon Postgres (7.3). Only `POST /api/publish` writes to it, and the store module is marked `import "server-only"`.

### 7.2 Turn (Vault output after redaction)

```ts
type Turn = {
  id: string;            // original message uuid (uuid:n for extra blocks of the same record)
  parentId: string | null;
  sessionHash: string;   // the chat id. Today sha256(sessionId).slice(0, 16), with the id taken from the file name. BMC-49 renames it chatHash = hash(source agent + the session id read inside the file)
  role: "user" | "assistant" | "tool_result";
  text: string;          // thinking blocks dropped
  toolName?: string;     // for assistant tool_use, e.g. "Edit", "Bash"
  toolInput?: unknown;   // redacted
  timestamp: string;     // ISO
  gitBranch?: string;
  cwdRel?: string;       // repo-relative, never absolute
  isSidechain?: boolean; // subagent turns
  synthetic?: boolean;
  usage?: { input: number; output: number }; // once per message; input includes cached prompt tokens. Kept for the BMC-32 benchmark
};
```

### 7.3 Graph schema (SQLite)

```sql
CREATE TABLE nodes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('feature','session','decision','dead_end','fix','problem','file','library','commit','pack')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected')),
  synthetic INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '{}',   -- JSON for type-specific fields
  created_at TEXT NOT NULL
);
CREATE TABLE edges (
  src TEXT NOT NULL REFERENCES nodes(id),
  dst TEXT NOT NULL REFERENCES nodes(id),
  type TEXT NOT NULL CHECK (type IN ('BUILT_IN','CONTINUES','DECIDED_FOR','FAILED_IN','SOLVES','TOUCHES','DEPENDS_ON','SHIPPED_AS','DERIVED_FROM')),
  PRIMARY KEY (src, dst, type)
);
CREATE TABLE provenance (
  node_id TEXT NOT NULL REFERENCES nodes(id),
  session_hash TEXT NOT NULL,
  message_id TEXT NOT NULL,
  quote TEXT,
  PRIMARY KEY (node_id, message_id)
);
CREATE VIRTUAL TABLE nodes_fts USING fts5(title, body, content='nodes');
```

Only `approved` nodes are ever served or sold.

**Changes landing today:** [BMC-49](issues/BMC-49.md) renames node type `session` to `chat` and the column `session_hash` to `chat_hash`, and removes the fork leftovers (node type `pack`, edge `DERIVED_FROM`). [BMC-79](issues/BMC-79.md) renames node type `feature` to `listing`. The vault migrates local `graph.sqlite` files when it opens them (Kunal, Dec 6).

**Published copy (Neon Postgres,** [BMC-47](issues/BMC-47.md)). It uses the same node, edge and provenance shapes, plus `owner` (the seller's ENS name; `seller` after [BMC-49](issues/BMC-49.md)), `feature_id` (the listing's label after [BMC-79](issues/BMC-79.md)), and a `features` table (`listings` after [BMC-49](issues/BMC-49.md)). It holds only:

* approved nodes
* edges whose two ends are both approved
* those nodes' provenance rows: `session_hash`, `message_id`, and the redacted `quote` (at most 240 characters)

There's no `status` column. Search uses a generated `tsvector` with a GIN index instead of FTS5. Republishing a listing replaces its rows in one transaction.

Turns are not part of a listing's nodes. A listing's redacted full chats are its third product, Chats (§7.14). Today's migration 001 has a `transcripts` table that nothing writes yet. [BMC-49](issues/BMC-49.md)'s migration 006 replaces it with chats stored once per seller, plus a link table to listings. The exact SQL is [BMC-49](issues/BMC-49.md)'s; this is the shape:

```sql
CREATE TABLE chats (
  seller TEXT NOT NULL,           -- the seller's ENS name
  chat_hash TEXT NOT NULL,        -- hash of source agent + session id
  synthetic BOOLEAN NOT NULL,
  record JSONB NOT NULL,          -- one chat, format in 7.14
  sha256 TEXT NOT NULL,           -- must equal the hash the seller signed off
  stats JSONB NOT NULL,           -- the free datasheet
  published_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (seller, chat_hash)
);
CREATE TABLE listing_chats (
  listing TEXT NOT NULL,          -- the listing's ENS name
  chat_hash TEXT NOT NULL,
  PRIMARY KEY (listing, chat_hash)
);
```

Only signed seller uploads write them, one request per chat (§7.14), and only for chats whose approval hash still matches.

**Projects (decided Dec 5).** The listings table's `project` holds the project's ENS name, or null, because a project is optional (migration 009, [BMC-60](issues/BMC-60.md)). The publish body carries `project`. Cloud tables are keyed by `(owner, feature_id, ...)` today, so sellers' ids never collide; [BMC-79](issues/BMC-79.md) keys them by the listing's label (migration 011). Migration numbers are fixed per ticket: 006 [BMC-49](issues/BMC-49.md), 007 [BMC-76](issues/BMC-76.md), 008 [BMC-59](issues/BMC-59.md), 009 [BMC-60](issues/BMC-60.md), 010 [BMC-80](issues/BMC-80.md), 011 [BMC-79](issues/BMC-79.md). Linear closes a ticket when its first PR merges, so reopen tickets that have more PRs to come ([BMC-49](issues/BMC-49.md), [BMC-34](issues/BMC-34.md)). Publish validation and size limits are in §6.

### 7.4 Knowledge agent HTTP API

| Route | Paid | Request | Response |
| -- | -- | -- | -- |
| `GET /health` | no |  | `{ ok: true, ens }` |
| `GET /listings` | no |  | `[{ ens, featureId, title, summary, priceUsd, tags, synthetic, tokenEstimate }]` |
| `POST /ask` | x402 | `{ question }`, at most 2,000 characters. The listing comes from the path | `{ listing, answer, citations: [{ nodeId, type, title }], tokens: { input, output }, synthetic }` |
| `GET /pack` | x402 |  | `{ listing, feature: { id, title, body, synthetic }, nodes: [{ id, type, title, body, data }], edges, excerpts: [{ nodeId, sessionHash, text }], markdown, parent, synthetic }` |

Prices come from the listing's ENS record, not from code. Answers cite nodes as `[node:<id>]` and say plainly when the graph doesn't cover the question. The Pack payload changes today: `parent` goes and `sessionHash` becomes `chatHash` ([BMC-49](issues/BMC-49.md)), and `feature` becomes `listing` ([BMC-79](issues/BMC-79.md)).

Hosted ([BMC-48](issues/BMC-48.md)). These routes live in `apps/web` under `/api/l/<name>/` (`preview`, `ask`, `pack`), plus `GET /api/listings` and `GET /api/health`. One deployment serves every listing.

* Price and payTo come from the listing's ENS records. The server no longer uses `CREATOR_ACCOUNT_ID`.
* Paid routes ([BMC-48](issues/BMC-48.md), PR [BMC-48: paid /ask and /pack behind x402 on Hedera (Blocky402)](https://linear.app/buymychat/review/bmc-48-paid-ask-and-pack-behind-x402-on-hedera-blocky402-03952cd44d58)\*\*, open Dec 5):\*\*
  * Hosted paths: `POST /api/l/<name>/ask` and `GET /api/l/<name>/pack`. The old `{ listing, question }` body is gone.
  * **Price:** the USD record (`eth.buymychat.ask_price` for an Ask, read with `eth.buymychat.price` as the fallback until [BMC-60](issues/BMC-60.md) removes it; `eth.buymychat.pack_price` for a Pack; `eth.buymychat.chats_price` for Chats) is converted to HBAR tinybars at Hedera's own hourly rate from the mirror node (`/api/v1/network/exchangerate`), rounded up. Asset `0.0.0`, network `hedera:testnet`, `maxTimeoutSeconds` 120, and Blocky402 is the fee payer.
  * **payTo:** today the listing's `eth.buymychat.hedera_account` record. [BMC-60](issues/BMC-60.md) switches it to the seller name's ETH address, the user's wallet (Kunal, Dec 6; §7.8).
  * **Headers:** x402 v2 only. The payment goes in `PAYMENT-SIGNATURE`. CORS allows that request header and exposes `PAYMENT-REQUIRED` and `PAYMENT-RESPONSE`. The v1 `X-PAYMENT` names aren't accepted.
  * **Order:** free checks run first, then the 402. The payment is verified, the content is built, then the payment is settled. The body goes out only after settlement.
  * **Errors:**
    * 400: no question
    * 413: question too long
    * 404: listing not published
    * 503: missing or invalid ENS price or payout; ENS, rate lookup or Blocky402 unreachable; or the answer model failed (in that case the buyer isn't charged)
    * 402: no payment, an invalid payment, or settlement failed (the body is withheld)
    * 502 or 500: a facilitator error mid-payment
    * 409: the signed payment is already in use by another request, or already spent. One payment buys one reply. A payment is held while a request uses it, and kept for 3 minutes once sold. An unsold request (for example a 503 from the answer model) releases it, so the buyer can retry with the same payment.
  * **Env:** no new variables. `X402_FACILITATOR_URL` defaults to `https://api.testnet.blocky402.com`. Since Dec 5, Vercel has `SEPOLIA_RPC_URL`: a keyed Alchemy Sepolia endpoint, stored as a Secret for Production and Preview. Server-side ENS reads go through it, not viem's public RPC (§7.10).
  * **Code:** a separate export, `@buymychat/agents/paid` (`handlePaid`, `quote`, `sell`, `ensListingReader`, `mirrorHbarRate`, `blocky402`), so free routes don't load the Hedera SDK.
* Node bodies come only from paid handlers, after x402 verification.
* `/preview` returns 404 for a listing that isn't published.
* CORS is open for the web app's origin and for agent callers.
* \*\*Search, my listings and sales (\*\*[BMC-61](issues/BMC-61.md); merged Dec 5). These are free routes. Both are cached 30 s at the CDN on a 200 only, have open CORS, and never return a node body.
  * `GET /api/listings` also takes:
    * `?seller=<ens>`: an exact match on the publishing seller, lowercased. Today only `?owner=` exists; [BMC-49](issues/BMC-49.md) adds `?seller=` and keeps `?owner=` as an alias (Kunal, Dec 6), because the seeded names' ENS `url` records use it.
    * `?q=<text>`: runs the store's `rankListings`, which matches node titles only, ORs over the words and puts the best match first. `q` is at most 200 characters, or it's a 400. A blank `q` lists everything.

    `?project=` is lowercased now. The response is unchanged: `{ listings: [ListingSummary] }`. `q` ranks every listing the store can hold, up to `PUBLISH_LIMITS.maxFeaturesTotal` (500).
  * `GET /api/sales?listing=&owner=&payer=&before=`: all optional, combined with AND. `owner` (`seller` after [BMC-49](issues/BMC-49.md), with `owner` kept as an alias) matches every listing that seller published. `payer` is a Hedera account. Results are newest first, 50 per page. Pass `next` back as `?before=`. An empty `before` is the first page, and a malformed one gets a 400. It returns `{ sales: [{ id, listing, kind, amount, asset, payerAccount, payTo, txId, createdAt, hashscan }], next }` (no `team` field: Kunal dropped `TEAM_ACCOUNT_IDS` on Dec 5):
    * `kind`: `"ask" | "pack" | "dataset" | "broker"` (`dataset` becomes `chats` in [BMC-49](issues/BMC-49.md))
    * `amount`: tinybars, as a string
    * `asset`: `"0.0.0"`
    * `payerAccount`: a string, or null
  * **Write side:** one row per settled payment, inserted inside `sell()` right after `settled.success`.
    * `amount` is `settled.amount`, or the requirement's amount when that's missing.
    * `pay_to` is the listing's ENS `hedera_account` today, and the seller name's address after [BMC-60](issues/BMC-60.md).
    * A 402, 409 or 503 never writes a row.
    * A failed write is only logged, and the paid reply still goes out.
    * `tx_id` is UNIQUE, so a repeat is ignored.
  * **Neon:** migration 005 (`005_sales.sql`) creates the table `sales`, with indexes on `listing` and `payer_account`. 004 is [BMC-20](issues/BMC-20.md)'s. It's applied to production Neon, with Kunal's OK on Dec 5. PR [BMC-61: free API for search, one creator's listings, and sales history](https://linear.app/buymychat/review/bmc-61-free-api-for-search-one-creators-listings-and-sales-history-e2bc65cda2d7) has main merged in, so `db.ts` applies 004 and 005.
  * **No team/outside split:** the row has no `team` field, and `TEAM_ACCOUNT_IDS` is gone from the code and `.env.example` (commit `3b87655`).
* `POST /api/names` ([BMC-59](issues/BMC-59.md), a must since Dec 6): claims a free `<label>.buymychat.eth` for the signing wallet. Every client's onboarding calls it (§7.16).
* Each listing's ENS `url` record is `https://<host>/api/l/<name>`. The production host is `https://buymychat.vercel.app`, live since Dec 5 and deployed from `main` on every merge (§3). Production is public; only preview deployments sit behind Vercel login.
* Name targets ([BMC-70](issues/BMC-70.md), PR [BMC-70: ENS follow-ups from the PR #7 review](https://linear.app/buymychat/review/bmc-70-ens-follow-ups-from-the-pr-7-review-67aead550f49)\*\*, live):\*\* these are what ENS `url` records point to.
  * `GET /api/l/<name>` is the same free preview as `/api/l/<name>/preview`. It's every listing's `url` record target.
  * `GET /api/broker` returns JSON naming the broker's endpoints: `{ ask: "POST /api/broker/ask" (x402), ledger: "GET /api/broker/ledger" }`. It's `broker.buymychat.eth`'s `url` target.
  * Seller names point their `url` at `/api/listings?owner=<name>`, which keeps working through the alias above. There's no agent page: `/a/<name>` was dropped on Dec 5 (§7.12).
* \*\*Answer retrieval (\*\*[BMC-71](issues/BMC-71.md), merged `c92902e`): `searchNodes` ORs the question's terms, like `rankListings`. `askListing` narrows to search hits only when there are at least 30 (`MAX_ANSWER_NODES`). Otherwise it sends the whole listing to the model, best matches first.
* The broker's routes (7.5) live in the same app, at `/api/broker/ask`, `/api/broker/panel` and `/api/broker/ledger`.
* `GET /api/p/<project>` is free. It returns the listings of the project's current members, titles only. The web app has no project page (dropped Dec 5): `/listings?project=<project>` shows the same list. The CLI and MCP keep using this route. `GET /api/listings` takes an optional `?project=` filter.
* **Download again (Kunal, Dec 5; server side in** [BMC-76](issues/BMC-76.md)). A purchase belongs to the buyer's **wallet**, not to the device that paid. Every device of that wallet can download a Pack or Chats it bought again, free, and always gets the newest version the seller published.
  * When a paid route settles, the sale row also stores the buyer's wallet. The paying pocket's Hedera account has its device's address as its alias, and `devices` maps that device to its owner wallet.
  * A later `GET /pack` or `/chats` carrying a device signature (like signed model calls) is served without a new payment when that device's wallet already bought it.
  * Asks aren't served again, because each Ask is a new question. Buyers with no device (any plain x402 agent) pay per download.
  * Purchases are listed per wallet, so the web, the CLI and the MCP show the same list ([BMC-76](issues/BMC-76.md)).
  * Downloading again gives the current version. Withdrawn content ([BMC-80](issues/BMC-80.md)) is gone, for earlier buyers too (Kunal, Dec 6).
* Free reads are cached at the CDN for 30 seconds, for successful replies only. ENS address lookups are cached for 60 seconds per server instance.

### 7.5 Broker HTTP API

| Route | Paid | Request | Response |
| -- | -- | -- | -- |
| `POST /ask` | x402 | `{ question, maxSlices? }`. `maxSlices` is a whole number from 1 to 3, default 3 | `{ answer, citations: [{ listing, nodeId, title }], spent: [{ listing, amount, txId }], synthetic }`. `amount` is HBAR as a decimal string. When any slice is synthetic, `synthetic` is true and the answer starts with "\[Synthetic\]" |
| `POST /panel` | x402 | `{ spec, personas? }` | `{ reviews: [{ persona, synthetic, critique }], summary }` |
| `GET /ledger` | no |  | `{ entries: [7.7 entries], totals: { token: "HBAR", earn, spend, offchain_cost, net } }` |

Broker ([BMC-15](issues/BMC-15.md), Dec 5). These routes are hosted at `/api/broker/*`. The broker's purchases are Asks: `maxSlices` becomes `maxAsks` in [BMC-49](issues/BMC-49.md) (§9), and "slice" below means one Ask.

* **Price:** the `eth.buymychat.price` record on `broker.buymychat.eth` (set to 0.05), converted to HBAR at Hedera's rate, the same way as for listings (§7.4). The payTo is that name's `eth.buymychat.hedera_account` today (its ETH address after [BMC-60](issues/BMC-60.md)), which must resolve to `BROKER_ACCOUNT_ID` (`0.0.11702582`). If it doesn't, the route returns 503.
* **Discovery:** listings are ranked by their node titles only, using the store helper `rankListings` (an OR over the question's words). [BMC-61](issues/BMC-61.md)'s `?q=` can reuse it.
* **Buying:** the broker spends at most 70% of what the buyer paid on slices, with one x402 payment per slice. It buys over HTTP from `/api/l/<name>/ask` on its own origin, so every slice is a real on-chain payment.
* **Payment flow:** the broker collects upfront. Its 402 requirements carry `extra.paymentFlow: "upfront"`. That's x402's upfront flow, which Hedera's exact scheme supports and Blocky402 accepts. So the buyer's payment settles before any slice is bought. Buyers sign the `accepted` requirements as usual, and the wallet's `createPayment` works unchanged. Listings' `/ask` and `/pack` keep the default flow: settle after delivery.
* **Order of a paid call:**
  1. The free checks.
  2. Price the matches: unpaid 402s from up to 10 title matches, picking up to `maxSlices` in rank order within the 70% budget.
  3. The buyer's payment settles.
  4. The slices are bought.
  5. The merge.

  The merge model call has a 20 s limit and no retry. If it fails, the answer falls back to the slices as sold. The route's `maxDuration` is 120 s.
* **Refunds:** if every slice fails after the buyer paid, the broker refunds the buyer in full with a Hedera transfer. It's booked as a `spend` to the buyer, with the note "refund: no listing could sell an answer" (the constant `REFUND_NOTE` in `packages/agents/src/ledger.ts`).
* **Synthesis model:** `gpt-6-luna` (§7.11).
* **Errors:**
  * 400: no question, or a bad `maxSlices`
  * 413: question over 2,000 characters
  * 404: no published listing's node titles match
  * 503: broker off; ENS price or payout missing; ENS, rate lookup or Blocky402 down; or "No listing can sell an answer right now. You were not charged" (checked before payment). If every slice fails after payment, the 503 says the payment was refunded and gives the refund's transaction ID
  * 402, 409, 500 and 502 work as in §7.4
* **Code:** `@buymychat/agents/broker`, and slices are paid with `@buymychat/wallet/x402`, which also exports `refundPayment(device, to, tinybars)`. `sell()` in `@buymychat/agents/paid` is now `sell(request, offer, deliver, deps, options)`, changed in [BMC-61](issues/BMC-61.md). The fourth argument is `{ sql, seller }`, the caller's `PaidDeps`, instead of `seller`. `options` is `{ upfront?: boolean; kind?: SaleKind }`. `deliver` receives the buyer's settlement `{ transaction, payer }`.
* Sales rows ([BMC-61](issues/BMC-61.md)): the buyer's purchase is a `"broker"` row with listing `broker.buymychat.eth`. Each slice the broker buys is an `"ask"` row paid by the broker account. A refunded broker sale writes no row, and the refund stays only in `broker_ledger`.

### 7.6 Buyer MCP tools

* `search({ query, project? })`: matching listings, each with only the products that have a price.
* `preview({ listing })`: the free preview, plus the Chats datasheet when Chats is on sale.
* `ask({ question, listing? })`: one listing's Ask, or the broker across all listings when no listing is given.
* `buy({ listing, product: "pack" | "chats" })`: buys a Pack or Chats and saves it. A Pack installs for the buyer's coding agent ([BMC-77](issues/BMC-77.md)).
* `balance()` and `purchases()`: the pocket's balance, and the wallet's purchases, which download again for free ([BMC-76](issues/BMC-76.md)).
* `run_panel({ spec })`: only if [BMC-31](issues/BMC-31.md) ships.

Onboarding and seller tools ([BMC-65](issues/BMC-65.md), same server): `connect({ name?, claimLabel? })` (one of the two is needed, because everyone onboards with a name, §7.16), `status()`, `topup()` and `price({ listing, askPrice?, packPrice?, chatsPrice? })` (both hand the user a MetaMask link), `import({ listing, title, chats? })` (this repo's chats, its worktrees' included, by default), `review_list({ listing? })` and `review_set` (explicit node ids, only after the user says yes), `publish({ listing, project?, askPrice?, packPrice?, chatsPrice?, tags })` (a missing price means not for sale; it returns the ENS signing link), `project_create` and `project_members`, `withdraw` (only after the user says yes, [BMC-80](issues/BMC-80.md)), `my_listings()` and `sales()`. Older tickets and today's code say `login`, `ingest` and `buy_pack`; those names are gone (§9).

Payment comes from the device's pocket account (§7.15). Other teams' agents that pay x402 directly may still use the `BUYER_*` env. The `BUYMYCHAT_MAX_SPEND` cap is enforced before every payment, per session: one run of the MCP or CLI, or one browser tab (§9).

### 7.7 HCS message formats (JSON, one entry per message, keep under 1 KB)

```json
{ "v": 1, "kind": "earn | spend | offchain_cost | price_change", "amount": "0.06", "token": "USDC | HBAR", "counterparty": "0.0.x", "txId": "0.0.x@1733...", "listing": "x.kunal.buymychat.eth", "note": "", "ts": "2026-12-05T10:00:00Z" }
```

The fork message for the lineage topic was dropped with forks and royalties on Dec 5 (§7.9).

Broker ledger ([BMC-15](issues/BMC-15.md), Dec 5). Entries use the first format above with `token: "HBAR"`. An `offchain_cost` (the OpenAI call) is converted to HBAR at Hedera's rate, with the token count and the USD amount in `note`. Its counterparty is `"openai"` and its `txId` is empty. Until [BMC-20](issues/BMC-20.md), entries are stored in the Neon table `broker_ledger` (migration 003, applied to production). [BMC-20](issues/BMC-20.md) sends the same `LedgerEntry` objects from `packages/agents/src/ledger.ts` to HCS.

HCS topics ([BMC-20](issues/BMC-20.md), PR [Team-Managed/buymychat#19](https://github.com/Team-Managed/buymychat/pull/19)). The broker `0.0.11702582` created both topics on testnet. The submit key is the broker's key, and there's no admin key, so the topics can't be changed or deleted.

* Ledger: `HCS_LEDGER_TOPIC_ID` = `0.0.11744516` ([https://hashscan.io/testnet/topic/0.0.11744516](<https://hashscan.io/testnet/topic/0.0.11744516>))
* Lineage: `HCS_LINEAGE_TOPIC_ID` = `0.0.11744519`. Created for forks and now unused, because forks and royalties were dropped on Dec 5 (§7.9).

The ledger format above is unchanged. Each HCS message is the exact `LedgerEntry` JSON that Neon stores. After a paid `/api/broker/ask`, the route submits any unsubmitted rows in Next.js `after()`, one `TopicMessageSubmitTransaction` per entry.

* **Neon:** migration 004 (`004_broker_ledger_hcs.sql`, applied to production) adds two columns to `broker_ledger`:
  * `hcs_seq`: the HCS sequence number, NULL until the row is submitted
  * `hcs_claimed_at`: a claim marker. A failed submit is retried by a later paid call after 5 minutes, at most 10 per call
* `GET /api/broker/ledger`**:** unchanged. It still reads Neon and has no `hcs_seq` field.
* **Reading the topic:** `readLedgerTopic(topicId, fetchFn?)` from `@buymychat/agents` loads no Hedera SDK. It returns §7.7 entries plus `{ seq, consensusAt }`, oldest first, and counts a resent entry once. Pages like [BMC-22](issues/BMC-22.md)'s ledger panel use it.
* **Merged Dec 5** as `f3b2f3b` (PR [BMC-20: HCS ledger topic for every earn and spend](https://linear.app/buymychat/review/bmc-20-hcs-ledger-topic-for-every-earn-and-spend-83688b605377)). The topic is live in production.
* **Totals:** `ledgerTotals(entries)` from `@buymychat/agents` (`ledger.ts`, no Hedera SDK) returns `{ earn, spend, offchain_cost, net }` in tinybars, as bigint. Format them with `hbar()`. Refunds count as spends. `net` = `earn` − `spend` − `offchain_cost`. The exact signature is `ledgerTotals(entries: LedgerEntry[]): { earn; spend; offchain_cost; net }`, all bigint. It lands on main with PR [Team-Managed/buymychat#20](https://github.com/Team-Managed/buymychat/pull/20), which removes the old `team` argument and `outside` field. Pages showing the broker's profit and loss use it with `readLedgerTopic`, so they match the P&L script.
* **Scripts:**
  * `pnpm --filter @buymychat/agents hcs:topics`: one-time topic setup. It skips any topic whose env var is set.
  * `pnpm --filter @buymychat/agents ledger`: profit and loss from the topic, with HashScan links.

### 7.8 ENS records (proposal until [BUY-18](https://linear.app/buymychat/issue/BUY-18/ask-ens-which-ensv2-features-work-on-sepolia) confirms the ENSIP-26 keys)

Use the standard ENSIP-26 keys where they exist (for example `description` and `url`). Our own keys use the `eth.buymychat.` prefix:

* `eth.buymychat.feature`: repeats the label. New code doesn't write it (Dec 6), and the reader drops it in [BMC-79](issues/BMC-79.md). The live listing still has it.
* `eth.buymychat.price`: USD per Ask, as a decimal string. **Renamed to** `eth.buymychat.ask_price` in [BMC-49](issues/BMC-49.md)'s rename pass (§9), and the live records are rewritten in [BMC-60](issues/BMC-60.md)
  The switch keeps the live listing on sale (Kunal, Dec 6): write `ask_price` on ENS first, deploy code that reads `ask_price` with `price` as the fallback, then remove `price`.
* `eth.buymychat.pack_price`: USD per Pack
* `eth.buymychat.chats_price`: USD for the listing's Chats (§7.14). New
* **A missing price means that product isn't for sale** (Kunal, Dec 5), so a seller can offer any mix of Ask, Pack and Chats. Pages and clients show only the products that have a price
* `eth.buymychat.tags`: comma-separated
* `eth.buymychat.synthetic`: `true` or `false`
* `eth.buymychat.parent`: unused. It was for forks, which were dropped on Dec 5 (§7.9). Don't set it.
* `eth.buymychat.project`: on each listing that names a project, the project's ENS name. Pages show the project from our store instead (§6), because the seller writes this record freely
* `eth.buymychat.members`: on a project name, the comma-separated ENS names of the sellers allowed to publish into it. Only members can publish, owners included (§6)
* `eth.buymychat.hedera_account`: **being removed** (Kunal, Dec 6). Sales are paid to the seller name's ETH address, the user's wallet, set at onboarding and locked ([BMC-59](issues/BMC-59.md), [BMC-60](issues/BMC-60.md)). Until [BMC-60](issues/BMC-60.md) switches the paid routes, this record is on each listing as the payTo for its sales, as a Hedera account ID (`0.0.x`). PR [BMC-16: ENS subnames, records, seeding and Enhanced Access Control](https://linear.app/buymychat/review/bmc-16-ens-subnames-records-seeding-and-enhanced-access-control-751a38e2a5ef) seeds it, and it's live on Sepolia. The paid routes read it ([BMC-48](issues/BMC-48.md))

**Payouts and the ParticleCS demo.** Today the payout is a text record, which the device role in `packages/governed` may set. Once [BMC-60](issues/BMC-60.md) pays the name's ETH address instead, the demo's guard (devices can't call `setAddress`) protects payouts too.

`eth.buymychat.listings` (the owner-side index from PR [Team-Managed/buymychat#7](https://github.com/Team-Managed/buymychat/pull/7)) **was removed in** [BMC-70](issues/BMC-70.md) **(PR** [Team-Managed/buymychat#24](https://github.com/Team-Managed/buymychat/pull/24)), along with the ENS log-scan `listListings`. The store is the only listing index (the open-market rule above), so don't write it. `packages/agents/src/ens.ts`'s text keys include `eth.buymychat.project` and `eth.buymychat.members`, and scoped Enhanced Access Control delegation grants both.

**Records on a live listing,** as set by [BMC-24](issues/BMC-24.md) on `x402-hedera-blocky402.kunal.buymychat.eth`: `description`, `url` (`https://buymychat.vercel.app/api/l/<name>`), `eth.buymychat.feature`, `price` (0.01), `pack_price` (0.25), `tags`, `synthetic` (false), `project` and `hedera_account`. A project name (`buymychat.kunal.buymychat.eth`) carries `description` and `url` (`/api/p/<project>`).

Payouts go to the seller name's ETH address (above). ENSIP-31 payment preferences are the matching standard. Operated accounts use ENSIP-28, and the registry link uses ENSIP-25.

**Live ENS names** (after [BMC-70](issues/BMC-70.md), [BMC-73](issues/BMC-73.md) and [BMC-75](issues/BMC-75.md); checked Dec 6):

* Seeded names: `broker.buymychat.eth`, `kunal.buymychat.eth` and `tyra.buymychat.eth`, which resolves to Tyra's own wallet. `minal` ([BMC-73](issues/BMC-73.md)) and `reviewer` ([BMC-75](issues/BMC-75.md)) are unregistered on Sepolia, and the seed no longer plans them. There are no synthetic demo names left. [BMC-27](issues/BMC-27.md) and [BMC-31](issues/BMC-31.md) make their own personas if they ship.
* The seeded names' `url` records point at `/api/broker` (the broker) and `/api/listings?owner=<name>` (the sellers). The fake broker MCP and agent-context links are cleared.
* The API keeps accepting `?owner=` next to `?seller=` (Kunal, Dec 6), so these `url` records keep working.
* The only listing is `x402-hedera-blocky402.kunal.buymychat.eth`. Tyra's Dec 4 test listing `bmc-10-thread-testing-and-stitcher-use-cases.kunal.buymychat.eth` is unregistered, and its records are cleared.
* The old `eth.buymychat.listings` index records on `kunal.buymychat.eth` and `buymychat.eth` are cleared.
* The project `buymychat.kunal.buymychat.eth` has no `eth.buymychat.members` record yet, so today only Kunal can publish into it. [BMC-60](issues/BMC-60.md) writes `kunal.buymychat.eth,tyra.buymychat.eth` (on-chain, with Kunal's OK) before the members-only rule goes live.
* Transaction hashes are on [BMC-70](issues/BMC-70.md), [BMC-73](issues/BMC-73.md) and [BMC-75](issues/BMC-75.md).

**Listing discovery (decided Dec 5, open market).** The store is the index of projects and listings, and every record is resolved live from ENS (§6). The ENS subgraph is optional, and only covers names under `buymychat.eth`.

### 7.9 Royalties: dropped

**Dropped Dec 5 (Kunal, with Tyra).** There are no forks and no royalty splits. Forking is voluntary: the only link is a `parent` record the forker sets themselves. Anyone can reuse a pack's lessons in their own listing without declaring it, and we can't detect that, so royalties would only reach creators whose buyers choose to share. [BMC-30](issues/BMC-30.md) (lineage and royalties) and [BMC-41](issues/BMC-41.md) (fork tree) are canceled. Every sale pays the listing's seller in full, as today. The `eth.buymychat.parent` key and the lineage topic stay unused.

### 7.10 Environment variables

`SEPOLIA_RPC_URL` **in Vercel (Dec 5):** a keyed Alchemy Ethereum Sepolia endpoint (app "BuyMyChat API"), stored as a Secret for Production and Preview. Every server-side ENS read uses it: publish auth, device login, and paid-route price and payTo. Locally, set your own, or leave it empty to fall back to viem's public RPC.

**Broker account in Vercel (Dec 5):** `BROKER_ACCOUNT_ID` (`0.0.11702582`) and `BROKER_PRIVATE_KEY` are set for Production and Preview. `broker.buymychat.eth`'s `eth.buymychat.hedera_account` must equal `BROKER_ACCOUNT_ID`, or `/api/broker/ask` returns 503.

HCS topic IDs in Vercel ([BMC-20](issues/BMC-20.md)): `HCS_LEDGER_TOPIC_ID` (`0.0.11744516`) and `HCS_LINEAGE_TOPIC_ID` (`0.0.11744519`) are plain values for Production and Preview. They take effect with PR [BMC-20: HCS ledger topic for every earn and spend](https://linear.app/buymychat/review/bmc-20-hcs-ledger-topic-for-every-earn-and-spend-83688b605377)'s merge deploy. `TEAM_ACCOUNT_IDS` was dropped on Dec 5 (Kunal), and [BMC-61](issues/BMC-61.md)'s PR removes it from `.env.example` and the code.

ENS seeding env ([BMC-70](issues/BMC-70.md), PR [Team-Managed/buymychat#24](https://github.com/Team-Managed/buymychat/pull/24)): the seed script takes its base URL from `BUYMYCHAT_API_URL` and refuses a value that isn't https. These are no longer read: `BUYMYCHAT_AGENT_PUBLIC_URL`, `BUYMYCHAT_BROKER_URL`, `BUYMYCHAT_KUNAL_URL`, `BUYMYCHAT_TYRA_URL`, `BUYMYCHAT_MINAL_URL` and `BUYMYCHAT_MCP_ENDPOINT`.

The full list is in `.env.example`: `HEDERA_NETWORK`, `BROKER_*`, `CREATOR_*`, `BUYER_*`, `HCS_LEDGER_TOPIC_ID`, `HCS_LINEAGE_TOPIC_ID`, `X402_FACILITATOR_URL`, `ENS_PARENT_NAME`, `KNOWLEDGE_AGENT_ENS`, `KNOWLEDGE_GRAPH_DB_PATH`, `SEPOLIA_RPC_URL`, `ENS_OWNER_PRIVATE_KEY`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `BUYMYCHAT_MAX_SPEND`. Add new ones to `.env.example` in the same PR.

Cloud store ([BMC-47](issues/BMC-47.md), [BMC-48](issues/BMC-48.md)).

* Server only, in Vercel env: `DATABASE_URL` (Neon) and `OPENAI_API_KEY`.
* Sellers' and buyers' laptops: `BUYMYCHAT_API_URL`, plus `CREATOR_ENS_NAME` (today's variable name; [BMC-49](issues/BMC-49.md) renames it `SELLER_ENS_NAME`), the default name for `vault login` (`buymychat connect` after [BMC-64](issues/BMC-64.md)). The device key file in `~/.config/buymychat/` signs `vault publish` (§7.15).
* No database credentials ever sit on a laptop.
* `KNOWLEDGE_GRAPH_DB_PATH` stays for the local working graph.
* Laptops no longer need `OPENAI_API_KEY` or `OPENAI_MODEL`, because model calls go through the API (7.11). Setting `OPENAI_API_KEY` locally is for team development only.

**Wallets (decided Dec 5,** [BMC-53](issues/BMC-53.md), [BMC-54](issues/BMC-54.md)).

* Buyer and creator laptops hold no wallet keys in `.env`.
* Dropped: `GOOGLE_*`, `CREATOR_PRIVATE_KEY`, `CREATOR_ACCOUNT_ID` (payouts come from ENS) and `CREATOR_EVM_PRIVATE_KEY`.
* `KNOWLEDGE_AGENT_ENS` and `KNOWLEDGE_GRAPH_DB_PATH` go once PR [BMC-14: Knowledge agent server with free preview, ENS pricing, and x402-gated /ask and /pack](https://linear.app/buymychat/review/bmc-14-knowledge-agent-server-with-free-preview-ens-pricing-and-x402-ec8f86abdda2) is reworked.
* `BUYER_*` stays only for other teams' agents that pay x402 directly.
* `MODEL_GLOBAL_DAILY_INPUT_TOKENS` and `MODEL_GLOBAL_DAILY_OUTPUT_TOKENS`, like the per-creator `MODEL_DAILY_*` caps, are server-only and live in Vercel env. The code defaults apply until they're set (7.11).
* `.env.example` gets regrouped by where each variable lives: creator laptop, buyer machine, Vercel, admin laptop. [BMC-53](issues/BMC-53.md)'s unused variables are dropped.

### 7.11 Models

* Redaction and extraction: OpenAI `gpt-6-luna` ($0.10 / $0.50 per 1M tokens), overridable with `OPENAI_MODEL`. Decided Dec 4 in [BMC-10](issues/BMC-10.md): the product makes no Anthropic API calls. The team has OpenAI credits, and the Gemini free tier uses what we send to improve Google's products.
* Knowledge-agent answers: OpenAI `gpt-6-luna`, the constant `ANSWER_MODEL` in `packages/agents/src/knowledge.ts`. `OPENAI_MODEL` doesn't override it (decided Dec 5, [BMC-48](issues/BMC-48.md)).
* Broker synthesis: `gpt-6-luna`, using the same `ANSWER_MODEL` constant (decided Dec 5, [BMC-15](issues/BMC-15.md)).
* The Panel's model: still open, to be decided in [BMC-31](issues/BMC-31.md) (first discussed in [BMC-15](issues/BMC-15.md)). Candidates are `gpt-6-luna` and `gpt-6.1-terra` ($1 / $5).
* Keep model IDs in one constants file per package.

**Where model calls run (decided Dec 5,** [BMC-47](issues/BMC-47.md)). Redaction and extraction calls go through our API, so our OpenAI key never ships to a creator's machine.

* `POST /api/model/redact` and `POST /api/model/extract`. The server holds the prompts, the model ID and `OPENAI_API_KEY`. Clients send turns, never prompts, so the API can't be used as a general OpenAI proxy.
* Requests are signed the same way as `vault publish` (EIP-712, signed by a device key the owner approved, as in §6 and §7.15). Usage is capped per day (below).
* The exact rules still run first on the laptop (7.13), so keys, emails and paths never reach our API. The API passes the rest to the model and never stores or logs the text.
* Each request covers one batch and one model call.
* **Token caps.** Tokens are reserved before each call in one conditional update, then swapped for actual use. There are two daily caps:
  * per creator: `MODEL_DAILY_INPUT_TOKENS` and `MODEL_DAILY_OUTPUT_TOKENS`, defaults 2M and 400k
  * all creators together: `MODEL_GLOBAL_DAILY_INPUT_TOKENS` and `MODEL_GLOBAL_DAILY_OUTPUT_TOKENS`, defaults 20M and 4M

  The global cap exists because free Sepolia names would make a per-creator cap unbounded. Going over either cap returns 429.

  **Big chats** (Dec 6): our two planning chats hold about 1.0M and 1.6M tokens, and import sends a chat through the model twice (the redaction check, then extraction). So either one alone goes over the 2M per-seller cap, and a failed import keeps nothing. For [BMC-26](issues/BMC-26.md), Kunal raises `MODEL_DAILY_INPUT_TOKENS` in Vercel, or a team member imports with a local `OPENAI_API_KEY`. [BMC-79](issues/BMC-79.md) makes import save its progress per chunk and resume, and read only a chat's new messages when it's imported again.
* **Errors.** The server calls OpenAI once. Callers get 503 (retry later) or 422 (don't retry), and never OpenAI's error text.
* For team development only, if `OPENAI_API_KEY` is set locally, the vault may call OpenAI directly.

### 7.12 Web app: routes and shared UI

| Route | Deployed? | What it shows | Issue |
| -- | -- | -- | -- |
| `/` | yes | Landing page | [BMC-38](issues/BMC-38.md) |
| `/listings` | yes | Every listing: search, a seller or project filter (`?seller=`, `?project=`; a project filter shows only its current members' listings, and the members), and the broker box that asks across all listings | [BMC-22](issues/BMC-22.md) |
| `/l/<name>` | yes | One listing: live ENS records, the graph preview, Ask, Buy Pack and Buy Chats (each only when it has a price), the free Chats datasheet, and its project tag from our store, only when set (links to `/listings?project=`) | [BMC-39](issues/BMC-39.md), buying in [BMC-43](issues/BMC-43.md) |
| `/sell` | yes | The only seller page: onboarding (the wallet panel), import chats into a listing, redaction review, node review, project and members, per chat "Also sell the full chat", prices and publish (with the overwrite warning), then my listings (change price, withdraw) and sales | [BMC-63](issues/BMC-63.md) |
| `/kit` | local only | UI kit demo page | [BMC-37](issues/BMC-37.md) |

* **Three pages, decided Dec 5 (Kunal with Tyra):** landing, listings and sell. `/l/<name>` is the listing page you reach from `/listings`. Everything else is a step or a panel inside those pages. The header links are Listings and Sell.
* **Copy** uses the §9 names: Listings, Sell, Import chats, Your ENS name, Connect, Disconnect, Top up, Ask, Pack and Chats. The UI shows no revenue numbers (Kunal, Dec 6).
* **Wallet panel** ([BMC-43](issues/BMC-43.md)), not a page: it's the onboarding for everyone, buyers and sellers alike (Kunal, Dec 6): connect MetaMask, claim your `<label>.buymychat.eth` ([BMC-59](issues/BMC-59.md)) or use the one you already have, connect this browser, and top up. After that it shows this browser's balance, and the wallet's purchases with Download again ([BMC-76](issues/BMC-76.md)). It opens when someone clicks Ask, Buy or the broker box without a ready wallet, and from `/sell`. A header button shows the balance and opens it.
* **Dropped routes:** `/market` and `/listing` (now `/listings`), `/p/<project>` (now `/listings?project=`), `/a/<name>` (the broker is the box on `/listings`; a creator's listings are `/listings?owner=`), `/buy` and `/wallet` (now the wallet panel), `/start` and `/sell/new` (steps inside `/sell`; [BMC-62](issues/BMC-62.md) merged into [BMC-63](issues/BMC-63.md)), and `/l/<name>/lineage` (forks dropped, §7.9).
* Only `/kit` and `/kit/browser-check` (Tyra's [BMC-58](issues/BMC-58.md) test workbench) are local-only: they check `BUYMYCHAT_LOCAL=1` and return 404 otherwise. The old `/studio` and `/studio/graph` ([BMC-40](issues/BMC-40.md), [BMC-17](issues/BMC-17.md)) are canceled. The creator flow is hosted and runs in the creator's browser (§7.16).
* Shared components live in `apps/web/components/ui/` ([BMC-37](issues/BMC-37.md)): `EnsName`, `TxLink`, `Price`, `SyntheticBadge`, `NodeTypeChip`, `CopyCommand`, `StatTile`, `EmptyState`. Use them; don't make new versions. Design rules are in `apps/web/DESIGN.md`.
* Deployed pages read ENS on Sepolia, the HCS mirror node, and the free shared functions behind `/api/listings` and `/api/l/<name>/preview` (titles only). Pages call those functions directly on the server; outside callers use the HTTP routes.
* Paid content only ever goes through the x402 routes. No secret reaches the browser. Server secrets live in Vercel env, never in the repo or the store.
* Judges score usability, so every page needs loading, empty and error states ([BMC-42](issues/BMC-42.md)).

### 7.13 Additions to earlier contracts

* **Knowledge agent (7.4):** superseded by `GET /api/l/<name>/preview`. The old free route `GET /preview/:featureId` returns `{ feature, nodes: [{ id, type, title }], edges }`. It covers approved nodes only, titles only. Used by [BMC-39](issues/BMC-39.md).
* **Redaction (7.2):** `redact(turns)` returns `{ turns, spans }`, where `RedactionSpan = { turnId, start, end, kind: "email" | "path" | "secret" | "account_id" | "dropped_tool_result" | "manual", reason }`. The review step in `/sell` ([BMC-63](issues/BMC-63.md)) shows spans as a diff. Manual redactions live in `data/redactions.json`.
* Redaction order ([BMC-10](issues/BMC-10.md)): exact rules run first on the creator's machine, so keys, emails and paths never leave it. Then `redactWithPii(turns)` sends the rest to the redaction model (7.11), which finds names and private client details and judges the tokens the "looks random" rule held back. It sees those tokens only as an outline, never the value. Turns the model can't review keep the rules-only result and are reported. Public names the model must never redact (team members, GitHub handles) go in `data/keep.json`, a gitignored JSON array kept per creator. The project's own name comes from `package.json`.
* **Parsing (7.1):** `parseSession(path, { source })` defaults to Claude Code. Antigravity transcripts use `source: "local-agent"`. `discoverClaudeCodeSessions` lists this repo's folder under `~/.claude/projects`, and that folder is the project boundary. [BMC-78](issues/BMC-78.md) part 1 widens it to the Claude Code folders of the repo's git worktrees and subfolders, still never other repos (Kunal, Dec 6). Web import takes the chat id from inside the file, never from its name, and refuses a file with none ([BMC-63](issues/BMC-63.md)).

### 7.14 Chats: the third product

Decided Dec 5 (Kunal): every listing can sell three products, **Ask**, **Pack** and **Chats**, each with its own price (§7.8). Chats are the redacted full chats behind the listing. This replaces the earlier separate "dataset listing" and its `/api/datasets` and `/api/d/...` routes. The upload rules come from [BMC-50](issues/BMC-50.md). The store and API are [BMC-49](issues/BMC-49.md), and every client is [BMC-67](issues/BMC-67.md).

**Upload rules** (also §4 rule 10):

1. Opt-in per chat, separate from approving nodes. The seller confirms that everyone in the chat agreed.
2. Strict redaction on top of 7.13:
   * Keep the user's and assistant's text, and every tool call with its redacted input.
   * Cap local tool output at 2,000 characters, keeping the start and the end.
   * Keep tool output only from an allow list of local tools. Each coding agent's source adapter (§9) defines its own list:
     * Claude Code: `Bash`, `BashOutput`, `Read`, `Edit`, `MultiEdit`, `Write`, `NotebookEdit`, `NotebookRead`, `Glob`, `Grep`, `LS`, `TodoWrite`, `AskUserQuestion`
     * Antigravity: its terminal and file tools
     * Codex: its shell and file tools ([BMC-78](issues/BMC-78.md))

     Everything else is dropped: web fetch and search, the browser, every connector (`mcp__*`, including Linear), subagent reports, artifact reads, skills, session listings and MCP resource tools. The call stays, with `[DROPPED:third_party]` in place of its output and a span of kind `dropped_tool_result`.
3. Every turn is reviewed by the model (7.11). A 429 or any unreviewed turn refuses the export. There's no rules-only fallback.
4. The leak scanner finds nothing.
5. The approval stores the export's sha256. Publish refuses a file that changed after approval.
6. Only chats behind the listing can go into its Chats, meaning chats that some of its nodes came from. A chat is sold whole, so if it also covers other work (another listing, or a client's project), the "also sell the full chat" step warns about that.
7. Never uploaded: raw chats, unapproved or changed exports, `data/keep.json`, `data/redactions.json`.

**Record format v1.** Each chat is one JSONL line, in the OpenAI chat format that training tools read. Subagent sidechains are separate records with `"sidechain": true`.

```json
{"id":"<chatHash>","format":"buymychat-chats-v1","source":"claude-code","synthetic":false,"sidechain":false,"licence":"buymychat-chats-v1","messages":[{"role":"user","content":"..."},{"role":"assistant","content":"...","tool_calls":[{"id":"<turnId>","type":"function","function":{"name":"Bash","arguments":"{...}"}}]},{"role":"tool","tool_call_id":"<turnId>","content":"..."}],"stats":{"turns":0,"toolCalls":0,"droppedThirdParty":0,"truncated":0,"chars":0,"inputTokens":0,"outputTokens":0},"redaction":{"spans":0,"unreviewedTurns":0}}
```

Until the rename pass merges, the code writes `buymychat-trajectory-v1` and the licence id `buymychat-dataset-v1`.

**Selling:**

* Web: a per-chat "Also sell the full chat" option in `/sell`, during review ([BMC-63](issues/BMC-63.md), [BMC-67](issues/BMC-67.md)).
* CLI: `buymychat chats export`, then `buymychat chats approve <chatHash> --consent "Name One,Name Two"`. Today these are `vault trajectory export` and `vault trajectory approve`.
* MCP: the same steps as tools ([BMC-65](issues/BMC-65.md), [BMC-67](issues/BMC-67.md)).
* Each approved chat goes up in its own signed request (Kunal, Dec 6), because one publish request is capped at 512 KB. It lands in the `chats` table. **Each chat is stored once per seller** (Kunal, Dec 6), keyed `(seller, chat_hash)`, and linked to listings through `listing_chats (listing, chat_hash)`. So one chat can be sold with several listings without a second copy. Today the table is `transcripts`, keyed `(owner, session_hash)`, and nothing writes it yet.
* **Size cap:** a listing's Chats must stay under 4 MB, because Vercel caps one reply at 4.5 MB. Publish refuses more and says why. Later: private file storage and a short-lived download link.
* Chats is on sale only when `eth.buymychat.chats_price` is set and at least one chat is approved.

**Buying:**

| Route | Paid | Returns |
| -- | -- | -- |
| `GET /api/l/<name>` and `/api/l/<name>/preview` | no | When Chats is on sale, also a free datasheet: `chats: { count, turns, toolCalls, inputTokens, outputTokens, redactions, licence }` |
| `GET /api/l/<name>/chats` | x402 at `chats_price` | Every approved chat of the listing as one JSONL file, plus the licence |

Records only ever come from inside the paid handler. The sale's kind is `chats`. Downloading again works the same as for a Pack (§7.4).

**Licence:** `docs/licence/buymychat-chats-v1.md` (today `buymychat-dataset-v1.md`). It's non-exclusive with no resale. Downloading again gives the current version, and withdrawn chats are gone ([BMC-80](issues/BMC-80.md)). Because the records contain model outputs, the buyer is responsible for the model provider's terms. The licence ships with every download.

**Local files,** all gitignored: `data/chats/<hash>.jsonl` (the export), `data/chats/<hash>.md` (the review copy) and `data/chat-approvals.json`. Today they're under `data/trajectories/` and in `data/trajectory-approvals.json`.

### 7.15 Wallets: pockets and device login

Decided Dec 5 in [BMC-53](issues/BMC-53.md) and [BMC-54](issues/BMC-54.md). We hold no money and no keys. Each CLI install, MCP install and browser (§7.16) is a **device** with its own key and its own small Hedera account, its **pocket**.

1. **Device key.** Each device makes its own key file, `~/.config/buymychat/<device>.json`, with folder mode 0700 and file mode 0600. The CLI is the device `cli`, and the MCP ([BMC-23](issues/BMC-23.md)) gets its own file. Keys never go in `.env` or the repo.
2. **Funding.** The owner sends HBAR from MetaMask to the device's EVM address, and Hedera creates the pocket account automatically on that first transfer.
3. **Recovery.** The device's first transaction grants the owner an allowance over the pocket, so the owner can always get the money back.
4. **Refill budget (optional).** The owner approves an allowance from MetaMask with HIP-906 `hbarApprove`, and the device draws on it.
5. **Paying.** The device pays x402 with a `cryptoTransfer` from the pocket, through Blocky402.
6. **Removing a device.** Revoke the budget, sweep the pocket using the recovery allowance, and revoke the device's login (`RevokeDevice`, below).

Device login ([BMC-54](issues/BMC-54.md)) replaces `CREATOR_EVM_PRIVATE_KEY`. Device approvals are stored on the server, in a Neon `devices` table. This was decided on Dec 5 in the BMC-53/54/55 session.

1. `vault login` serves an approval page on `127.0.0.1`. It moves into `apps/web` once [BMC-43](issues/BMC-43.md)'s dashboard exists. The owner signs with MetaMask:

```
AuthorizeDevice { owner: address, device: address, expiresAt: uint256 }
domain: { name: "BuyMyChat", version: "1" }
```

2. The CLI sends `{ owner, device, expiresAt, signature, name }` to `POST /api/devices`. Only this EIP-712 signature counts as approval. The funding transaction doesn't.
   * `name` must be a normalized ENS name whose ETH address is the approving owner, or the API answers 403. Only people who control a name can register devices. This stays (Kunal, Dec 6): everyone gets a name during onboarding, in every client: their own `<label>.buymychat.eth`, claimed with one signature ([BMC-59](issues/BMC-59.md)). Its ETH address is the user's wallet, set then and locked, and that's where the user's sales are paid. Plain x402 agents that never onboard have no device, and pay per download.
   * A device keeps its first owner. A later approval for the same device address from a different owner gets 409.
   * A removed device gets 410. On a 410, `vault login` sets the old key file aside and stops, so the next login makes a new key. Any client that registers devices (the [BMC-43](issues/BMC-43.md) dashboard too) sends `name` and treats 410 as "make a new key".
   * There's no API to read devices (decided Dec 5, Kunal with Tyra). To check whether an approval is still good, re-send the same signed approval. It's idempotent for the same owner, and 410 or 409 mean the key is dead or taken.
3. After that, the device signs `Publish` and `ModelCall` itself. Those types don't change.
4. The API accepts a request in two cases:
   * the signer is the name's ENS ETH address, or
   * the signer is a registered device that hasn't expired or been revoked, and the owner who approved it is the name's ENS ETH address.
5. To revoke a device, the owner or the device signs `RevokeDevice { owner: address, device: address, signedAt: uint256 }`, in the same domain, and sends it to `POST /api/devices/revoke`. A revoked device key can never be registered again.

**Wallet choice:** MetaMask only for the hackathon. HashPack is skipped because no prize scores it. It can come later through Reown and `@hashgraph/hedera-wallet-connect`.

**Live on testnet (Dec 5).** Checked in PR [BMC-53, BMC-54, BMC-55, BMC-56: pocket wallets, device login, ParticleCS name governance, Agent Accounts](https://linear.app/buymychat/review/bmc-53-bmc-54-bmc-55-bmc-56-pocket-wallets-device-login-particlecs-6ec719d5f324): `vault login`, a pocket funded from MetaMask, the recovery allowance, an x402 payment through Blocky402, then `vault logout`, which returns the pocket's HBAR to the owner. A device publish was accepted, and revoked keys get 403. Migration `002_devices.sql` is applied to Neon. Merged to `main` as `f11d35a`, and `/api/devices` and `/api/devices/revoke` are live in production.

**Gotcha: funding from MetaMask.** Funding a pocket failed with "RPC endpoint returned HTTP client error". The Hashio relay answers HTTP 400 to any precheck failure, and MetaMask drops the reason. MetaMask's default fee (about 2× Hedera's fixed gas price) plus its padded gas limit pushed the up-front fee reserve above the wallet's 4.5 HBAR balance. The fix is to offer exactly `eth_gasPrice` with no tip, and the relay's `eth_estimateGas` as the gas limit. The login page does this now, and the wallet page in [BMC-43](issues/BMC-43.md) must do the same.

More details and gotchas are in [BMC-53](issues/BMC-53.md).

### 7.16 Clients: every flow from every client

Decided Dec 5 by Kunal. A user who only ever uses one client (the web app, the CLI or the MCP) can onboard, sell and buy end to end. All three call the same API (§7.4), and none gets private routes. Other teams' agents are a fourth client that calls the API directly with x402.

**Rules**

* **Every client is a device** (§7.15): its own key, its own pocket, approved once by the owner's MetaMask. The browser keeps its key in IndexedDB ([BMC-43](issues/BMC-43.md)).
* **MetaMask is needed only to** connect a device, top up a pocket or set its budget, claim a name, and write ENS records. Model calls, publishes and x402 payments are signed by the device, with no popups.
* **Raw transcripts never reach our server, from any client.** The CLI and MCP read them from disk. The web app reads the files the user picks, inside the browser ([BMC-58](issues/BMC-58.md)). Every client applies the redaction rules on the device and sends only rule-redacted text to `/api/model/*`.
* **Drafts stay on the device** until approved: SQLite for the CLI and MCP, IndexedDB in the browser. Only approved content leaves, through `POST /api/publish`.
* **Everyone onboards with an ENS name** (Kunal, Dec 6). Buyers and sellers share one onboarding in every client: connect MetaMask, claim their own `<label>.buymychat.eth` ([BMC-59](issues/BMC-59.md)), connect this device, top up. Claiming a name costs one signature, because our server registers it. Its ETH address is the user's wallet, set then and locked, and every sale pays the seller's name (Kunal, Dec 6). Own ENS names such as `alice.eth` aren't supported. Only plain x402 agents, which never onboard, buy without a name.
* **The CLI and MCP use the browser only for MetaMask steps,** through a local page on `127.0.0.1`, the way `vault login` works today.

**The flow, per client** (today's CLI names in brackets until [BMC-64](issues/BMC-64.md) renames them)

| Step | Web | CLI | MCP | API or chain |
| -- | -- | -- | -- | -- |
| 1. Onboard: get a name | wallet panel ([BMC-43](issues/BMC-43.md)) | `connect --claim <label>` ([BMC-64](issues/BMC-64.md)) | `connect({ claimLabel })` ([BMC-65](issues/BMC-65.md)) | `POST /api/names` ([BMC-59](issues/BMC-59.md)) |
| 2. Connect this device | wallet panel ([BMC-43](issues/BMC-43.md)) | `connect` (`vault login`, done) | `connect` ([BMC-65](issues/BMC-65.md)) | `POST /api/devices` (done) |
| 3. Top up the pocket | wallet panel ([BMC-43](issues/BMC-43.md)) | `topup` (`vault refill`, done) | `topup` ([BMC-65](issues/BMC-65.md)) | Hedera |
| 4. Import chats into a listing | `/sell` ([BMC-63](issues/BMC-63.md)) | `import --listing <label> --title <title>` (`vault ingest`, done) | `import` ([BMC-65](issues/BMC-65.md)) | none |
| 5. Redact and extract | in the browser ([BMC-58](issues/BMC-58.md), [BMC-63](issues/BMC-63.md)) | `import` | `import` | `/api/model/*` (done) |
| 6. Review | `/sell` ([BMC-63](issues/BMC-63.md)) | `review` (`vault review`, [BMC-57](issues/BMC-57.md), done) | `review_list`, `review_set` ([BMC-65](issues/BMC-65.md)) | none |
| 7. Project and members (optional) | members box in `/sell` ([BMC-63](issues/BMC-63.md)) | `project create`, `project members` ([BMC-64](issues/BMC-64.md)) | `project_create`, `project_members` ([BMC-65](issues/BMC-65.md)) | ENS records from the seller's wallet ([BMC-60](issues/BMC-60.md)) |
| 8. Publish and price | `/sell` ([BMC-63](issues/BMC-63.md), [BMC-60](issues/BMC-60.md)) | `publish <label> [--project <name>]`, `price` ([BMC-64](issues/BMC-64.md), [BMC-60](issues/BMC-60.md)) | `publish`, `price` ([BMC-65](issues/BMC-65.md)) | `POST /api/publish` (done), ENS records ([BMC-60](issues/BMC-60.md)) |
| 9. Sell Chats (optional) | "Also sell the full chat" in `/sell` ([BMC-63](issues/BMC-63.md), [BMC-67](issues/BMC-67.md)) | `chats export`, `chats approve` ([BMC-49](issues/BMC-49.md)) | the same steps as tools ([BMC-65](issues/BMC-65.md), [BMC-67](issues/BMC-67.md)) | one signed upload per chat ([BMC-49](issues/BMC-49.md)) |
| 10. My listings, sales, withdraw | `/sell` ([BMC-63](issues/BMC-63.md), [BMC-80](issues/BMC-80.md)) | `listings`, `sales`, `withdraw` ([BMC-64](issues/BMC-64.md), [BMC-80](issues/BMC-80.md)) | `my_listings`, `sales`, `withdraw` ([BMC-65](issues/BMC-65.md), [BMC-80](issues/BMC-80.md)) | `/api/listings?seller=`, `/api/sales` ([BMC-61](issues/BMC-61.md)), `POST /api/withdraw` ([BMC-80](issues/BMC-80.md)) |
| 11. Find | `/listings` ([BMC-22](issues/BMC-22.md)) | `search` ([BMC-64](issues/BMC-64.md)) | `search` ([BMC-23](issues/BMC-23.md)) | `/api/listings?q=` ([BMC-61](issues/BMC-61.md)) |
| 12. Preview | `/l/<name>` ([BMC-39](issues/BMC-39.md)) | `preview` ([BMC-64](issues/BMC-64.md)) | `preview` ([BMC-23](issues/BMC-23.md)) | `/api/l/<name>/preview` (done) |
| 13. Ask or buy | `/l/<name>`, and the broker box on `/listings` ([BMC-43](issues/BMC-43.md), [BMC-22](issues/BMC-22.md)) | `ask`, `buy <listing> pack\|chats` ([BMC-64](issues/BMC-64.md)) | `ask`, `buy` ([BMC-23](issues/BMC-23.md)) | `/api/l/<name>/ask`, `/pack` and `/chats` ([BMC-48](issues/BMC-48.md), [BMC-49](issues/BMC-49.md)), `/api/broker/ask` ([BMC-15](issues/BMC-15.md)) |
| 14. Purchases and download again | wallet panel ([BMC-43](issues/BMC-43.md)) | `purchases`, `download` ([BMC-64](issues/BMC-64.md)) | `purchases` ([BMC-23](issues/BMC-23.md)) | purchases per wallet ([BMC-76](issues/BMC-76.md)) |

The next two paragraphs describe today's code. [BMC-64](issues/BMC-64.md) renames the flags to `import --listing <label> --title <title>` and `publish <label> [--project <name>]`, and [BMC-79](issues/BMC-79.md) renames the top node's type from `feature` to `listing`. The web import is [BMC-63](issues/BMC-63.md) ([BMC-62](issues/BMC-62.md) was merged into it).

CLI review ([BMC-57](issues/BMC-57.md), PR [BMC-57: vault review: approve or reject graph nodes from the terminal](https://linear.app/buymychat/review/bmc-57-vault-review-approve-or-reject-graph-nodes-from-the-terminal-15e99eb5d4eb), open): `vault review [featureId] [--reject <id>]... [--approve-all]`. The logic lives in `packages/vault/src/review.ts` and is exported for the MCP's `review_list` and `review_set` ([BMC-65](issues/BMC-65.md)): `listFeatureReviews`, `proposedNodes`, `setReviewStatus`, `approveAll`, `leakFindings` and `rejectNodes(db, featureId, ids)`. `rejectNodes` checks every ID first, then writes them all in one transaction. List rows carry `synthetic`. Merged Dec 5 as `7c015fc`. **A feature's own** `feature` **node must be approved before it can be published,** because the store takes the listing title from it. `vault publish` refuses otherwise, and every client's review step (web and MCP too) must approve it.

Creating a feature ([BMC-69](issues/BMC-69.md), Kunal's pick on Dec 5): `vault ingest --feature-id <id> --feature-title "<title>"` creates the feature node if it's missing. The node is proposed, with an empty body, and `synthetic` comes from the session. It's created inside `ingestSessionToDb`'s transaction. It never renames an existing node. Without `--feature-title`, a missing feature still fails before any model call. The MCP's `ingest` ([BMC-65](issues/BMC-65.md)) uses the same option, `ExtractOptions.featureTitle`, and the web upload ([BMC-62](issues/BMC-62.md)) creates the feature the same way, from the listing title the creator types. Automatic grouping (`vault cluster`, [BMC-13](issues/BMC-13.md), PR [Team-Managed/buymychat#4](https://github.com/Team-Managed/buymychat/pull/4)) can come later. This unblocks [BMC-24](issues/BMC-24.md).

Chats (§7.14) work in every client too (Kunal, Dec 5). Making a chat sellable runs the same pipeline on the device: the allow list, the caps, the full model review and the leak scan, then the seller's sign-off on the sha256. Each approved chat goes up in its own signed request, and buyers buy them at `GET /api/l/<name>/chats`. The CLI does this in [BMC-49](issues/BMC-49.md), and the web and MCP in [BMC-67](issues/BMC-67.md).

## 8. Open questions

| Question | Where it gets answered | Answer |
| -- | -- | -- |
| Which token Blocky402 settles on Hedera testnet, and the facilitator URL | [BMC-11](issues/BMC-11.md) | `X402_FACILITATOR_URL=https://api.testnet.blocky402.com`; network `hedera:testnet`; live-settled HBAR (`0.0.0`, 8 decimals / tinybars; requires explicit `AssetAmount` price + `x402Client.setSpendControls({ allowedAssets })`); `@x402/hedera` default asset is USDC (`0.0.429274`, 6 decimals, requires HTS token association); fee payer is Blocky402 (`0.0.7162784`); buyer uses ECDSA keys (`@x402/hono` server + `@x402/fetch` client) |
| Which ENSv2 features work on Sepolia (subnames, Enhanced Access Control) | [BMC-18](issues/BMC-18.md) | — |
| Exact ENSIP-26 keys | [BMC-18](issues/BMC-18.md) | — |
| How to list subnames for discovery | [BMC-18](issues/BMC-18.md), [BMC-15](issues/BMC-15.md) | Decided Dec 5 (open market): the store indexes projects and listings, and every value is resolved live from ENS (§6, §7.8) |
| ERC-8004 on Hedera testnet, or HCS-14 instead | [BMC-29](issues/BMC-29.md) | — |
| Team roles | [BMC-7](issues/BMC-7.md) | — |
| Third sponsor SDK | [BMC-28](issues/BMC-28.md) | Decided Dec 5: ParticleCS ([BMC-55](issues/BMC-55.md)). A Bloxchain governed account on Sepolia holds a demo name's records through its resolver. The name's token stays with the admin key |
| Where marketplace data lives, and where the API runs | [BMC-47](issues/BMC-47.md), [BMC-48](issues/BMC-48.md) | Decided Dec 4: Neon Postgres holds published content. One Next.js app on Vercel serves the pages and the public API under `/api` |
| Who signs royalty transfers now that selling is hosted | [BMC-30](issues/BMC-30.md) | Dropped Dec 5 (Kunal): no forks or royalties. Forking is voluntary and can't be detected, so royalties would only reach creators whose buyers choose to share (§7.9) |
| Which web pages we build | [BMC-22](issues/BMC-22.md), [BMC-39](issues/BMC-39.md), [BMC-43](issues/BMC-43.md), [BMC-63](issues/BMC-63.md) | Decided Dec 5 (Kunal with Tyra): landing, listings (plus each listing's own page) and sell. Market, project, agent, buy, wallet, start and upload pages are dropped or folded in (§7.12) |
| Rules for uploading turns (training-data sales) | [BMC-50](issues/BMC-50.md) (decision), [BMC-49](issues/BMC-49.md) (code) | Decided Dec 5: turns leave the laptop only as approved trajectories, under the rules in §4 rule 10 and §7.14. Accepted risk: model providers' terms on training with their outputs, handled by the licence |
| Who may publish into a project | [BMC-47](issues/BMC-47.md) | Decided Dec 5, changed Dec 6 (Kunal): only the sellers listed in the project's `eth.buymychat.members`, owners included. The project name must exist on ENS. A project can have several owners through ENS roles or a shared account. The signer must match the seller name's ETH address record (§6) |
| Which wallet buyers and creators use | [BMC-53](issues/BMC-53.md), [BMC-54](issues/BMC-54.md) | Decided Dec 5: MetaMask only, with a pocket per device and owner allowances (§7.15). HashPack later, through Reown |
| Can every flow run from every client? | [BMC-57](issues/BMC-57.md) to [BMC-66](issues/BMC-66.md) | Decided Dec 5 (Kunal): yes. Web, CLI and MCP each do onboarding, selling and buying end to end, and the web app gets chat upload. Raw chats stay on the device in every client (§7.16) |
| What replaces the pockets | [BMC-56](issues/BMC-56.md) | Later: Hedera Agent Accounts. Blocky402 testnet already lists `transferExecutor` executors. The access request goes out by email and in the ETHGlobal Hedera partner Discord channel once Kunal approves the drafts |
| Answers, synthesis and Panel model (OpenAI) | [BMC-15](issues/BMC-15.md) and the knowledge agent issue | Knowledge-agent answers decided Dec 5 ([BMC-48](issues/BMC-48.md)): `gpt-6-luna`, constant `ANSWER_MODEL`. Broker synthesis decided Dec 5 ([BMC-15](issues/BMC-15.md)): also `gpt-6-luna`. The Panel's model is still open ([BMC-31](issues/BMC-31.md)) |
| Do buyers need an ENS name? | §7.15, §7.16 | Decided Dec 6 (Kunal): everyone onboards with one, in every client. A free `<label>.buymychat.eth` costs one signature ([BMC-59](issues/BMC-59.md)). Only plain x402 agents buy without one |
| Can users bring their own ENS name, and where are sales paid? | §6, §7.8 | Decided Dec 6, 02:00 (Kunal): every user has their own `<label>.buymychat.eth`, and own names are dropped. Its ETH address is the user's wallet, set at onboarding and locked, and every sale pays the seller's name. The per-listing payout record and shared team payouts go |
| Where may we talk about revenue? | [BMC-34](issues/BMC-34.md), [BMC-35](issues/BMC-35.md), [BMC-36](issues/BMC-36.md), [BMC-68](issues/BMC-68.md) | Decided Dec 6 (Kunal): only in the README's economic model, the video and the submission, with our own test buys labeled as ours. No revenue numbers in the UI |
| What waits until after submission? | the work plan | Decided Dec 6 (Kunal): nothing. The codebase freezes when we submit, so the demo freezes at 13:00, everything else merges by 17:00, and we submit at 18:00 |
| The "Plan fixes" review findings | this doc | Decided Dec 6 (Kunal), all accepted: one signed upload per chat, the `ask_price` switch order, project tags from our store, labels and project names can't collide, a Pack is third-party notes, rename by meaning, local databases migrate on open, withdrawn content is gone, the Codex folder filter, fixed migration numbers, and the fork leftovers removed (§6, §7, §9) |

## 9. Names and glossary (decided Dec 5, updated Dec 6)

**Rule (Kunal, Dec 5):** one word for each thing, and each word means only one thing. The same word is used on the website, in the CLI, in the MCP, in the API, in ENS, in the database and in code.

**Status:** [BMC-49](issues/BMC-49.md)'s rename pass (Kunal and Tyra) renames the code that's already merged. Until it merges, existing code and some sections above still use the old names in the right-hand column. Write all new code, copy and docs with the new names.

| Name | Meaning | Old names that go away |
| -- | -- | -- |
| **seller** | Someone who sells chats. Has their own `<label>.buymychat.eth`, like everyone who onboards, and is paid at its address | creator; `owner` when it means seller |
| **buyer** | A person or an agent who buys. Buyers who onboard have an ENS name; plain x402 agents don't | — |
| **wallet** | A person's MetaMask account. Its address is locked into their `<label>.buymychat.eth`; it approves their devices and receives their sales | "owner wallet". **owner** keeps one exact meaning: a wallet that controls an ENS name or a device. A project can have several owners (§6) |
| **device** | One install that acts for a wallet: a browser, the CLI or the MCP. It has its own key, approved once by the wallet, so it can sign model calls and publishes and pay without a MetaMask popup (§7.15). Kunal confirmed on Dec 5 that devices stay | — |
| **pocket** | A device's small Hedera account that pays for its purchases | — |
| **connect** / **disconnect** | Approve a device with your wallet / remove it | login, logout, "approve this browser", "set up buying" |
| **onboard** | The first-time steps everyone does, in any client: connect MetaMask, get a name, connect this device, top up (§7.16) | sign up, "Prepare to sell", set up |
| **session** | One run of a client: an MCP or CLI process, or one browser tab. Used only for the spend cap `BUYMYCHAT_MAX_SPEND`. Never a chat | — |
| **top up** | Move HBAR from the wallet into a pocket | fund, refill, "add HBAR" |
| **chat** | One coding-agent session: Claude Code, Codex, Antigravity and others. It belongs to the seller who had it. Its id is a hash of the source agent plus the session id read inside the file, never the file name ([BMC-49](issues/BMC-49.md)), and changed content is a new version of the same chat | session, transcript, conversation, trajectory |
| **import** | Read chats, redact them on the device and extract nodes into a listing, which stays a draft until it's published | ingest, upload, "bring a session in" |
| **redact** | Remove private details | — |
| **node** | One thing extracted from chats: a decision, dead end, fix, problem, file, library or commit. Each node belongs to exactly one listing | point, item |
| **feature** | Plain English only, never an element (Kunal, Dec 6): "this listing covers one feature". The listing is the element | `feature`, `featureId`, `--feature-id`, `--feature-title`, node type `feature` (see the rename map) |
| **review** | Approve or reject nodes, and approve chats for sale | — |
| **listing** | One thing for sale, with its own ENS name `<label>.<seller>`. Its scope is the seller's choice: one feature, one fix, or a whole small project. Its label is its id from the first import, and it's a **draft** until it's published | knowledge agent; feature; dataset listing |
| **project** | One codebase's group of listings: an ENS name with one or more owners and a list of members (§6). Optional for a listing | — |
| **member** | A seller allowed to publish listings into a project, listed in its `eth.buymychat.members`. Owners who sell add themselves. Being an owner or a member pays nothing by itself: each listing pays its own seller | teammate (as a role) |
| **publish** | Upload a listing's approved nodes (and approved chats), then write its ENS records | — |
| **withdraw** | Take a published listing, or one of its chats, off sale ([BMC-80](issues/BMC-80.md)) | unpublish, delete |
| **Ask** | Product: one question, answered from a listing's nodes, with citations. The broker's purchases are Asks too | answer, slice |
| **Pack** | Product: all of a listing's nodes in one Markdown file plus JSON | feature pack |
| **Chats** | Product: the redacted full chats behind a listing (§7.14) | training data, dataset, trajectory, full chat |
| **Broker** | Our agent that asks across all listings and merges the answers | — |
| **purchases** / **sales** | A buyer's history / a seller's history | "buy history" |
| **Listings**, **Sell**, **Wallet** | The two pages besides the landing page, and the panel (§7.12) | market, cloud store, store |
| `buymychat` | The CLI command | `vault` |

**How they relate** (Kunal, Dec 6). Example: Kunal's project `buymychat.kunal.buymychat.eth` is the BuyMyChat codebase, and its members are kunal and tyra. His listing `x402-hedera-blocky402.kunal.buymychat.eth` covers one feature, "x402 payments on Hedera through Blocky402". He imported 3 of his chats into it, and importing them extracted its nodes (231 approved today): decisions, dead ends, fixes and more. Each node quotes the chat messages it came from. Each of our other features becomes its own listing in the same project. A small project built in one chat can be a single listing.

| Relation | Type |
| -- | -- |
| Seller → listings | one to many |
| Listing → project | zero or one. When it's set, the seller must be a member |
| Project → listings | one to many, from its members |
| Project ↔ owners, project ↔ members | many to many |
| Seller → chats | one to many: a chat belongs to the person who had it |
| Listing ↔ chats | many to many, through the nodes each listing holds |
| Listing → nodes | one to many: each node belongs to exactly one listing |
| Node ↔ chat messages | many to many, through `provenance`: each node quotes where it came from |
| Listing → products | up to three: Ask and Pack come from its nodes, Chats from its chats |
| Wallet → devices → pocket | one to many, then one to one. A purchase belongs to the wallet (§7.4) |

**One seller per listing.** A listing has one seller and one payout account. When two teammates worked on one feature, each publishes their own listing into the same project, or one publishes it with a shared team payout account.

**Also today** ([BMC-79](issues/BMC-79.md); Kunal, Dec 6: nothing waits until after submission):

* Import a chat once and extract it once, then move each node to the listing it belongs to during review. Today, importing a chat into a second listing reads it again and duplicates its nodes.
* Storage and the signed publish message use the listing's label instead of `feature_id`, and the top node's type becomes `listing`.
* Import saves its progress per chunk and resumes where it stopped, and importing a chat again reads only its new messages (by message id). That also covers a resumed chat that repeats earlier messages.
* The publish caps go up (proposed: 100 listings per seller, 2,000 in the store), so sellers can make many small listings.

**Cases the model leaves room for, not built:**

* listings with several sellers and split payouts
* companies selling under their own name from a multisig, which needs ERC-1271 signature checks
* buying per chat, so a buyer of two listings never pays twice for a chat they share
* a general node type for work that isn't code
* linking continued chats with the existing `CONTINUES` edge
* purchases that follow a buyer who switches wallets

**Rename map** ([BMC-49](issues/BMC-49.md)'s rename pass):

| Layer | Old | New |
| -- | -- | -- |
| Database | table `features` | `listings` |
| Database | table `transcripts`, keyed `(owner, session_hash)` | `chats`, keyed `(seller, chat_hash)`, plus the link table `listing_chats (listing, chat_hash)` |
| CLI ([BMC-64](issues/BMC-64.md)) | `ingest --feature-id <id> --feature-title <title>`, and `publish <featureId> --listing <name>` | `import --listing <label> --title <title>`, and `publish <label> [--project <name>]` |
| ENS ([BMC-60](issues/BMC-60.md)) | `eth.buymychat.feature`, which repeats the label | new code doesn't write it; the reader drops it in [BMC-79](issues/BMC-79.md) |
| [BMC-79](issues/BMC-79.md) (today) | `feature_id` columns, `featureId` in the signed publish message, node type `feature`, the Pack's `feature` key; and the signed messages' wire fields, which [BMC-49](issues/BMC-49.md) leaves alone: `owner` in `Publish` and `ModelCall`, and `owner` and `provenance[].sessionHash` in the publish body | the listing's label; node type `listing`; `listing`; `seller`; `chatHash` (`AuthorizeDevice` keeps `owner`) |
| Database | column `session_hash` | `chat_hash` |
| Database | column `owner` on listings, nodes, edges, provenance and chats | `seller`. `devices.owner` stays: it's the wallet |
| Database | sale kind `dataset` | `chats` |
| Database | node type `session` | `chat` |
| API | `?owner=` on `/api/listings` and `/api/sales` | `?seller=` |
| API | broker `maxSlices` | `maxAsks` |
| API | planned `/api/datasets`, `/api/d/...` | `/api/l/<name>/chats` (§7.14) |
| ENS ([BMC-60](issues/BMC-60.md)) | `eth.buymychat.hedera_account` on each listing | the seller name's ETH address |
| ENS | `eth.buymychat.price` | `eth.buymychat.ask_price`, plus the new `eth.buymychat.chats_price` |
| CLI ([BMC-64](issues/BMC-64.md)) | `vault` | `buymychat` |
| CLI ([BMC-64](issues/BMC-64.md)) | `ingest`, `login`, `logout`, `refill`, `device`, `trajectory export`, `trajectory approve` | `import`, `connect`, `disconnect`, `topup`, `status`, `chats export`, `chats approve` |
| MCP ([BMC-23](issues/BMC-23.md), [BMC-65](issues/BMC-65.md)) | `login`, `ingest`, `buy_pack` | `connect`, `import`, `buy({ listing, product: "pack" or "chats" })` |
| Code | `creator*` | `seller*` |
| Code | our own `session*`, `transcript*`, `conversation*` | `chat*` |
| Code | `trajectory*` (including `trajectory.ts`) | `chats*` |
| Code | `slice*` | `ask*` |
| Code | `ingest*` | `import*` (as in `importChats`; `import` alone is a JavaScript keyword) |
| Formats | `buymychat-trajectory-v1`, licence `buymychat-dataset-v1` | `buymychat-chats-v1` for both |
| Local files | `data/trajectories/`, `data/trajectory-approvals.json` | `data/chats/`, `data/chat-approvals.json` |
| UI copy | "Cloud store", "Prepare to sell", "Bring a session in", "Choose a transcript", "Creator ENS name", "Add HBAR", "Set up buying" | Listings, Sell, Import chats, Your ENS name, Top up, Connect |
| Chat id ([BMC-49](issues/BMC-49.md)) | `sha256(session id)`, with the id taken from the file name | a hash of the source agent plus the session id read inside the file |
| Fork leftovers ([BMC-49](issues/BMC-49.md)) | node type `pack`, edge `DERIVED_FROM`, `parent` in the Pack, `LISTING_KEYS.parent` | removed |
| Env ([BMC-49](issues/BMC-49.md)) | `CREATOR_ENS_NAME` | `SELLER_ENS_NAME` |

**Kept on purpose:**

* **The package** `@buymychat/vault` (folder `packages/vault`, browser entry `@buymychat/vault/core`). It's the seller-side library that imports, redacts, extracts, reviews and publishes chats, for the web app, the CLI and the MCP. "vault" appears only as this package name. Users never see it, and nobody renames it.
* **Each coding agent's own file fields,** such as Claude Code's `sessionId`. Only that agent's source adapter reads them (below).
* **Standard ENS keys:** `description`, `url`, `agent-context`, `agent-endpoint[...]`.
* `owner` **in the signed** `AuthorizeDevice` **message and in** `devices`**.** It means the wallet, and renaming it would break every device already approved.
* **Hedera:** both HCS topics were still empty when checked on Dec 5, so nothing on Hedera carries an old name.

**Pluggable coding agents (Kunal, Dec 5).** BuyMyChat takes chats from any coding agent: Claude Code, Codex, Antigravity and others. Each agent gets a **source adapter** that reads its files and returns our chat and turn shapes (§7.2), and sets its tool allow list for Chats (§7.14). Only the adapter knows that agent's field names. Discovery reads this repo's Claude Code folder plus those of its git worktrees and subfolders, never another repo's, and the Codex adapter keeps only chats whose working folder is one of them ([BMC-78](issues/BMC-78.md)). Everything else, from the API and ENS to the UI, uses only the names above. The CLI's `--source claude-code|local-agent` option is the start of this, and [BMC-78](issues/BMC-78.md) builds the adapters (Claude Code, Antigravity, Codex). Delivery is pluggable too: a Pack installs in the format each supported agent reads ([BMC-77](issues/BMC-77.md)).

**Other terms:**

| Term | Meaning |
| -- | -- |
| Review Panel | Several persona agents critiquing a spec in parallel. Demo personas are synthetic |
| Synthetic | Dummy data. Always labeled |
| x402 | HTTP 402 payment protocol. Blocky402 is the Hedera facilitator |
| HCS | Hedera Consensus Service, our append-only ledger |
| HashScan | Hedera block explorer |
| ENSIP-25/26/28/31 | Registry verification, agent text records, name-owned accounts, payment preferences |

## 10. Links

* Prizes: [https://ethglobal.com/events/agenticmarkets/prizes](<https://ethglobal.com/events/agenticmarkets/prizes>)
* Hedera docs: [https://docs.hedera.com/](<https://docs.hedera.com/>)
* Hedera Agent Kit: [https://github.com/hashgraph/hedera-agent-kit-js](<https://github.com/hashgraph/hedera-agent-kit-js>)
* Hedera skills: [https://github.com/hedera-dev/hedera-skills](<https://github.com/hedera-dev/hedera-skills>)
* Scaffold HBAR: [https://docs.hedera.com/solutions/tools/scaffold-hbar](<https://docs.hedera.com/solutions/tools/scaffold-hbar>)
* Blocky402: [https://blocky402.com/](<https://blocky402.com/>)
* ENSv2: [https://docs.ens.domains/ensv2/overview](<https://docs.ens.domains/ensv2/overview>)
* ENSIP-25: [https://docs.ens.domains/ensip/25](<https://docs.ens.domains/ensip/25>)
* ENSIP-26: [https://docs.ens.domains/ensip/26](<https://docs.ens.domains/ensip/26>)
* ENSIP-28: [https://docs.ens.domains/ensip/28](<https://docs.ens.domains/ensip/28>)
* ENSIP-31: [https://docs.ens.domains/ensip/31](<https://docs.ens.domains/ensip/31>)
* ENS CLI: [https://github.com/ensdomains/ens-cli](<https://github.com/ensdomains/ens-cli>)
* Building with AI on ENS: [https://docs.ens.domains/building-with-ai/](<https://docs.ens.domains/building-with-ai/>)
* References: [https://datavendor.ai/](<https://datavendor.ai/>) and [https://www.andes.no/en/kernal-product](<https://www.andes.no/en/kernal-product>)
