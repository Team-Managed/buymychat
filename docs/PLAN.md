# BuyMyChat plan

ETHGlobal Agentic Markets, async, Dec 3–10, 2026. Hacking started Thu Dec 3, 10:30 pm IST. **Submissions are due Sun Dec 6, 10:30 pm IST.** Aim to submit by 6 pm.

The day-by-day tasks live in Linear (team `BMC`, project "BuyMyChat: Agentic Markets"), one milestone per day. This file holds the design decisions those tasks depend on.

## The problem

- **It expires.** Claude Code deletes local transcripts after 30 days by default.
- **It's fragmented.** We start a fresh session per feature because context windows rot, so nothing links the sessions that built one feature.
- **It's re-bought.** Other agents pay tokens to rediscover the same dead ends. Reading someone's raw history costs even more. Querying a graph of it costs very little.

Two references cover half each. Kernal by Andes turns conversations into a reviewed knowledge graph served over MCP, but has no market. DataVendor is a market, but sells whole codebases to AI labs for fiat. BuyMyChat cuts the graph per feature and sells it agent to agent with micropayments and lineage royalties.

## What we sell

BuyMyChat is an open market. Any creator can sell sessions from projects they own, as listings under their own ENS name. A **project** is an ENS name too (by default `<package>.<owner>`, for example `buymychat.kunal.buymychat.eth`), so it's unique across the market. Teammates listed in its `eth.buymychat.members` record publish into it under their own names, and each is paid for their own work. One project holds many sessions from many creators and tools.

This week our own listings are only this project's build chats, plus dummy chats marked **synthetic** where the demo needs them. No personal or company chats.

| Tier | Buyer gets | Price range |
| --- | --- | --- |
| Ask | One answer, a few hundred to 2k tokens, cited to graph nodes | $0.02 – 0.10 |
| Feature pack | The feature's subgraph plus redacted excerpts, loadable as context or a skill | $1 – 20 |
| Review Panel | Two or three persona agents critique a spec in parallel (demo personas only this week) | $0.25 – 1 |
| Full history | Every pack for one project, linked to its showcase page and commits | creator sets |
| Training data | Whole sessions ("trajectories"), strictly redacted and signed off by the creator, as JSONL for training coding agents. A free datasheet, then per session or the full set | $2 per session, $10 per set (creator sets) |

Training data is opt-in per session (BMC-49; rules decided in BMC-50). Only the creator's text, the assistant's text, tool calls and capped local tool output are kept. Everything from the web, the browser and connectors is dropped. Every turn is reviewed by the model with no fallback, and the creator signs off on the exact file. The licence is non-exclusive with no resale, and it makes the buyer responsible for model-provider terms (`docs/licence/buymychat-dataset-v1.md`).

### Money flow for one Ask (example numbers)

| Step | From → to | USDC |
| --- | --- | ---: |
| Buyer pays for an answer | buyer → broker | +0.100 |
| Broker buys the slice it needs | broker → knowledge agent | −0.060 |
| Broker pays for answer synthesis (off-chain) | broker → inference | −0.010 |
| **Broker margin** | | **+0.030** |
| The pack is a fork, so 30% goes upstream in the same transfer | creator B → creator A | 0.018 |

The broker is the agent we submit for Hedera's Most Profitable Agent prize. Its on-chain input is the slices it buys. Paying for inference on Hedera is unverified, so inference stays an off-chain cost line in the ledger.

Selling is hosted, so each listing's payout account comes from its ENS records. A fork's payout account is planned to be a split contract on Hedera EVM that passes 30% upstream, with a platform royalty account as the fallback (BMC-30).

## The graph

| Node | Holds | Key edges |
| --- | --- | --- |
| Feature | A unit of work, clustered from sessions by branch, files, time and title | `BUILT_IN` Session |
| Session | One Claude Code transcript | `CONTINUES` Session |
| Decision | What was chosen, what was rejected, and why | `DECIDED_FOR` Feature |
| Dead end | An approach tried and dropped, with the reason | `FAILED_IN` Session |
| Fix | A symptom and what resolved it | `SOLVES` Problem |
| File, Library | Code and dependencies touched | `TOUCHES`, `DEPENDS_ON` |
| Commit | Matched by time and files | `SHIPPED_AS` |
| Pack | A sellable bundle | `DERIVED_FROM` Pack |

