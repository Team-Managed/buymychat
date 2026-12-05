# BuyMyChat: notes for coding agents

Before starting any task, read these in order:

1. The Linear project document **"Agent context: read this before starting any BMC issue"**: https://linear.app/buymychat/document/agent-context-read-this-before-starting-any-bmc-issue-9dc480462cf3. It holds the rules, schedule, shared contracts (graph schema, agent APIs, MCP tools, HCS message formats, ENS record keys), decisions and glossary.
2. The Linear issue you're working on (team `BMC`), including its **Agent notes** section.
3. `docs/PLAN.md` for the design reasoning.

## Linear

- Workspace BuyMyChat, team `BMC`, project "BuyMyChat: Agentic Markets". There's one milestone per day.
- `.mcp.json` adds the Linear MCP server as `linear-buymychat`. Each person signs in once with `/mcp`.
- When you start an issue, assign yourself and move it to In Progress. Comment findings and decisions as you go. When you open the PR, comment what changed, with links, and move the issue to In Review. It stays there while the PR is open. Move it to Done only after the PR is merged to `main`. If the issue has no PR, comment what was done, with links, and move it straight to Done.
- New work gets a new `BMC` issue in the right milestone with a role label (Graph, Money, Face). Don't widen the current issue.
- Shared contracts change in the Agent context document first, with a comment on each affected issue.

## Rules

- **Our own listings come only from this project's chats.** BuyMyChat is an open market where any seller may sell chats from work they own, but our agents read chats only from this repo, its git worktrees and its subfolders, never from another repo. Dummy data must carry `synthetic: true`, and that label must show everywhere.
- Start Claude Code from the repo root or one of its git worktrees, so import can find this project's chats.
- Never commit `.env`, keys or `data/`. Never paste a private key into Linear, a PR or a log.
- Kunal's agents ask before every commit, push, PR or merge. Tyra's agents do the same unless Tyra says otherwise.
- Branch from the issue's Linear branch name (`kunal/bmc-10-...`), and start PR titles with the issue ID (`BMC-10: ...`).
- Never fund or pay anyone to buy from us.
- Revenue wording goes only in the README's economic model, the demo video and the submission, with our own test buys labeled as ours. Never present them as outside revenue. The product UI shows sales counts and HashScan links, not revenue.
- Claim token or time savings only if they were measured (BMC-32).
- Note where and how AI tools were used, by file or section, for the README. This is an ETHGlobal rule.

## Commits and PRs (ETHGlobal rules)

ETHGlobal can disqualify a project whose history shows large single commits or missing history. Every agent, whoever runs it, follows these rules:

- Follow the issue's **Commit plan** in Linear: one small, logical step per commit, and each commit should build on its own. Push after each commit.
- Never commit a finished feature in one go.
- Commit messages look like `BMC-<n>: <what changed>`. If an AI tool helped, name it in a trailer. Claude Code adds `Co-Authored-By` itself; Codex and other tools add `AI-Assisted: <tool>`.
- Generated code (create-next-app, shadcn components and similar) goes in its own commit, marked `(generated)`.
- Use one branch and one PR per issue. Fill in `.github/pull_request_template.md`, including the AI usage section.
- Merge with a merge commit. **Never squash**, because squashing collapses the history into one big commit.
- A person checks every PR before it's merged.
- No commits after Sun Dec 6, 10:30 pm IST until prizes are paid.
- **Sun Dec 6 (IST):** what the demo video shows freezes at 13:00, everything else merges by 17:00, and we submit at 18:00. Nothing happens after submission. A cut item simply doesn't ship, so never write "later" or "after submission".

Specs, prompts and planning artifacts belong in the repo (`docs/specs/`, BMC-45).

## Names

We use one word for each thing, the same in the UI, CLI, MCP, API, ENS, database and code (decided Dec 5). The full list, how the things relate, and the old-to-new map are in the Agent context doc, section 9. The core words are seller, buyer, wallet, device, pocket, chat, node, listing, project and member, and the three products Ask, Pack and Chats. Code merged before Dec 5 still uses some old names until BMC-49's rename pass lands. Write new code, copy and docs with the new names. Where a command or route still has its old name in today's code, write the new name and mark today's ("`vault ingest` today, `buymychat import` from BMC-64").

- **Listing:** the unit for sale. Its scope is the seller's choice: one feature, one fix or a whole small project. Its label is its id from the first import, it's a draft until published, and its ENS name is `<label>.<seller>`. "Feature" is plain English only, never an element, and new code doesn't write `eth.buymychat.feature`.
- **Project:** optional for a listing. If a listing names a project, its seller must be a member, listed in the project's `eth.buymychat.members`. Owners are no exception: they add themselves.
- **Chat id:** a hash of the source agent plus that agent's own session id, read from inside the file (Claude Code writes `sessionId` on every line), never from the file name (BMC-49).
- **Kept on purpose:** the package `@buymychat/vault` (folder `packages/vault`, browser entry `@buymychat/vault/core`). It's the seller-side library that imports, redacts, extracts, reviews and publishes chats. "vault" is only a package name. The CLI command becomes `buymychat` in BMC-64; until then it's still `vault`, and after that `vault` stays as an alias.
- **Any coding agent:** chats come from Claude Code, Codex, Antigravity and others through one source adapter per agent. Only the adapter uses that agent's own field names (such as Claude Code's `sessionId`).

## Repo

| Path | What's in it |
| --- | --- |
| `packages/vault` | Chat import, redaction, graph extraction and publish (`vault publish` today, `buymychat publish` from BMC-64; working graph in `data/graph.sqlite`, gitignored) |
| `packages/agents` | Paid listing routes, broker, x402, Hedera, HCS ledgers, ENS helpers, the server-only Neon store (`import "server-only"`), hosted model calls |
| `packages/wallet` | Device keys, pockets, x402 payments and the local page `vault login` serves (`buymychat connect` from BMC-64); `@buymychat/wallet/browser` is the web app's entry (BMC-58) |
| `packages/governed` | ParticleCS demo: a Bloxchain account governs a name's ENS records (scripts only, BMC-55) |
| `packages/mcp` | The `buymychat-mcp` server (npm): buyer tools and `connect` (BMC-23); seller tools (BMC-65) |
| `apps/web` | Next.js on Vercel: three pages (landing `/`, listings `/listings` with each listing's page `/l/<name>`, and sell `/sell`) and a wallet panel (BMC-22, BMC-39, BMC-43, BMC-63), plus the public API under `/api`. Selling runs in the seller's browser. Only `/kit` and `/kit/browser-check` are local |

The published copy of each listing lives in Neon Postgres, and only `POST /api/publish` writes it. No database credentials ever go on a seller's laptop. Since BMC-47, sellers don't need an OpenAI key either; team members may still set one locally for development.

Every flow (onboarding, selling and buying, Chats included) must work from every client: web, CLI and MCP (being built in BMC-43 and BMC-57 to BMC-67). Raw chats never reach our server from any of them. Buyers and sellers onboard the same way: connect MetaMask, claim their own `<label>.buymychat.eth` (BMC-59), connect this device, then top up. The name's ETH address is set to their wallet and locked, and every sale pays that address. Only agents that pay x402 directly skip onboarding; they buy without a name and pay per download. The per-client table is in the Agent context doc, section 7.16.

Requires Node 22 or later and pnpm. Run `pnpm install`, copy `.env.example` to `.env`, and fill it in locally. Each package adds its own `tsconfig.json` (extending `../../tsconfig.base.json`) and its `typecheck` and `test` scripts. Tests use `node:test`.
