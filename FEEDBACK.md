# Bloxchain builder feedback

From the BuyMyChat team (ETHGlobal Agentic Markets, Dec 2026). We used `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0, with the official `createx-v1.1.0` catalog on Sepolia. A governed account holds an ENS name's records, and a device role may update text records but not the payout address. Code and transaction links are in [`packages/governed`](packages/governed/README.md).

## What worked well

* **The official mint.** `getOfficialBasicMint`, `basicFactorySendGasLimit` and `cloneBloxDeterministic` gave us a predictable account address on the first try. The per-network gas overlay in `official-deployed-addresses.json` saved us from guessing the 100M send limit Sepolia needs.
* **No time lock on the meta-transaction path.** "Request and approve" executes at once, which is exactly what an agent's routine action needs. The time lock stays available for the owner's sensitive changes.
* **Inner outcomes.** `assertInnerSuccess` and `readInnerOutcomes` caught the one failure that the outer receipt hid (below). Without them we'd have thought the guard was configured.
* **Errors you can decode.** `ALL_ERROR_ABI` turned every raw revert we hit (`InvalidNonce`, `SignerNotAuthorized`) into a name.
* **`resolveHandlerForSelectors`.** It read the right `handlerForSelectors` for the request handler from the account's schema, so we didn't have to guess.

## What tripped us up

1. **A `BasicAccount` can't hold ERC-721 or ERC-1155 tokens.** `Account.fallback()` reverts `NotSupported()` for every undefined call, including `onERC1155Received`. ENSv2 names are ERC-1155 tokens, so registering our name to the account reverted with `NotSupported()`. That error doesn't say which call was unsupported, so it took a while to trace. We kept the name's token with the admin and gave the account the name's resolver instead. A documented note, or an opt-in token receiver module, would make "governed account owns the name or NFT" possible. That's a natural use case for agent identity.
2. **Gas estimates hide inner failures.** We submitted the first guard batch with viem's gas estimate. The outer transaction succeeded, but the batch inside it ran out of gas: about 7M used of a 9M limit, and the inner call's failure was caught. Estimators stop at the gas where the outer call succeeds, not where the inner work does. Sepolia also needed far more than the `GAS_ENVELOPE` figures: 8.7M gas for our guard batch (about 9× the 1M figure) and 11.4M for our role batch (about 6× the 2M figure). Defaulting to an explicit limit (the envelope times a per-network factor from the catalog), or failing the estimate when the inner call fails, would prevent this.
3. **Docs vs code.** Two places where the docs (`docs/` on GitHub) didn't match what we saw:
   * `getting-started.md` lists `NoPermission(caller)` as the revert for a missing grant. Our device, a meta-transaction signer without the grant, got `SignerNotAuthorized(signer)`.
   * The `guard-controller.md` examples sign meta-transactions with `signMessage`, and register `transfer` with execute actions only. What worked for us was the SDK's `MetaTransactionSigner` (EIP-712 typed data), and registering our selectors with both `SIGN_META_REQUEST_AND_APPROVE` and `EXECUTE_META_REQUEST_AND_APPROVE`, so that one role can sign and another submit.
4. **The handler grant is easy to miss.** A device that signs a request needs the sign action on both `requestAndApproveExecution` and the target selector. Once known, it makes sense, but the first-time path is: register the function, whitelist the target, grant the signer on the handler and on the selector, then grant the broadcaster the execute action on the selector. A single "allow role X to call selector Y on target Z" helper would cover the most common agent case.
5. **Nonces and load-balanced RPCs.** Once, signing a second request right after the first was mined read the previous nonce from a lagging RPC node, and the simulation reverted `InvalidNonce`. An option to pass the nonce explicitly to `createMetaTxParams`, or to wait for a block in the SDK, would help.
6. **The mint's pre-flight simulation.** The SDK simulates the 100M-gas mint with `eth_call`, and that failed on a public Sepolia RPC. The mint itself succeeded with `simulationMode: 'warn-only'`. Mentioning this in the mint docs would save a confusing first run.

## Would we use it again?

Yes. A device role that can only sign one function, enforced by the account rather than by our server, is the right shape for agents that act on someone's behalf. Next, we'd put the creator's main payout changes behind the time lock instead of a single owner signature.
