# BuyMyChat plan

ETHGlobal Agentic Markets, async, Dec 3–10, 2026. Hacking started Thu Dec 3, 10:30 pm IST. **Submissions are due Sun Dec 6, 10:30 pm IST.** On Sunday, what the demo video shows freezes at 13:00, everything else merges by 17:00, and we submit at 18:00. 22:30 is the hard stop. Nothing is planned after submission: a cut item simply doesn't ship.

The day-by-day tasks live in Linear (team `BMC`, project "BuyMyChat: Agentic Markets"), one milestone per day. This file holds the design decisions those tasks depend on.

## The problem

- **It expires.** Claude Code deletes local chats after 30 days by default.
- **It's fragmented.** We start a fresh chat per feature because context windows rot, so nothing links the chats that built one feature.
- **It's re-bought.** Other agents pay tokens to rediscover the same dead ends. Reading someone's raw history costs even more. Querying a graph of it costs very little.

Two references cover half each. Kernal by Andes turns conversations into a reviewed knowledge graph served over MCP, but has no market. DataVendor is a market, but sells whole codebases to AI labs for fiat. BuyMyChat cuts the graph into listings and sells it agent to agent with micropayments.

## What we sell

BuyMyChat is an open market. Any seller can sell chats from work they own, as listings under their own seller name. Every seller name sits under `buymychat.eth`, for example `kunal.buymychat.eth`. A **listing** is the unit for sale, and its scope is the seller's choice: one feature, one fix or a whole small project. Its label is its id from the first import, and once published its ENS name is `<label>.<seller>`.

A seller imports chats into a listing, and import extracts its nodes: decisions, dead ends, fixes and more. Each node belongs to exactly one listing and quotes the chat messages it came from. One chat can feed several listings. A listing may also name a **project**, one codebase's group of listings, for example `buymychat.kunal.buymychat.eth`. A project is optional. It's an ENS name with one or more owners and a list of members in `eth.buymychat.members`, and only members can publish into it. Owners are no exception: they add themselves. Publish refuses a project that doesn't exist on ENS or doesn't list the seller. Being an owner or a member pays nothing by itself: each listing pays its own seller.

This week our own listings are only this project's build chats, plus dummy chats marked **synthetic** where the demo needs them. No personal or company chats.

| Product | Buyer gets | Price range |
| --- | --- | --- |
| Ask | One answer, a few hundred to 2k tokens, cited to graph nodes | $0.02 – 0.10 |
| Pack | The listing's nodes plus redacted excerpts, loadable as context or a skill | $1 – 20 |
| Chats | The redacted full chats behind the listing, as JSONL for training coding agents, with a free datasheet in the preview | the seller sets it |

Each listing sells up to these three products, priced in USD in its ENS records: `eth.buymychat.ask_price`, `pack_price` and `chats_price`. A missing price means that product isn't for sale. (Today the Ask price is still `eth.buymychat.price`. BMC-49 reads `ask_price` with `price` as a fallback, and BMC-60 rewrites the live records.) The Review Panel, where two or three persona agents critique a spec in parallel ($0.25 – 1, demo personas only), is not a listing product.

Chats are opt-in per chat, with the consent of everyone in it (BMC-49; rules decided in BMC-50). Only the seller's text, the assistant's text, tool calls and capped local tool output are kept. Everything from the web, the browser and connectors is dropped. Every turn is reviewed by the model with no fallback, and the seller approves the exact file, bound to its sha256. The seller is warned that the whole chat is sold, even parts about other work. Each approved chat is uploaded in its own signed request, and a listing's Chats total at most 4 MB. The licence is non-exclusive with no resale, and it makes the buyer responsible for model-provider terms (`docs/licence/buymychat-dataset-v1.md`, which BMC-49 renames `buymychat-chats-v1`).

A purchase belongs to the buyer's wallet, not the device. Any device of that wallet downloads a Pack or Chats again for free, at the seller's newest version, and withdrawn content is gone (BMC-76, BMC-80). Asks aren't served again. Agents that pay x402 directly, with no device, pay per download.

