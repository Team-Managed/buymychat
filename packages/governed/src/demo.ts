import { BaseError, decodeErrorResult, encodeAbiParameters, encodeFunctionData, keccak256, parseAbiParameters, toBytes, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { ABIS, ALL_ERROR_ABI, GuardController } from "@bloxchain/sdk";
import { DNS_NAME, PAYOUT } from "./ens.ts";
import { sign, submit } from "./meta.ts";
import { HANDLER, SET_ADDRESS, SET_TEXT } from "./permissions.ts";
import { feeCap, keys, NAME, pub, readState, saveState, txUrl, wallet } from "./sepolia.ts";

// Step 4 (BMC-55): the demo. The device updates the listing's price record through the governed account (allowed),
// then tries to point the payout address at itself (rejected on-chain by the account: SignerNotAuthorized).
// The device holds no ETH and no ENS roles: it only signs, and the broadcaster submits.

const { broadcaster, device } = keys();
const state = readState();
const { account, resolver } = state;
if (!account || !resolver) throw new Error("Run deploy.ts, name.ts and roles.ts first.");
const broadcast = new GuardController(pub, wallet(broadcaster), account, sepolia);

const request = (selector: Hex, operation: string, params: Hex) =>
  sign(account, { signer: device, handler: HANDLER, executionSelector: selector, operationType: keccak256(toBytes(operation)), target: resolver, params });

// Allowed: a listing record.
const price = state.txs.allowed ? null : "0.04";
if (price) {
  const signed = await request(SET_TEXT, "ENS_SET_TEXT", encodeAbiParameters(parseAbiParameters("bytes, string, string"), [DNS_NAME, "eth.buymychat.price", price]));
  state.txs.allowed = await submit(20_000_000n, (options) => broadcast.requestAndApproveExecution(signed, options));
  saveState(state);
}

// Rejected: the payout record. Sent without simulation, so the rejection is a mined, failed transaction anyone can see.
if (!state.txs.rejected) {
  const signed = await request(SET_ADDRESS, "ENS_SET_ADDRESS", encodeAbiParameters(parseAbiParameters("bytes, uint256, bytes"), [DNS_NAME, 60n, device.address]));
  // Read the account's reason first (an eth_call), so the log says why it refused.
  let reason = "no revert data";
  try {
    await pub.call({ account: broadcaster.address, to: account, data: encodeFunctionData({ abi: ABIS.GuardController, functionName: "requestAndApproveExecution", args: [signed] }) });
    reason = "it would have succeeded";
  } catch (error) {
    const found = error instanceof BaseError ? error.walk((e) => typeof (e as { data?: unknown }).data === "string") : null;
    const data = (found as { data?: Hex } | null)?.data;
    if (data) reason = decodeErrorResult({ abi: ALL_ERROR_ABI, data }).errorName;
  }
  if (reason !== "SignerNotAuthorized") throw new Error(`Expected SignerNotAuthorized, got: ${reason}. Not sending.`);
  const result = await broadcast.requestAndApproveExecution(signed, { from: broadcaster.address, gas: 2_000_000n, gasPrice: await feeCap(), simulationMode: "skip" });
  const receipt = await result.wait();
  if (receipt.status !== "reverted") throw new Error(`Expected the account to reject this, but it went through: ${txUrl(result.hash)}`);
  state.txs.rejected = result.hash;
  saveState(state);
  console.log(`Rejected on-chain (${reason}): ${txUrl(result.hash)}`);
}

const result = {
  name: NAME,
  price: await pub.getEnsText({ name: NAME, key: "eth.buymychat.price" }),
  ethAddress: await pub.getEnsAddress({ name: NAME }),
  allowed: state.txs.allowed ? txUrl(state.txs.allowed) : null,
  rejected: state.txs.rejected ? txUrl(state.txs.rejected) : null,
};
console.log(JSON.stringify(result, null, 2));
if (result.ethAddress !== PAYOUT) throw new Error("The payout address changed. That must never happen.");
