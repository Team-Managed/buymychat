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
  subgraph S["Creator's device: laptop (CLI, MCP) or browser (web upload)"]
    T["Claude Code transcripts"] --> V["Vault: parse, redact, extract"]
    V --> G[("Working graph: SQLite or IndexedDB")]
    G --> R{"Creator approves"}
    R --> P["publish, signed by the device key"]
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
  B["Buyers: web, CLI, MCP or any x402 agent"] -- "question, x402 payment" --> K
  B -- "ask or pack, x402" --> A
  K -- "find listings" --> E
  K -- "buy slices, x402" --> A
  K -- "earn and spend entries" --> L[("HCS ledger topic")]
  A -- "fork sales: 30% upstream via split contract" --> U["Upstream creator"]
  P -. "fork parent link" .-> H[("HCS lineage topic")]
```

- **Vault** reads Claude Code transcripts, strips account IDs, paths and secrets, and extracts features, decisions, dead ends and fixes into a graph. Every node keeps a link to the message it came from. Nothing is listed until the creator approves it, and publishing sends only approved content, signed by the creator's device key. Model calls for redaction and extraction go through our API (BMC-47), so creators don't need their own API key.
- **Knowledge agent** (one identity per creator: an ENS name and a payout account) answers questions and sells feature packs behind x402 from the hosted API, which reads published content from Neon. A listing stays buyable when the creator's laptop is off. Raw transcripts never leave the creator's own device, whether that's a laptop or a browser. Only sessions the creator opts in for training data are uploaded, in their strictly redacted form.
- **Broker agent** takes a buyer's question, buys only the slices it needs from knowledge agents, and returns one cited answer. It has its own Hedera account and books every earning and spend to an HCS topic. It runs in the same hosted app.
- **ENS**: each creator has an ENS name (their own Sepolia name, or a free `<label>.buymychat.eth`, BMC-59), and each listing is a subname under it, with its endpoint, price and payout account in text records.
- **Three clients, one API**: the web app, the CLI and the MCP each do onboarding, selling (training data included) and buying end to end. This is being built for Sunday (BMC-43, BMC-57 to BMC-67). In the web app, chat files are read and rule-redacted inside the browser. Every client is a device with its own small Hedera account, approved once with MetaMask. Any other agent that speaks x402 can call the API directly.
- **MCP** (BMC-23, BMC-65): one config line will give any agent tools to buy (`search`, `ask`, `buy_pack`, with a spend cap, plus `run_panel` once the Review Panel lands) and to sell (`login`, `ingest`, `review_list`, `review_set`, `publish`).

## Repo layout

| Path | What's in it |
| --- | --- |
| `packages/vault` | Transcript parser, redaction, graph extraction, `vault publish` |
| `packages/agents` | Knowledge agent, broker agent, x402, HCS ledgers, the server-only Neon store, hosted model calls |
| `packages/wallet` | Device keys, pocket accounts and x402 payments for the CLI, the MCP and the browser (`@buymychat/wallet/browser`, BMC-58) |
| `packages/governed` | ParticleCS demo: a Bloxchain account governs a name's ENS records (scripts only, BMC-55) |
| `packages/mcp` | MCP server: buyer, setup and seller tools (BMC-23, BMC-65; not built yet) |
| `apps/web` | Next.js on Vercel: the public API under `/api` (live), plus three pages: landing, listings (with each listing's own page) and sell, where creators upload, review and publish chats; wallet setup is a panel (BMC-22, BMC-39, BMC-43, BMC-63) |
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