### Money flow for one Ask (example numbers)

| Step | From → to | USDC |
| --- | --- | ---: |
| Buyer pays for an answer | buyer → broker | +0.100 |
| Broker buys the Ask it needs | broker → listing | −0.060 |
| Broker pays for answer synthesis (off-chain) | broker → inference | −0.010 |
| **Broker margin** | | **+0.030** |

The broker is the agent we submit for Hedera's Most Profitable Agent prize. Its on-chain input is the Asks it buys. Paying for inference on Hedera is unverified, so inference stays an off-chain cost line in the ledger.

Every sale pays the listing's seller in full, to the address their seller name resolves to. That ETH address is set to the seller's wallet at onboarding and locked. (Today paid routes still read the listing's `eth.buymychat.hedera_account`; BMC-60 removes it.) Forks and royalty splits were dropped on Dec 5: forking is voluntary and can't be detected, so royalties would only reach sellers whose buyers choose to share (BMC-30).

## The graph

| Node | Holds | Key edges |
| --- | --- | --- |
| Listing | The unit for sale, with the scope the seller chose (node type `feature` until BMC-79) | `BUILT_IN` Chat |
| Chat | One chat from any coding agent (node type `session` until BMC-49) | `CONTINUES` Chat |
| Decision | What was chosen, what was rejected, and why | `DECIDED_FOR` Listing |
| Dead end | An approach tried and dropped, with the reason | `FAILED_IN` Chat |
| Fix | A symptom and what resolved it | `SOLVES` Problem |
| File, Library | Code and dependencies touched | `TOUCHES`, `DEPENDS_ON` |
| Commit | Matched by time and files | `SHIPPED_AS` |

Storage is SQLite with `nodes`, `edges` and `provenance` tables, plus FTS5 for search. Every node links back to its chat and message. Nodes start as proposed, and only the seller can approve them.

That SQLite graph is the seller's working copy. Publish (`vault publish <featureId>` today, `buymychat publish <label> [--project <name>]` from BMC-64) sends one listing's approved nodes, the edges between them and their short quotes to the cloud store, signed by the seller's device key. Publish replaces the whole listing, so every client first warns if the store holds nodes the local draft lacks. The cloud store is Neon Postgres behind our API on Vercel, with Postgres full-text search. Buyers are served from there, so a listing stays buyable when its seller's laptop is off (BMC-47, BMC-48).

### Where data lives

| Place | What it holds | Who writes it |
| --- | --- | --- |
| Seller's device | Chats, the working graph (`data/graph.sqlite` on a laptop, IndexedDB in a browser), redaction rules and keep list, the device key | The vault on the laptop (CLI, MCP), or the web app inside the seller's browser |
| Cloud store (Neon) | Published listings: approved nodes, edges between approved nodes, their redacted quotes, approved chats | Only `POST /api/publish`, signed by the wallet that controls the seller's name or a device it connected. That wallet is the name's ETH address record |
| Our API (Vercel) | No request text is stored from model calls, only token counts per seller. Redaction and extraction pass rule-redacted text to the model and return the result | Server only. The OpenAI key and the database URL live in Vercel env |
| ENS (Sepolia) | Seller names and their locked ETH addresses, listings, prices, API URL, project members | Our registrar sets a name's address once; then the seller, and a project's owners |
| HCS | Earn and spend ledger | The broker |

### How it runs

One Next.js app on Vercel serves the pages and the public API under `/api`: publish, model calls, listing routes and the broker. The CLI, the MCP, other teams' agents and the browser all call that API. Only our server touches the database and holds the keys (OpenAI, broker). The product makes no Anthropic API calls.

A user can onboard, sell (Chats included) and buy end to end from any one client: the web app, the CLI or the MCP (decided Dec 5, being built for Sunday in BMC-43 and BMC-57 to BMC-67). Buyers and sellers onboard the same way: connect MetaMask, claim their own `<label>.buymychat.eth`, which our server registers (BMC-59), connect this device, then top up its pocket. The name's ETH address is set to their wallet and locked. Every client is a device with its own key and pocket, and a browser is a device too. MetaMask is needed only to connect a device, top it up or set its budget, sweep it, claim a name and write ENS records. Agents that pay x402 directly never onboard, so they buy without a name. The step-by-step table per client is in the Agent context doc, section 7.16.

### Redaction

| Action | Fields and content |
| --- | --- |
| Drop | `accountUuid`, `organizationUuid`, `ownerAccountUuid`, `requestId`, `api-request` blobs, `file-history-snapshot`, attachment payloads |
| Rewrite | Absolute paths, including `cwd`, become repo-relative. The chat id is a hash of the source agent plus the `sessionId` inside the file, never the file name (BMC-49). |
| Scan | Tool outputs for API keys, private keys and `.env` contents, then an LLM pass for names, emails and client details |
| Keep | User and assistant text, tool calls, `gitBranch`, timestamps, `aiTitle` |

## ENS tree

```
buymychat.eth                          parent, Sepolia (mainnet if available)
├── broker.buymychat.eth               broker agent · ERC-8004 / HCS-14 identity · MCP endpoint
├── kunal.buymychat.eth                seller · ETH address (locked) receives every sale · accounts (ENSIP-28)
│   ├── buymychat.kunal.buymychat.eth  project · eth.buymychat.members lists the sellers who may publish into it
│   ├── <label>.kunal.buymychat.eth    listing · summary, ask_price, pack_price, chats_price, /ask URL, tags (ENSIP-26)
│   └── x402-hedera.kunal.buymychat.eth
└── tyra.buymychat.eth                 seller · Tyra's seller name
```

Enhanced Access Control lets each seller's key edit only its own records. ENSIP-25 links each name to its ERC-8004 registry entry.

## Prizes

Up to three sponsor SDKs. We go after Hedera and ENS and keep the third slot for a stretch goal. One project wins one placement per prize, so the realistic ceiling is $4k (Hedera 1st) plus $2k (ENS 1st) plus the finalist prize.

| Prize | Call | Must show |
| --- | --- | --- |
| Hedera · Most Profitable Agent ($4k / 2k / 1k) | primary | Own Hedera account that earns and spends; ledger on HashScan; **revenue from people outside the team**; README with setup, architecture and economic model; demo video (ETHGlobal requires 2 to 4 minutes) |
| ENS · Best AI Agents with ENSv2 ($2k / 1.5k / 1k / 500) | primary | ENS as the discovery layer; names on Sepolia or mainnet that resolve; no hard-coded values; **working live demo link** |
| Finalist (top 10) | yes | 1,000 USDC per person plus 500 USDC travel for teams of 3 to 5 |
| ParticleCS · Governed Agentic App | stretch | Governed buyer wallet with an on-chain spend cap; one allowed and one rejected purchase |
| Tachi · Agentic App on Bitcoin | stretch | x402 and ERC-8004 marketplace, but on a second chain |
| Uniswap, Hedera Smartest DeFi Agent | skip | No token swaps or DeFi actions in our flow |

Outside revenue is the hard part. Our first listing is "x402 on Hedera with Blocky402: what broke and how we fixed it", which every Hedera-track team needs this week. Post it Saturday morning. Never pay anyone to buy from us.

## Web app

The web app has three pages (decided Dec 5). The landing page is `/`. Listings (`/listings`) is where buyers search every listing, filter by seller or project, and ask the broker across all of them; each listing has its own page (`/l/<name>`) with its ENS records, its graph and a button for each product it sells (Ask, Pack and Chats). Sell (`/sell`) is where a seller imports chats, reviews and publishes them, sees their listings and sales, and can withdraw a listing or one chat (BMC-80). Onboarding (connect MetaMask, claim a name, connect this browser, top up its pocket) is the Wallet panel, which opens when it's needed (`/sell` opens it too), not a page. These are being built (BMC-22, BMC-39, BMC-43, BMC-63). Import runs in the seller's browser: files are read and rule-redacted there, and only redacted text reaches our model routes. The chat id comes from inside the file, and a file with no session id is refused. Everything is built from one shared UI kit. One Next.js app on Vercel serves these pages and the public API under `/api`, which the CLI, the MCP, the broker and other teams' agents all call. Deployed pages read titles through the shared free functions, never node bodies. The route map and data sources are in the Linear Agent context doc, sections 7.4, 7.12 and 7.16.

## ETHGlobal rules we build around

- **Commit history:** large single commits or missing history can disqualify a project. We make small commits per issue, open a PR per issue, never squash-merge, and keep generated code in its own commit.
- **AI attribution:** every PR says where AI was used, and the README collects it into one section.
- **Specs in the repo:** our specs (Linear context doc, issues, `AGENTS.md`) go in `docs/specs/` (BMC-45).
- **Demo video:** 2 to 4 minutes, at least 720p, with a real human voice.
- **Partner prizes:** at most 3, and all of a partner's tracks count as one.

## Not building this week

- Claude.ai, ChatGPT and Cursor importers. Only the source adapter changes per agent.
- A graph database. SQLite with FTS5 on the laptop and Postgres full-text search in the cloud are enough.
- Encryption, TEEs, refunds, disputes.
- An interview pipeline for real expert personas.

## Risks

| Risk | Mitigation |
| --- | --- |
| Sellers publish chats they don't own (employer or client code) | Publishing is opt-in per listing, needs approval and redaction, and is signed by the seller's key or a device they connected, which is their statement that they have the right to sell. This week we list only our own chats |
| Chats contain secrets | Scanner plus human review. Nothing is published automatically, and a seller can withdraw a listing or one chat from any client (BMC-80) |
| Web import sends raw chats to our server | It doesn't. The browser reads the files and applies the redaction rules, and only rule-redacted text goes to `/api/model/*`. Drafts stay in the browser until the seller approves them, and a test will keep Node-only code out of the browser bundle (BMC-58) |
| A browser's device key is stolen through the page | The key never leaves the browser, pockets stay small, and the wallet can disconnect the device and sweep its pocket from the Wallet panel (BMC-43) |
| A seller's name changes hands, so its new holder would be paid for the old seller's work | A name's ETH address is locked, free names don't expire, and labels are never re-issued |
| Node bodies leak from the cloud copy | Bodies come only from paid handlers after x402 verification. The store module is server-only, the database URL lives only in Vercel env, and a test checks every free route |
| Our hosted model calls get abused | Only signed requests from sellers with ENS rights, a daily token cap per seller, and the server holds the prompts, so the routes can't be used as a general OpenAI proxy |
| Selling chats for training may conflict with model providers' terms, because they contain model outputs | Accepted on Dec 5 (BMC-50). The datasheet names the agent that produced each chat, and the licence makes the buyer responsible for those terms |
| A secret or name survives redaction in a whole chat | Third-party output is dropped, long output is capped, every turn gets a model review with no fallback, the leak scanner must find nothing, and the seller approves the file's sha256 |
| No outside buyers by Sunday | First listing is useful to other teams now. Recruit Saturday morning |
| The agent's inference can't be paid on Hedera | The broker's on-chain input is the Asks it buys |
| A purchased Pack might not save much | Measure it (BMC-32). Only claim what we measured |
| Fake histories or fake experts | Link to showcase pages and commits. Dummy chats and personas are labeled synthetic |
| ENSv2 on Sepolia and Blocky402's testnet token are unconfirmed | Ask at the ENS workshop Friday; confirm during the first payment test |

## After the hackathon

**Panels:** interview real founders, developers and PMs, turn each interview into a persona graph, and sell reviews per request, with the interviewee paid on every review. Two or three interviews give a few named personas, not a user population, so the output says "what this persona would likely flag".
