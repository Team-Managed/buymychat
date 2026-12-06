# x402 Paid Broker Synthesis Starter

Minimal TypeScript broker orchestrator for buying knowledge slices and synthesizing one cited answer.

## Goal

Implement `runBrokerAsk(input, deps)` in `src/broker.ts`:

1. Search title matches via `deps.searchTitles(input.question)` (never rank on paid body content) and price candidate listings via `deps.priceListing(listing)` without letting unpriced matches block reachable sellable candidates.
2. Reserve sustainable broker margin rather than spending the full `brokerPriceUsd` on slices. If no sellable slices fit within budget, return `404` **before** collecting buyer payment.
3. Enforce safe payment ordering so a replayed or underfunded buyer cannot drain broker funds before buyer payment confirms. If buyer payment settles and **every** slice purchase fails, issue a refund via `deps.refundBuyer` (passing Hedera tinybar-compatible decimal string amounts) and return `503`.
4. Synthesize purchased slices via `deps.mergeSlices` with a bounded timeout (default <= 20s unless overridden by `deps.mergeTimeoutMs`), falling back cleanly to formatted purchased slices if synthesis times out or fails.
5. Keep only `[node:<id>]` citations actually present in purchased slices, and ensure synthetic content always carries a `[Synthetic] ` prefix.

## Scripts

- `npm run typecheck`
- `npm test`
