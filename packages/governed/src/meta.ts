import type { Address, Hex, PrivateKeyAccount } from "viem";
import { sepolia } from "viem/chains";
import { assertInnerSuccess, GuardController, MetaTransactionSigner, TxAction, type MetaTransaction, type TransactionOptions, type TransactionResult } from "@bloxchain/sdk";
import { feeCap, keys, pub, txUrl, wallet } from "./sepolia.ts";

// Every write to the governed account is one meta-transaction: a role holder signs it (EIP-712) and the broadcaster
// submits it. "Request and approve" executes at once, with no time lock.

export type Request = {
  signer: PrivateKeyAccount;
  handler: Hex;
  executionSelector: Hex;
  operationType: Hex;
  target: Address;
  params: Hex;
  gasLimit?: bigint;
};

/** Signs a request as `signer`, for the broadcaster to submit. Sign each request after the previous one is mined: nonces are sequential. */
export async function sign(account: Address, request: Request): Promise<MetaTransaction> {
  const gc = new GuardController(pub, wallet(request.signer), account, sepolia);
  const params = await gc.createMetaTxParams(account, request.handler, TxAction.SIGN_META_REQUEST_AND_APPROVE, 600n, 0n, request.signer.address);
  const unsigned = await gc.generateUnsignedMetaTransactionForNew(
    request.signer.address, request.target, 0n, request.gasLimit ?? 0n, request.operationType, request.executionSelector, request.params, params,
  );
  return new MetaTransactionSigner(pub, wallet(request.signer), account, sepolia).signMetaTransactionWithWallet(unsigned);
}

/**
 * Submits as the broadcaster, waits, and requires both the transaction and the governed call inside it to succeed.
 * Pass an explicit gas limit: estimators stop at the gas where the outer call succeeds, even when the inner call ran
 * out of gas and its failure was caught. Unused gas isn't charged, and Sepolia prices these calls about 5x the SDK's
 * GAS_ENVELOPE figures.
 */
export async function submit(gas: bigint, run: (options: TransactionOptions) => Promise<TransactionResult>): Promise<Hex> {
  const result = await run({ from: keys().broadcaster.address, gasPrice: await feeCap(), gas });
  const receipt = await result.wait();
  if (receipt.status !== "success") throw new Error(`Reverted: ${txUrl(result.hash)}`);
  assertInnerSuccess(receipt);
  // Load-balanced RPCs can answer from a node a block behind; the next signature needs this one's nonce.
  for (let i = 0; i < 15 && (await pub.getBlockNumber()) <= receipt.blockNumber; i++) await new Promise((r) => setTimeout(r, 2000));
  return result.hash;
}
