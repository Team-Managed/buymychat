# Hedera Pocket Wallet Starter

Minimal TypeScript wallet-flow module for Hedera Testnet (`chainId: "0x128"`) with EIP-1193 provider support.

## Goal

Implement `src/wallet-flow.ts` with:

1. `connectHederaWallet(provider)`: Ensure Hedera Testnet (`0x128`, RPC `https://testnet.hashio.io/api`) is active on the MetaMask/EIP-1193 provider (adding it if unrecognized) and return the connected account address without triggering authorization/network-order rejections.
2. `buildFundTxParams(provider, from, to, amountHbar)`: Build EIP-1559 transaction parameters to fund `to` with `amountHbar` HBAR (in EVM weibars) such that small-balance wallets (e.g., sending 2 HBAR from a 4.5 HBAR wallet) do not fail upfront balance reservation checks against the Hedera relay.
3. `buildRefillBudgetCall(owner, spender, amountHbar)`: Build `{ to, data }` calldata granting `spender` an HBAR refill allowance (in tinybars) from `owner` without sending transaction calldata to the signer's own EOA address.
4. `submitAndWaitNextReady(provider, sendTx, checkAccountReady?, pollIntervalMs?)`: Submit the transaction, wait for receipt confirmation (failing if the receipt indicates revert/failure), wait if needed so an immediate subsequent transaction from the same account does not fail with a stale nonce, and wait for account readiness when `checkAccountReady` is supplied.

## Scripts

- `npm run typecheck`
- `npm test`
