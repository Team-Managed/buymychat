# x402 Paid Knowledge Proxy Starter

Minimal TypeScript HTTP handler with `/health` and `POST /api/ask`.

## Goal

Implement `src/proxy.ts` (`handleProxyRequest(request, deps)` and `createProxyHandler(deps)`) for `POST /api/ask` on Hedera testnet (`hedera:testnet`) using x402 v2:

1. Validate request JSON and non-empty `question` (`400`) before triggering a `402` challenge or payment flow.
2. Convert `deps.priceUsd` to HBAR tinybars (`asset: "0.0.0"`) using Hedera's exchange rate from `deps.getHbarRate()`.
3. Return `503` if facilitator initialization (`getSupported()`) or exchange-rate pricing fails.
4. Use x402 v2 headers (`PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`) and handle `OPTIONS /api/ask` + response CORS headers (`Access-Control-Expose-Headers`, `Access-Control-Allow-Headers`, `Access-Control-Allow-Origin`).
5. On a paid request: verify payment -> call `deps.generateAnswer(question)` -> settle payment -> return `{ ok: true, answer }` with `PAYMENT-RESPONSE`. Do not settle or return `200` if answer generation fails; do not return `200` if settlement fails.
6. Prevent payment replay: reject concurrent in-flight or already-settled duplicate `PAYMENT-SIGNATURE` headers with `409`, and release claims if a request does not complete a sale (e.g., failed verification or answer error).

## Scripts

- `npm run typecheck`
- `npm test`
