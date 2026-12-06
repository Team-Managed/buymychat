import test from "node:test";
import assert from "node:assert/strict";
import { runBrokerAsk } from "../src/broker.ts";

test("runBrokerAsk export is callable", () => {
  assert.equal(typeof runBrokerAsk, "function");
});
