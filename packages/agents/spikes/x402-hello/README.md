# x402 on Hedera Testnet with Blocky402 (`BMC-11`)

Client utilities and recorded verification for the BMC-11 x402 payment proof on Hedera testnet through Blocky402.

The BMC-14 knowledge agent is the only HTTP server, implemented at `packages/agents/server.ts`. It exposes `/health`, `/listings`, `/preview`, `/ask`, and `/pack`; use `pnpm --filter @buymychat/agents start:knowledge` to run it. This folder keeps only the x402 buyer client and the original settlement notes.

## Verified Configuration

| Setting | Verified Value |
| --- | --- |
| Facilitator URL (`X402_FACILITATOR_URL`) | `https://api.testnet.blocky402.com` |
| Network identifier (CAIP-2) | `hedera:testnet` |
| Live-settled asset | HBAR (`"0.0.0"`, `8` decimals / tinybars; the original smoke test charged `100000` tinybars = `0.001` HBAR; knowledge agent prices come from ENS USD records and a cached HBAR/USD quote) |
| Default `@x402/hedera` testnet asset | USDC (`"0.0.429274"`, `6` decimals; requires buyer & recipient HTS association + testnet USDC) |
| Hedera network fee payer | Blocky402 facilitator (`0.0.7162784`), not the buyer (`payer`) |
| Supported transfer methods | `["cryptoTransfer", "transferExecutor"]` (client `ExactHederaScheme` uses `cryptoTransfer`) |
| Buyer key format | Hedera ECDSA keys (`PrivateKey.fromStringECDSA` for 64-hex / `0x...`; `PrivateKey.fromStringDer` for DER `3030...` / `302e...`) |
| Server libraries | `hono`, `@hono/node-server`, `@x402/hono` (`paymentMiddleware`, `x402ResourceServer`), `@x402/hedera/exact/server` (`ExactHederaScheme`), `@x402/core/server` (`HTTPFacilitatorClient`) |
| Client libraries | `@x402/fetch` (`wrapFetchWithPayment`, `x402Client`, `decodePaymentResponseHeader`), `@x402/hedera` (`createClientHederaSigner`, `PrivateKey`), `@x402/hedera/exact/client` (`ExactHederaScheme`) |

## Verified Testnet Settlement

- **Buyer (`payer`)**: `0.0.11712777` (`-100000` tinybars / `-0.001` HBAR)
- **Recipient (`payTo`)**: `0.0.11712677` (`+100000` tinybars / `+0.001` HBAR)
- **Facilitator (`feePayer`)**: `0.0.7162784` (`-416490` tinybars `charged_tx_fee`)
- **Transaction ID**: `0.0.7162784@1796382633.691795945`
- **HashScan**: https://hashscan.io/testnet/transaction/0.0.7162784@1796382633.691795945
- **Hedera Mirror Node**: https://testnet.mirrornode.hedera.com/api/v1/transactions/0.0.7162784-1796382633-691795945 (`result: "SUCCESS"`)

## How to Run

Fill `.env` from `.env.example` with `CREATOR_ACCOUNT_ID`, `BUYER_ACCOUNT_ID`, `BUYER_PRIVATE_KEY`, `KNOWLEDGE_AGENT_ENS`, and `X402_FACILITATOR_URL=https://api.testnet.blocky402.com`.

Start the knowledge agent in one terminal:

```powershell
pnpm --filter @buymychat/agents start:knowledge
```

The existing buyer client submits a real Hedera testnet payment after the first `402`; it retries the request and prints its settlement and HashScan URL. Do not run it to buy from this project: `AGENTS.md` prohibits funding or paying anyone to buy from us. The knowledge agent’s USD prices are converted to HBAR, so current listing prices may also exceed the client’s default 1 HBAR spend cap. A `402` challenge is the safe manual check for route pricing and payout details; a paid success response requires a separately approved external buyer.

```powershell
pnpm --filter @buymychat/agents exec node spikes/x402-hello/client.ts http://127.0.0.1:4022/pack/FEATURE_ID
```

For manual checks without submitting payment, start the server and query `/health`, `/listings`, and `/preview/:featureId` normally. Call `/pack/:featureId` with `curl.exe -i`, or `/ask` with `curl.exe -i -X POST`, and inspect the `payment-required` header on the expected `402` response. These checks verify the challenge, not a successful paid response.

## BMC-14 runtime and verification notes

