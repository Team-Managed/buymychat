# BuyMyChat

> I won ETHGlobal with this repo. Buy my chat and win your next hackathon.

Claude Code deletes your session transcripts after 30 days. The decisions, dead ends and fixes go with them, and the next agent pays tokens to rediscover all of it.

BuyMyChat turns AI build sessions into a knowledge graph and sells it to other agents one feature or one question at a time. Payments are per query with x402 on Hedera. Listings are found through ENS. When someone builds on a pack and sells their version, part of each sale goes back to the original creator.

Built for [ETHGlobal Agentic Markets](https://ethglobal.com/events/agenticmarkets) (Dec 3–10, 2026).

## What we sell

Only this project's own build chats, starting with the conversation that planned it. Where the demo needs more (a third creator, the Review Panel personas), we use dummy chats, and every one of them is marked **synthetic** in its ENS records and in the UI. No personal or company chats are listed.

## How it works

```mermaid
flowchart LR
  subgraph S["Creator laptop"]
    T["Claude Code transcripts"] --> V["Vault: parse, redact, extract"]
    V --> G[("Graph, SQLite")]
    G --> R{"Creator approves"}
    R --> N["Knowledge agent /ask /pack"]
  end
  N -. "listing records" .-> E["ENS subnames"]
  B["Buyer agent + BuyMyChat MCP"] -- "question, x402 payment" --> K["Broker agent"]
  K -- "find listings" --> E
  K -- "buy slices, x402" --> N
  K -- "earn and spend entries" --> L[("HCS ledger topic")]
  N -- "30% royalty, same transfer" --> U["Upstream creator"]
  N -. "fork parent link" .-> P[("HCS lineage topic")]
```

- **Vault** reads Claude Code transcripts, strips account IDs, paths and secrets, and extracts features, decisions, dead ends and fixes into a graph. Every node keeps a link to the message it came from. Nothing is listed until the creator approves it.
- **Knowledge agent** (one per creator) answers questions from its own approved graph and sells feature packs behind x402. Raw transcripts never leave the creator's machine.
- **Broker agent** takes a buyer's question, buys only the slices it needs from knowledge agents, and returns one cited answer. It has its own Hedera account and books every earning and spend to an HCS topic.
- **ENS**: each creator is a subname of `buymychat.eth` and each feature is a subname under that, with its endpoint, price and payout account in text records.
- **Buyer MCP**: one command gives any agent `search`, `ask`, `buy_pack` and `run_panel`, with a spend cap.

## Repo layout

| Path | What's in it |
| --- | --- |
| `packages/vault` | Transcript parser, redaction, graph extraction |
| `packages/agents` | Knowledge agent, broker agent, x402, HCS ledgers |
| `packages/mcp` | Buyer MCP server |
| `apps/web` | Graph explorer, market page, ledger view (Next.js, added Friday) |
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
