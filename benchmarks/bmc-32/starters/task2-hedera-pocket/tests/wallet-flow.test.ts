import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFundTxParams,
  buildRefillBudgetCall,
  connectHederaWallet,
  submitAndWaitNextReady,
  type Eip1193Provider,
} from "../src/wallet-flow.ts";

test("wallet-flow exports are callable", async () => {
  const provider: Eip1193Provider = {
    async request() {
      return null;
    },
  };
  assert.equal(typeof connectHederaWallet, "function");
  assert.equal(typeof buildFundTxParams, "function");
  assert.equal(typeof buildRefillBudgetCall, "function");
  assert.equal(typeof submitAndWaitNextReady, "function");
  assert.ok(provider);
});