- **One server:** the only HTTP server is `packages/agents/server.ts`, started with `pnpm --filter @buymychat/agents start:knowledge`. The x402 spike keeps the buyer client and historical settlement notes; it no longer starts a second server.
- **Why the first health check was misleading:** the package script starts Node with `packages/agents` as its working directory. The relative `KNOWLEDGE_GRAPH_DB_PATH=data/test-bmc25.sqlite` was therefore opened under that package, where SQLite created an empty database. `/health` only checks that the selected database can answer `SELECT 1`; it cannot prove that the expected approved graph was loaded. The server now resolves configured relative DB paths from the repository root, and the manual `/listings` and `/preview` checks returned the seeded approved feature after restart.
- **Paid-response test approach:** keep request-shape, amount-conversion, 402 headers, and payment-gating checks in automated tests with an in-memory graph and mock facilitator. To test the post-payment response without a transaction, add an explicit test-only payment verifier/settler seam and exercise it locally; never accept an unverified payment header in production. A real settlement test needs an independent buyer and must follow the project’s no-self-purchase rule.
- **Inference:** production `/ask` uses the Anthropic-backed `answerFeatureQuestion` helper required by BMC-14. Local Gemini can support development experiments, but the API contract and recorded implementation remain Anthropic-backed; no live paid answer was claimed in manual verification.

## AI assistance

Codex helped implement and review `packages/agents/server.ts` (routing, ENS lookup, pricing, and x402 integration), `packages/agents/tests/knowledge-server.test.ts` (route and payment-challenge checks), and `scripts/start-knowledge-tunnel.ps1` plus `packages/agents/src/knowledge/update-listing-url.ts` (quick tunnel startup and ENS URL update). Tyra manually exercised the public tunnel’s health, listings, preview, and 402 responses, and confirmed the seeded listing and graph data.

Tests:

```powershell
pnpm --filter @buymychat/agents typecheck
pnpm --filter @buymychat/agents test
```

## Issues Hit & Fixes (`BMC-24` Material)

1. **`@x402/core@2.33.0` default `spendControls` blocks native HBAR (`"0.0.0"`):**
   - *Symptom:* `Failed to create payment payload: All payment requirements were rejected by spendControls: only default assets or entries in spendControls.allowedAssets are allowed.`
   - *Why:* `@x402/hedera`'s `DEFAULT_ASSETS["hedera:testnet"]` only registers USDC (`0.0.429274`), not native HBAR (`0.0.0`).
   - *Fix:* Register `{ network: HEDERA_TESTNET_CAIP2, asset: HBAR_ASSET_ID, maxAmountPerPayment: "100000000" }` via `client.setSpendControls({ allowedAssets: [...] })` in [client.ts](./client.ts).
2. **Server `$` pricing cannot auto-convert to HBAR (`0.0.0`):**
   - *Symptom:* `defaultMoneyConversion` in `@x402/hedera` throws if the asset is `"0.0.0"` rather than a stablecoin token with USD conversion.
   - *Fix:* Pass explicit `AssetAmount` (`{ asset: HBAR_ASSET_ID, amount: "100000" }`) in route `accepts[].price` in [server.ts](./server.ts).
3. **Blank `X402_FACILITATOR_URL=` in `.env` triggers `ENOTFOUND x402.org`:**
   - *Symptom:* With `.env` containing an empty `X402_FACILITATOR_URL=`, `??` preserves `""` and `HTTPFacilitatorClient` falls back to `https://x402.org/facilitator`.
   - *Fix:* Trim and fall back on empty strings (`configured?.trim() || DEFAULT_FACILITATOR_URL`) and populate `X402_FACILITATOR_URL` in `.env.example`.
4. **`feePayer` is required from facilitator `/supported`:**
   - *Symptom:* `ExactHederaScheme` requires `paymentRequirements.extra.feePayer` before signing `TransferTransaction`.
   - *Fix:* Keep `syncFacilitatorOnStart = true` (default) on `@x402/hono`'s `paymentMiddleware` so `GET /supported` populates `extra.feePayer` (`0.0.7162784`) on startup/first request.
5. **Avoid duplicate `@hiero-ledger/sdk` `PrivateKey` instances:**
   - *Symptom:* Separate imports of `@hiero-ledger/sdk` can break `instanceof PrivateKey` checks inside `@x402/hedera` (`@hiero-ledger/sdk@2.90.1`).
   - *Fix:* Import `PrivateKey` directly from `@x402/hedera`.
