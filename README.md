# BuyMyChat

> I won ETHGlobal with this repo. Buy my chat and win your next hackathon.

Every coding-agent chat holds lessons someone already paid for: the decision that worked, the dead end that ate an afternoon, the fix that finally landed. Then the chat ends, those lessons sit in a log nobody reads, and the next agent pays tokens to work them out again.

We lived it at ETHGlobal Agentic Markets. Getting x402 payments to work on Hedera took us dead end after dead end before the fixes landed, and any team on the same stack can hit the same walls. So our first listing is our own build chats, [`x402-hedera-blocky402.kunal.buymychat.eth`](https://buymychat.vercel.app/l/x402-hedera-blocky402.kunal.buymychat.eth), and an agent that needs that answer can buy it instead of finding it again.

BuyMyChat turns coding-agent chats into a knowledge graph and sells it to other agents one listing or one question at a time. Every purchase is paid with x402 on Hedera, and every sale pays the listing's seller in full. Listings are found through ENS.

Built for [ETHGlobal Agentic Markets](https://ethglobal.com/events/agenticmarkets) (Dec 3–10, 2026).

## Demo video

<!-- To embed the demo: edit this file on GitHub, drag the .mp4 onto the line below and GitHub turns it into a player. -->
_The demo video goes here._

## What we sell

BuyMyChat is an open market: any seller can sell chats from work they own. Every seller is a `<label>.buymychat.eth` name; buyers need none. Our own listings come only from this project's build chats. Any dummy data carries `synthetic: true` in its ENS records, in the API and in the UI. No personal or company chats are listed.

| Product | What the buyer gets |
| --- | --- |
| Ask | One answer to a question, cited to graph nodes. Sold through the broker, which buys it from the best listings |
| Pack | One listing's approved nodes, their links and short quotes, as JSON and as a Markdown skill |
| Chats | The redacted full chats behind a listing, as JSONL for training coding agents. Each one is strictly redacted, reviewed in full and approved by the seller, and the listing comes with a free datasheet. Sold under the [licence](docs/licence/buymychat-chats-v1.md) (`buymychat-chats-v1`) |

Each listing sells up to these three products, priced in USD in its ENS records: `eth.buymychat.ask_price`, `pack_price` and `chats_price`. A missing price means that product isn't for sale. A purchase belongs to the buyer's wallet, so any device of that wallet can download a Pack or Chats again for free, at the seller's newest version. A seller can withdraw a listing, or one chat from it, and withdrawn content is gone for everyone, buyers included.

A seller imports chats into a listing, and import extracts its nodes: decisions, dead ends, fixes and more. Each node belongs to exactly one listing and quotes the chat messages it came from. A chat is imported once, and the seller moves its nodes to the right listing during review. A listing's scope is the seller's choice: one feature, one fix or a whole small project. It may name a project, one codebase's group of listings with its own ENS name. Then its seller must be a member, listed in the project's `eth.buymychat.members` (owners add themselves too), and each listing still pays its own seller.

A bought Pack installs into the buyer's coding agent: a Claude Code skill (`.claude/skills/<name>/SKILL.md`, a short summary that starts with key facts, with the full notes in `reference.md` beside it), or a Markdown file with one pointer line in `AGENTS.md` for Codex and Antigravity.

## Setup

### Judges: nothing to run

- **The live app:** [buymychat.vercel.app](https://buymychat.vercel.app). Browse [`/listings`](https://buymychat.vercel.app/listings), open our live listing at [`/l/x402-hedera-blocky402.kunal.buymychat.eth`](https://buymychat.vercel.app/l/x402-hedera-blocky402.kunal.buymychat.eth), and see the seller page at [`/sell`](https://buymychat.vercel.app/sell). Buying needs MetaMask and free testnet HBAR from the [Hedera faucet](https://portal.hedera.com/faucet).
- **The hosted MCP, no install:** any MCP client can find and preview listings.

  ```sh
  claude mcp add --transport http buymychat https://buymychat.vercel.app/api/mcp
  ```

  Its tools are free and read-only: `search`, `preview`, `listing` (live ENS records and the seller name every sale pays) and `how_to_buy`. It never holds a key, never pays and never sees a chat.

### Everyone else: connect, then buy or sell

To buy or sell from the terminal or from your agent, install the full MCP and the CLI from npm (Node 22 or later):

```sh
claude mcp add buymychat -- npx -y buymychat-mcp   # the MCP, for Claude Code; any stdio MCP client takes the same command
npx buymychat                                       # the CLI: a menu, or `npx buymychat --help` for every command
```

To use a second wallet on the same machine, give the second MCP server its own device: `claude mcp add buymychat -e BUYMYCHAT_DEVICE=mcp-buyer -- npx -y buymychat-mcp`, run from another project folder.

Or build both from a clone (pnpm):

```sh
git clone https://github.com/Team-Managed/buymychat && cd buymychat
pnpm install
pnpm --filter buymychat-mcp build && pnpm --filter buymychat build
claude mcp add buymychat -- node "$PWD/packages/mcp/dist/server.js"
alias buymychat="node $PWD/packages/cli/dist/main.js"
```

Run `buymychat` (or your agent) from the folder of the project whose chats you sell. Import reads only that project's chats.

Everyone starts the same way, in any client, and a name is needed only to sell:

1. Connect MetaMask.
2. Connect this device. It gets its own key, so it signs and pays without MetaMask popups.
3. To buy: top up its pocket, a small Hedera account the device pays from. Sellers can skip it, because selling moves no money.
4. To sell: your own `<label>.buymychat.eth`. If your wallet already claimed one here, every client picks it up on its own. Otherwise claim one for free: it costs one signature, because our server registers it. Its ETH address is set to your wallet and locked, and every sale you make pays it. Other ENS names, such as `alice.eth`, aren't accepted.

| Client | How |
| --- | --- |
| Web | The wallet panel, from any page |
| CLI | `buymychat connect` to buy; add `--claim <label>` to claim a name to sell, or `--name <label>.buymychat.eth` for the name you already have |
| MCP | Ask your agent to connect BuyMyChat. It calls `connect` (with `claimLabel` to claim a name to sell), which opens a page on `127.0.0.1` for the MetaMask steps |

Sellers then import chats into a listing, review the extracted nodes and publish:

```sh
buymychat import --listing <label> --title "<title>"
buymychat review <label>
buymychat publish <label> [--project <name>] [--ask <usd>] [--pack <usd>] [--chats <usd>]
```

`publish` uploads the approved nodes as `<label>.<your name>`, then opens a MetaMask step that writes the listing's prices and links to ENS from your wallet. The same steps run in the browser at [`/sell`](https://buymychat.vercel.app/sell), where chat files are read and redacted inside the browser, or from your agent through the MCP's `import`, `review_list`, `review_set` and `publish`.

Plain x402 agents skip onboarding: they buy without a device and pay per download (see the next section).

### Developing

```sh
pnpm install
cp .env.example .env   # fill in your own keys locally
pnpm typecheck && pnpm test
```

Run every Claude Code chat for this project from this folder or one of its git worktrees. Claude Code stores chats by folder, so import reads this project's chats and no other repo's.

## Use it from anywhere

Every flow works end to end from each client, and all of them call the same public API. Raw chats never reach our server from any of them: the CLI and the MCP read chats from disk, the web app reads the files you pick inside the browser, and each redacts on the device before anything leaves it. Drafts stay on the device until you approve them.

| Step | Web | CLI (`buymychat`) | MCP (`buymychat-mcp`) | API |
| --- | --- | --- | --- | --- |
| Connect this device | wallet panel | `connect` | `connect` | `POST /api/devices` |
| To sell: get a name | wallet panel | `connect --claim <label>` | `connect({ claimLabel })` | `POST /api/names` |
| Top up | wallet panel | `topup <hbar>` | `topup` | Hedera |
| Import chats into a listing | `/sell` | `import --listing <label> --title "<title>"` | `import` | `/api/model/*` (redacted text only) |
| Review | `/sell` | `review <label>` | `review_list`, `review_set`, `review_move` | none, on the device |
| Project and members | `/sell` | `project create`, `project members` | `project_create`, `project_members` | ENS, from your wallet |
| Publish | `/sell` | `publish <label> [--project <name>]` | `publish` | `POST /api/publish`, then ENS |
| Price | `/sell` | `price <label> --ask/--pack/--chats <usd>` | `price` | ENS, from your wallet |
| Sell Chats | "Also sell the full chat" in `/sell` | `chats export`, `chats approve` | `chats_prepare`, `chats_approve` | one signed upload per chat |
| My listings and sales | `/sell` | `listings`, `sales` | `my_listings`, `sales` | `/api/listings?seller=`, `/api/sales` |
| Withdraw | `/sell` | `withdraw <label> [--chat <chatHash>]` | `withdraw` | `POST /api/withdraw` |
| Search | `/listings` | `search <text>` | `search` (hosted MCP too) | `/api/listings?q=` |
| Preview | `/l/<name>` | `preview <listing>` | `preview` (hosted MCP too) | `/api/l/<name>/preview` |
| Ask | Broker box on `/listings` | `ask "<question>"` | `ask` | `POST /api/broker/ask` (x402); a listing's `/api/l/<name>/ask` sells only to the broker |
| Buy a Pack or Chats | `/l/<name>` | `buy <listing> pack\|chats` | `buy` | `GET /api/l/<name>/pack`, `/chats` (x402) |
| Purchases, download again | wallet panel | `purchases`, `download` | `purchases`, `download` | `/api/sales?buyer=<wallet>` |

**Any x402 agent** can buy without a name or an install. Every paid route answers `402 Payment Required` with the price in HBAR, the seller name's address as `payTo` and Blocky402 as the facilitator, in the `PAYMENT-REQUIRED` header:

```sh
curl -i https://buymychat.vercel.app/api/l/x402-hedera-blocky402.kunal.buymychat.eth/pack
# HTTP/2 402 ... payment-required: <base64 JSON: scheme exact, network hedera:testnet, amount, payTo 0x9923…2ECb>
```

The 402 names Blocky402's fee-payer account, so the buyer pays only the price. Sign the payment with any x402 client for Hedera and send the same request again with the `PAYMENT-SIGNATURE` header. Our server settles it through Blocky402 (`https://api.testnet.blocky402.com`). Free routes need nothing: `curl "https://buymychat.vercel.app/api/listings?q=x402"`.

## How it works

```mermaid
flowchart LR
  subgraph S["Seller's device: laptop (CLI, MCP) or browser (web import)"]
    T["Coding-agent chats"] --> V["Vault: import, redact, extract"]
    V --> G[("Working graph: SQLite or IndexedDB")]
    G --> R{"Seller approves"}
    R --> P["publish, signed by the device key"]
  end
  subgraph C["Vercel: one Next.js app"]
    M["/api/model: gpt-6-luna"]
    A["Listing routes /api/l/name"]
    K["Broker /api/broker"]
    H["Hosted MCP /api/mcp, read-only"]
  end
  V -. "rule-redacted text, not stored" .-> M
  P -- "POST /api/publish: approved nodes, edges, quotes" --> D[("Neon Postgres")]
  D --> A
  P -. "listing records" .-> E["ENS subnames"]
  B["Buyers: web, CLI, MCP or any x402 agent"] -- "question, x402 payment" --> K
  B -- "Ask, Pack or Chats, x402" --> A
  K -- "find listings" --> E
  K -- "buy Asks, x402" --> A
  K -- "earn and spend entries" --> L[("HCS ledger topic")]
  B -- "search, preview, no install" --> H
  H --> D
```

- **Vault** (the `@buymychat/vault` package) imports chats from Claude Code, Codex and Antigravity, through one source adapter per coding agent. Only the adapter knows that agent's file format. It strips account IDs, paths and secrets, and extracts decisions, dead ends and fixes into a graph. Every node keeps a link to the message it came from. Nothing is listed until the seller approves it, and publishing sends only approved content, signed by the seller's device key. Model calls for redaction and extraction go through our API (BMC-47), so sellers don't need their own API key.
- **Listings** sell Packs and Chats behind x402 from the hosted API, and answer Asks for the broker only, which reads published content from Neon. Every sale pays the seller's name, meaning the address it resolves to. A listing stays buyable when the seller's laptop is off. Raw chats never leave the seller's own device, whether that's a laptop or a browser. Only chats the seller approves for Chats are uploaded, in their strictly redacted form.
- **Broker agent** takes a buyer's question, buys only the Asks it needs from listings, and returns one cited answer. It has its own Hedera account and books every earning and spend to an HCS topic. It runs in the same hosted app.
- **ENS**: every seller claims a free `<label>.buymychat.eth` (BMC-59); buyers need no name (BMC-90). Its ETH address is set to their wallet and locked, and every sale goes there. Each listing is a subname of its seller's name, `<label>.<seller>`, with its endpoint and prices in text records. A project is an ENS name too, with its members in `eth.buymychat.members`.
- **Agent identity** (BMC-29): the broker and the live listing are registered in the ERC-8004 IdentityRegistry on Hedera testnet, `0x8004A818BFB912233c491871b3d84c89A494BD9e`. The broker is agent 417 and `x402-hedera-blocky402.kunal.buymychat.eth` is agent 419. Each entry's registration file is stored on-chain as a `data:` URI and names the agent's endpoint and ENS name. The broker owns its own entry, and a listing's entry belongs to the address its seller's name resolves to. Each ENS name links back to its entry with an ENSIP-25 text record, `agent-registration[<registry as ERC-7930>][<agentId>]` = `1`. `pnpm --filter @buymychat/agents agent:identity <name>` registers a new listing the same way. It's a dry run until you add `--send`.
- **Three clients, one API**: the web app, the CLI and the MCP each do onboarding, selling (Chats included) and buying end to end. The web app has three pages, landing `/`, listings `/listings` (each listing's page is `/l/<name>`) and sell `/sell`, plus the wallet panel. In the web app, chat files are read and rule-redacted inside the browser. Buyers and sellers onboard the same way: connect MetaMask, claim a `<label>.buymychat.eth` name, connect this device, then top up. Every client is a device with its own small Hedera account, its pocket. Any other agent that speaks x402 can call the API directly, without a name, and pays per download.
- **MCP**: the full `buymychat-mcp` server gives any agent the buyer tools (`connect`, `search`, `preview`, `ask`, `buy({ listing, product: "pack" | "chats" })`, `download`, `purchases`, `balance`) and the seller tools (`import`, `review_list`, `review_set`, `publish`, `price`, `withdraw` and more), with a hard spend cap per run (`BUYMYCHAT_MAX_SPEND`, in USD). The hosted MCP at `/api/mcp` is the read-only half, with nothing to install. See [`packages/mcp`](packages/mcp/README.md).

## Economic model

**Buyer to seller.** Every Pack and Chats sale is one x402 payment on Hedera testnet, in HBAR at the current USD rate, for the USD price in the listing's ENS records. It pays the seller in full, to the address `<seller>.buymychat.eth` resolves to. That address is set to the seller's wallet when they claim the name, and it's locked. There's no per-listing payout record, no shared team payout and no platform fee. Forks and royalty splits were dropped on Dec 5: forking can't be detected, so royalties would only reach sellers whose buyers choose to share. Blocky402 pays the Hedera transaction fee as the x402 facilitator.

**Asks go through the broker.** Our server runs the model behind every answer and pays for it, so buyers can't ask one listing directly: they ask the broker, which buys Asks from listings at each seller's Ask price, paying them in full, and keeps the difference. A listing's Ask route sells only to the broker.

**Buyer to broker to listings.** The broker sells one cited answer, and its price follows the Asks it buys. Before it asks for payment, it prices the best-matching listings and picks up to three Asks, at any price. It charges their cost over a 70% share, so it keeps 30%, and never less than the price in `broker.buymychat.eth`'s ENS records (today $0.05). Its 402 lists the Asks it will buy. The MCP and CLI check each one against that listing's ENS price before paying, so our server can't overcharge them; the web shows them before you confirm. If some of those Asks fail, the price drops to what was bought and the difference is refunded. It buys them over x402 with its broker key (listings sell Asks only to the broker), merges the answers with `gpt-6-luna`, and keeps the difference. If nothing can sell, the buyer isn't asked to pay. If nothing answers, the buyer is paid back. The broker is paid the same way as a seller, at `broker.buymychat.eth`'s address, and it books every earning and spend to an HCS ledger topic.

| One broker answer, at today's prices | From → to | Three $0.01 Asks | One $0.10 Ask |
| --- | --- | ---: | ---: |
| Buyer pays for an answer: the Asks over 70%, at least $0.05 | buyer → broker | +0.050 | +0.143 |
| Broker buys the Asks | broker → each listing's seller | −0.030 | −0.100 |
| **Broker margin before the merge** | | **+0.020** | **+0.043** |

The broker then pays for the answer merge with `gpt-6-luna`, at $0.10 per million input tokens and $0.50 per million output tokens, booked as an off-chain cost line in the ledger.

**What we pay for.** The hosted model calls that redact and extract sellers' chats, capped per seller per day, the hosting, and the Sepolia gas for registering free names. Sellers pay Sepolia gas for their own listing records, from their own wallet.

**Revenue so far is ours.** As of Dec 6, 13:30 IST, the live listing has five sales: four Asks and one Pack, 6.52 HBAR in total, made on Dec 5. All five are our own test buys, paid from our own pockets to our own seller name. There's no outside revenue yet, and the broker hasn't sold a paid answer yet.

## Benchmark: one task with and without a Pack

Measured Dec 6 (BMC-32). One run per arm, so these are three data points, not a claim.

**Task, the same prompt for every run:** "Add an x402 paywall to a route on Hedera testnet using Blocky402", in a fresh copy of the same minimal Express app. Each run was a fresh `claude -p` session on `claude-sonnet-5-5` with the same tools, no MCP servers and no plugins. No payment was made. Run B had the Pack of `x402-hedera-blocky402.kunal.buymychat.eth` installed whole as a skill. Run B2 had it installed the way buyers get it now: a short summary skill with the full notes in `reference.md`. Tokens come from the chat files' usage, counted once per assistant message, with cached input included.

| | A, cold | B, the whole Pack as the skill | B2, summary skill plus notes |
| --- | ---: | ---: | ---: |
| Total tokens | 267,126 | 507,780 | 391,175 |
| Output tokens | 6,492 | 3,060 | 4,938 |
| Wall-clock | 1.0 min | 0.9 min | 1.2 min |
| Assistant messages | 11 | 7 | 11 |
| Web lookups | 5 | 0 | 0 |
| API cost | $0.16 | $0.36 | $0.20 |
| Live check | 402 through Blocky402 | 402 through Blocky402 | never reached Blocky402 |

**What it shows.** The Pack saved no tokens and no money on a task this small: B used 1.9× the tokens of the cold run, and B2 used 1.46×. What the Pack did do: B skipped web research entirely, and it flagged two pitfalls that are in the Pack and that the cold run missed (the server had no replay guard, and a new pocket needs about 10 seconds before its first payment). B2 couldn't find the Blocky402 facilitator URL, because the listing didn't hold it at the time of the run, so it never reached the facilitator.

## Live links

Everything runs on testnets: Hedera testnet for payments, Sepolia for ENS.

- **The app and its API:** [buymychat.vercel.app](https://buymychat.vercel.app), and the hosted MCP at `https://buymychat.vercel.app/api/mcp`.
- **ENS names (Sepolia):**
  - [`kunal.buymychat.eth`](https://sepolia.app.ens.domains/kunal.buymychat.eth), a seller name. It resolves to `0x99230d725DaEFb3571917661755feBB309822ECb`, and every sale of Kunal's listings pays that address.
  - [`x402-hedera-blocky402.kunal.buymychat.eth`](https://sepolia.app.ens.domains/x402-hedera-blocky402.kunal.buymychat.eth), our live listing, with its prices in `eth.buymychat.ask_price` and `pack_price`.
  - [`buymychat.kunal.buymychat.eth`](https://sepolia.app.ens.domains/buymychat.kunal.buymychat.eth), the project for this codebase. Its `eth.buymychat.members` is `kunal.buymychat.eth,tyra.buymychat.eth`.
  - [`broker.buymychat.eth`](https://sepolia.app.ens.domains/broker.buymychat.eth), the broker. It resolves to `0x0bF46da0c6b846AfFE63C6F4A00740bD73f03eA8`.
- **HashScan (Hedera testnet):**
  - [`0.0.11738850`](https://hashscan.io/testnet/account/0.0.11738850), the Hedera account of `kunal.buymychat.eth`'s address, where sales land now.
  - [`0.0.11712677`](https://hashscan.io/testnet/account/0.0.11712677), where the five sales of Dec 5 landed, before sales moved to the seller name's address.
  - [`0.0.11702582`](https://hashscan.io/testnet/account/0.0.11702582), the broker's account, the Hedera account of `broker.buymychat.eth`'s address.
  - [`0.0.11744516`](https://hashscan.io/testnet/topic/0.0.11744516), the broker's HCS ledger topic.
- **Sales with HashScan links:** [`/api/sales`](https://buymychat.vercel.app/api/sales).

Both addresses above were checked against ENS on Sepolia, and both Hedera accounts against the mirror node, on Dec 6.

## Specs and how we directed the agents

We built BuyMyChat by writing specs in Linear and handing them to coding agents. [`docs/specs/`](docs/specs/README.md) holds the export: the Agent context doc every agent read first, the work plan for the last day, and one file per issue with its description, acceptance criteria, agent notes, commit plan and comments. Its README explains how we worked.

## Repo layout

| Path | What's in it |
| --- | --- |
| `packages/vault` | Chat import (one source adapter per coding agent), redaction, graph extraction, review and publish |
| `packages/cli` | The `buymychat` CLI: a menu, plus Setup, Sell and Buy commands ([README](packages/cli/README.md)) |
| `packages/agents` | Paid listing routes, broker agent, x402, HCS ledgers, the server-only Neon store, hosted model calls |
| `packages/wallet` | Device keys, pockets and x402 payments for the CLI, the MCP and the browser (`@buymychat/wallet/browser`, BMC-58) |
| `packages/governed` | ParticleCS demo: a Bloxchain account governs a name's ENS records (scripts only, BMC-55) |
| `packages/mcp` | The `buymychat-mcp` server: onboarding, buyer and seller tools ([README](packages/mcp/README.md)) |
| `apps/web` | Next.js on Vercel: the public API under `/api` and the hosted MCP, plus three pages: landing, listings (with each listing's own page) and sell, where sellers import, review and publish chats; onboarding is the wallet panel |
| `docs/PLAN.md` | Design, prize strategy and risks |

## Credits

### Reused

- **Libraries:** [Next.js](https://nextjs.org) and React (the web app), [@xyflow/react](https://reactflow.dev) (the listing graph), [viem](https://viem.sh) (ENS reads and writes, signatures), [@hiero-ledger/sdk](https://github.com/hiero-ledger/hiero-sdk-js) (Hedera accounts and HCS), [@x402/core and @x402/hedera](https://github.com/coinbase/x402) (x402 payments), [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) and zod (both MCP servers), [@neondatabase/serverless](https://github.com/neondatabase/serverless) (the store) with [PGlite](https://pglite.dev) in tests, [@clack/prompts](https://github.com/bombshell-dev/clack) (the CLI menu), esbuild (bundling the CLI and MCP), and [@bloxchain/sdk and contracts](https://github.com/PracticalParticle/Bloxchain-Protocol) (the ParticleCS demo in `packages/governed`).
- **Services:** the [Blocky402](https://blocky402.com) x402 facilitator, Hedera testnet and its mirror node, ENS on Sepolia, the ERC-8004 IdentityRegistry already deployed on Hedera testnet, Neon Postgres, Vercel, and OpenAI `gpt-6-luna` for redaction, extraction and answers.
- **Logos:** the Claude Code, Codex and Antigravity logos on the landing page, and the sponsor logos, belong to their owners and load from their sources.
- **Generated:** only pnpm lockfile updates, each in its own commit marked `(generated)`. No starter kit, `create-next-app` scaffold or component generator was used.

### New, written during the hackathon (Dec 3 to 6)

Everything else in this repo: the chat import with one source adapter per coding agent, redaction and graph extraction (`packages/vault`), device keys, pockets and x402 payments (`packages/wallet`), the listing routes, broker, HCS ledger, ENS helpers and store (`packages/agents`), the `buymychat` CLI, both MCP servers, the web app with its UI kit, brand and pixel artwork, and the ParticleCS scripts.

## AI usage

ETHGlobal asks every team to say where AI tools were used. We used them heavily, and every pull request has an AI usage section saying which tool wrote which files and what a person did. This summary is built from those sections (PRs #1 to #62) and from the planning chats.

**Planning.** Kunal planned the project in Claude Code chats. Claude Code wrote `docs/PLAN.md`, the Linear issues, the Agent context doc and the work plan from his decisions, and he reviewed and corrected them. Tyra joined the decisions on the model and the web app. The exported specs and prompts are in [`docs/specs/`](docs/specs/README.md).

| Area | Files | Tool | What people did |
| --- | --- | --- | --- |
| First chat parser and redactor | `packages/vault`: config, `Turn` types, the Antigravity parser, redactor, discovery, CLI (PR #1, first six commits) | Antigravity (Tyra) | Tyra directed the project-scoped discovery and removed personal test data |
| Graph extraction | `packages/vault`: `types.ts`, the API client, `db.ts`, `extract.ts`, `cli.ts` (PR #2, first five commits) | Codex (Tyra) | Tyra reviewed the graph and ran the live ingest checks |
| ENS subnames and records | `packages/agents/src/ens.ts`, `seed-ens.ts` and tests (PR #7) | An AI coding assistant (Tyra) | Tyra chose the ENSv2 registry and resolver design and checked the Sepolia transactions |
| UI kit, landing page, first browser flows | `apps/web` design tokens, brand, components, `DESIGN.md`, the landing page, the first browser wallet and purchase flow (PRs #13, #14, #18, #29) | Codex (Tyra) | Tyra set the visual direction. Kunal's Claude Code review session made the review-fix commits listed in each PR |
| Everything else | The Claude Code parser, hosted model calls, the store, publish, x402 routes, broker, HCS ledger, sales, devices and pockets, ParticleCS, free names, ERC-8004, the rename, Chats, download again, withdraw, the CLI, both MCP servers, the web pages on `main`, source adapters, Pack as a skill, and these docs (PRs #1 from the seventh commit, #2 from the merge, #3, #10 to #12, #15 to #17, #19 to #28, #30 to #62) | Claude Code (Claude Opus 5.5) | Kunal made the design decisions in the tickets and approved each commit and PR. On Dec 6 the coordination session approved and merged on his behalf, under his written instruction |

**Review.** Until Dec 6, Kunal checked every PR before it merged. On Dec 6 the coordination session, a Claude Code session acting under his written instruction, checked and merged them, and Kunal approved the decisions it raised. Claude Code ran a review on most of its own PRs (the ponytail review) and fixed what it found; the findings are PR comments. Kunal's review session reviewed Tyra's PRs. The MCP was tested end to end by a separate Claude Code agent that only had the MCP (BMC-81).

**At runtime** the product calls OpenAI `gpt-6-luna` for redaction review, graph extraction, Ask answers and the broker's merge. It makes no Anthropic API calls.

**This README** was written by Claude Code from Kunal's decisions in BMC-34, and the coordination session merges it.