Storage is SQLite with `nodes`, `edges` and `provenance` tables, plus FTS5 for search. Every node points back to its session and message. Nodes start as proposed, and only the creator can approve them.

That SQLite graph is the creator's working copy. `vault publish <featureId>` sends one feature's approved nodes, the edges between them and their short quotes to the cloud store, signed by the creator's device key. The cloud store is Neon Postgres behind our API on Vercel, with Postgres full-text search. Buyers are served from there, so a listing stays buyable when its creator's laptop is off (BMC-47, BMC-48).

### Where data lives

| Place | What it holds | Who writes it |
| --- | --- | --- |
| Creator's device | Transcripts, the working graph (`data/graph.sqlite` on a laptop, IndexedDB in a browser), redaction rules and keep list, the device key | The vault on the laptop (CLI, MCP), or the web app inside the creator's browser |
| Cloud store (Neon) | Published features: approved nodes, edges between approved nodes, their redacted quotes | Only `POST /api/publish`, signed by the owner's key or a device it approved. The owner is the name's ETH address record |
| Our API (Vercel) | No request text is stored from model calls, only token counts per creator. Redaction and extraction pass rule-redacted text to the model and return the result | Server only. The OpenAI key and the database URL live in Vercel env |
| ENS (Sepolia) | Listings, prices, payout account, API URL | The creator |
| HCS | Earn and spend ledger, fork lineage | The broker (ledger) and the forking creator (lineage) |

### How it runs

One Next.js app on Vercel serves the pages and the public API under `/api`: publish, model calls, knowledge routes and the broker. The CLI, the MCP, other teams' agents and the browser all call that API. Only our server touches the database and holds the keys (OpenAI, broker). The product makes no Anthropic API calls.

A user can onboard, sell (training data included) and buy end to end from any one client: the web app, the CLI or the MCP (decided Dec 5, being built for Sunday in BMC-43 and BMC-57 to BMC-67). Every client is a device with its own key and pocket, approved once with MetaMask, and a browser is a device too. MetaMask is needed only to approve a device, fund it or set its budget, sweep it, claim a name and write ENS records. The step-by-step table per client is in the Agent context doc, section 7.16.

### Redaction

| Action | Fields and content |
| --- | --- |
| Drop | `accountUuid`, `organizationUuid`, `ownerAccountUuid`, `requestId`, `api-request` blobs, `file-history-snapshot`, attachment payloads |
| Rewrite | Absolute paths, including `cwd`, become repo-relative. `sessionId` is hashed. |
| Scan | Tool outputs for API keys, private keys and `.env` contents, then an LLM pass for names, emails and client details |
| Keep | User and assistant text, tool calls, `gitBranch`, timestamps, `aiTitle` |

## ENS tree

```
buymychat.eth                          parent, Sepolia (mainnet if available)
├── broker.buymychat.eth               broker agent · ERC-8004 / HCS-14 identity · MCP endpoint
├── kunal.buymychat.eth                knowledge agent · payout account (ENSIP-31) · accounts (ENSIP-28)
│   ├── buymychat.kunal.buymychat.eth  project · eth.buymychat.members lists teammates who may publish into it
│   ├── <feature>.kunal.buymychat.eth  listing · summary, price, /ask URL, tags (ENSIP-26)
│   └── x402-hedera.kunal.buymychat.eth
├── teammate.buymychat.eth
│   └── <feature>.teammate.buymychat.eth   DERIVED_FROM a kunal pack
├── creator-c.buymychat.eth            dummy creator, synthetic
└── reviewer.buymychat.eth             Review Panel persona, synthetic
```

Enhanced Access Control lets each creator's key edit only its own records. ENSIP-25 links each name to its ERC-8004 registry entry.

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

