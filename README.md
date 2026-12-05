# BuyMyChat

> I won ETHGlobal with this repo. Buy my chat and win your next hackathon.

Claude Code deletes your session transcripts after 30 days. The decisions, dead ends and fixes go with them, and the next agent pays tokens to rediscover all of it.

BuyMyChat turns AI build sessions into a knowledge graph and sells it to other agents one feature or one question at a time. Payments are per query with x402 on Hedera. Listings are found through ENS. When someone builds on a pack and sells their version, part of each sale goes back to the original creator.

Built for [ETHGlobal Agentic Markets](https://ethglobal.com/events/agenticmarkets) (Dec 3–10, 2026).

## What we sell

BuyMyChat is an open market: any creator can sell sessions from projects they own. Each project is an ENS name that teammates can publish into under their own names, and each is paid for their own work. This week our own listings are only this project's build chats, starting with the conversation that planned it. Where the demo needs more (a third creator, the Review Panel personas), we use dummy chats, and every one of them is marked **synthetic** in its ENS records and in the UI. No personal or company chats are listed.

| Product | What the buyer gets |
| --- | --- |
| Ask | One answer to a question, cited to graph nodes |
| Feature pack | One feature's approved nodes, their links and short quotes, as JSON and as a Markdown skill |
| Training data | Whole sessions ("trajectories") as JSONL for training coding agents. Each one is strictly redacted, reviewed in full and signed off by the creator, and comes with a free datasheet. Sold under the [dataset licence](docs/licence/buymychat-dataset-v1.md) |

## How it works

```mermaid
flowchart LR
  subgraph S["Creator laptop"]
    T["Claude Code transcripts"] --> V["Vault: parse, redact, extract"]
    V --> G[("Working graph, SQLite")]
    G --> R{"Creator approves"}
    R --> P["vault publish, signed"]
  end
  subgraph C["Vercel: one Next.js app"]
    M["/api/model: gpt-6-luna"]
    A["Knowledge routes /api/l/name"]
    K["Broker /api/broker"]
  end
  V -. "rule-redacted text, not stored" .-> M
  P -- "POST /api/publish: approved nodes, edges, quotes" --> D[("Neon Postgres")]
  D --> A
  P -. "listing and fork records" .-> E["ENS subnames"]
  B["Buyer agent + BuyMyChat MCP"] -- "question, x402 payment" --> K
  K -- "find listings" --> E
  K -- "buy slices, x402" --> A
  K -- "earn and spend entries" --> L[("HCS ledger topic")]
  A -- "fork sales: 30% upstream via split contract" --> U["Upstream creator"]
  P -. "fork parent link" .-> H[("HCS lineage topic")]
```

- **Vault** reads Claude Code transcripts, strips account IDs, paths and secrets, and extracts features, decisions, dead ends and fixes into a graph. Every node keeps a link to the message it came from. Nothing is listed until the creator approves it, and `vault publish` sends only approved content, signed with the creator's key. Model calls for redaction and extraction go through our API (BMC-47), so creators don't need their own API key.
- **Knowledge agent** (one identity per creator: an ENS name and a payout account) answers questions and sells feature packs behind x402 from the hosted API, which reads published content from Neon. A listing stays buyable when the creator's laptop is off. Raw transcripts never leave the creator's machine. Only sessions the creator opts in for training data are uploaded, in their strictly redacted form.
- **Broker agent** takes a buyer's question, buys only the slices it needs from knowledge agents, and returns one cited answer. It has its own Hedera account and books every earning and spend to an HCS topic. It runs in the same hosted app.
- **ENS**: each creator is a subname of `buymychat.eth` and each feature is a subname under that, with its endpoint, price and payout account in text records.
- **Buyer MCP**: one command gives any agent `search`, `ask`, `buy_pack` and `run_panel`, with a spend cap.

## Repo layout

| Path | What's in it |
| --- | --- |
| `packages/vault` | Transcript parser, redaction, graph extraction, `vault publish` |
| `packages/agents` | Knowledge agent, broker agent, x402, HCS ledgers, the server-only Neon store, hosted model calls |
| `packages/mcp` | Buyer MCP server |
| `apps/web` | Next.js on Vercel: market, listing and agent pages, and the public API under `/api` |
| `docs/PLAN.md` | Design, prize strategy and risks |

## Getting started

Requires Node 22 or later and pnpm.

```sh
pnpm install
cp .env.example .env   # fill in your own keys locally
```

Run every build session for this project from inside this folder. Claude Code stores transcripts by folder, so the Vault reads this project's chats and nothing else.

## Status

Work is tracked in Linear, in the BuyMyChat workspace (team `BMC`). Live demo, HashScan ledger, HCS topics, ENS names and the demo video will be linked here before submission.

## AI-assisted development

Codex assisted with the BMC-43 browser wallet and purchase flow. It contributed to the listing-page purchase actions and inline buyer setup (`apps/web/components/BrowserPurchaseActions.tsx`, `BrowserBuyerSetup.tsx`, and `browser-buyer-setup.module.css`), browser wallet helpers (`apps/web/lib/browser-wallet.ts`), and browser device and pocket helpers (`packages/wallet/src/`). The former `/buy` setup page now redirects to `/listing` (`apps/web/app/buy/page.tsx`). Codex also assisted with the BMC-39 listing detail and purchase route (`apps/web/app/l/[name]/`), including live ENS record display and recent sales.

For the combined BMC-22 listing experience, Codex assisted with the real-data browse page, ENS cards, title search, and HCS broker ledger panel (`apps/web/app/listing/`, `apps/web/components/PixelMarginArt.tsx`). It also simplified the site navigation and landing page entry points (`apps/web/components/SiteChrome.tsx`, `apps/web/app/page.tsx`).

The browser UI calls the deployed Vercel APIs through `apps/web/lib/public-api.ts`: listing search and creator data use `/api/listings` and `/api/sales`, listing details use `/api/l/<name>/preview`, purchases use `/api/l/<name>/ask` and `/pack`, and the broker panel uses `/api/broker/ledger`.

For BMC-63, Codex assisted with seller setup and the creator dashboard in `apps/web/app/sell/creator-dashboard.tsx` and `creator-dashboard.module.css`, the `/sell` route in `apps/web/app/sell/page.tsx`, and routing the existing local workbench through `/sell/new` in `apps/web/app/sell/new/page.tsx`. A person should review the ENS ownership check, wallet actions, and listings and sales rendering before merge.
