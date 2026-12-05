import test from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, parseAbi } from "viem";
import { budgetCall } from "../src/owner-calls.ts";

const OWNER = "0x99230d725DaEFb3571917661755feBB309822ECb";
const DEVICE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

test("the budget call is hbarApprove(owner, device, tinybars) on the account service contract", () => {
  const call = budgetCall(OWNER, DEVICE, 0.5);
  assert.equal(call.to, "0x000000000000000000000000000000000000016a");
  assert.equal(call.data.slice(0, 10), "0xa0918464"); // the selector verified on testnet (BMC-53)
  const abi = parseAbi(["function hbarApprove(address owner, address spender, int256 amount) returns (int64)"]);
  assert.deepEqual(decodeFunctionData({ abi, data: call.data }).args, [OWNER, DEVICE, 50_000_000n]);
  assert.equal(decodeFunctionData({ abi, data: budgetCall(OWNER, DEVICE, 0).data }).args[2], 0n); // revoke
});