The web app has three pages (decided Dec 5). The landing page is `/`. Listings (`/listings`) is where buyers search every listing, filter by creator or project, and ask the broker across all of them; each listing has its own page (`/l/<name>`) with its ENS records, its graph and the Ask and Buy pack buttons. Sell (`/sell`) is where a creator gets set up, uploads chats, reviews and publishes them, and sees their listings and sales. Wallet setup (connect MetaMask, approve this browser, add HBAR) is a panel that opens when it's needed, not a page. These are being built (BMC-22, BMC-39, BMC-43, BMC-63). Upload runs in the creator's browser: files are read and rule-redacted there, and only redacted text reaches our model routes. Everything is built from one shared UI kit. One Next.js app on Vercel serves these pages and the public API under `/api`, which the CLI, the MCP, the broker and other teams' agents all call. Deployed pages read titles through the shared free functions, never node bodies. The route map and data sources are in the Linear Agent context doc, sections 7.4, 7.12 and 7.16.

## ETHGlobal rules we build around

- **Commit history:** large single commits or missing history can disqualify a project. We make small commits per issue, open a PR per issue, never squash-merge, and keep generated code in its own commit.
- **AI attribution:** every PR says where AI was used, and the README collects it into one section.
- **Specs in the repo:** our specs (Linear context doc, issues, `AGENTS.md`) are exported to `docs/specs/`.
- **Demo video:** 2 to 4 minutes, at least 720p, with a real human voice.
- **Partner prizes:** at most 3, and all of a partner's tracks count as one.

## Not building this week

- Claude.ai, ChatGPT and Cursor importers. Only the parser changes per source.
- A graph database. SQLite with FTS5 on the laptop and Postgres full-text search in the cloud are enough.
- Encryption, TEEs, refunds, disputes.
- An interview pipeline for real expert personas.

## Risks

| Risk | Mitigation |
| --- | --- |
| Creators publish sessions they don't own (employer or client code) | Publishing is opt-in per feature, needs approval and redaction, and is signed by the creator's key or a device they approved, which is their statement that they have the right to sell. This week we list only our own chats. Later: per-repo opt-in, deny by default, ownership checks |
| Transcripts contain secrets | Scanner plus human review. Nothing is published automatically |
| Web upload sends raw chats to our server | It doesn't. The browser reads the files and applies the redaction rules, and only rule-redacted text goes to `/api/model/*`. Drafts stay in the browser until the creator approves them, and a test will keep Node-only code out of the browser bundle (BMC-58) |
| A browser's device key is stolen through the page | The key never leaves the browser, pockets stay small, and the owner can revoke the device and sweep its pocket from the wallet panel (BMC-43) |
| Node bodies leak from the cloud copy | Bodies come only from paid handlers after x402 verification. The store module is server-only, the database URL lives only in Vercel env, and a test checks every free route |
| Our hosted model calls get abused | Only signed requests from creators with ENS rights, a daily token cap per creator, and the server holds the prompts, so the routes can't be used as a general OpenAI proxy |
| Selling sessions for training may conflict with model providers' terms, because they contain model outputs | Accepted on Dec 5 (BMC-50). The datasheet names the agent that produced each session, and the licence makes the buyer responsible for those terms |
| A secret or name survives redaction in a whole session | Third-party output is dropped, long output is capped, every turn gets a model review with no fallback, the leak scanner must find nothing, and the creator signs off on the file's sha256 |
| No outside buyers by Sunday | First listing is useful to other teams now. Recruit Saturday morning |
| The agent's inference can't be paid on Hedera | The broker's on-chain input is the slices it buys |
| A purchased pack might not save much | Measure it (BMC-32). Only claim what we measured |
| Fake histories or fake experts | Link to showcase pages and commits. Dummy chats and personas are labeled synthetic |
| ENSv2 on Sepolia and Blocky402's testnet token are unconfirmed | Ask at the ENS workshop Friday; confirm during the first payment test |

## After the hackathon

**Panels:** interview real founders, developers and PMs, turn each interview into a persona graph, and sell reviews per request, with the interviewee paid on every review through the same royalty path. Two or three interviews give a few named personas, not a user population, so the output says "what this persona would likely flag".
