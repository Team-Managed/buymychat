# x402 on Hedera Testnet with Blocky402 (`BMC-11`)

Minimal runnable spike proving an end-to-end x402 HTTP payment on Hedera testnet through Blocky402.

## Verified Configuration

| Setting | Verified Value |
| --- | --- |
| Facilitator URL (`X402_FACILITATOR_URL`) | `https://api.testnet.blocky402.com` |
| Network identifier (CAIP-2) | `hedera:testnet` |
| Live-settled asset | HBAR (`"0.0.0"`, `8` decimals / tinybars; default route charge `100000` tinybars = `0.001` HBAR) |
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

Fill `.env` from `.env.example` with `CREATOR_ACCOUNT_ID`, `BUYER_ACCOUNT_ID`, `BUYER_PRIVATE_KEY`, and `X402_FACILITATOR_URL=https://api.testnet.blocky402.com`.

Single command (starts an ephemeral server on `127.0.0.1:0`, pays `/paid`, prints settlement + HashScan URL, and closes):

```powershell
pnpm --filter @buymychat/agents exec node spikes/x402-hello/client.ts --self
```

Two-terminal mode (to inspect the initial `402` response separately):

```powershell
pnpm --filter @buymychat/agents exec node spikes/x402-hello/server.ts
pnpm --filter @buymychat/agents exec node spikes/x402-hello/client.ts http://127.0.0.1:4021/paid
```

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
