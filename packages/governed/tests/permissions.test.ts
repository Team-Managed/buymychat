import test from "node:test";
import assert from "node:assert/strict";
import { EngineBlox, TxAction } from "@bloxchain/sdk";
import { DEVICE_ROLE, deviceGrants, HANDLER, SET_ADDRESS, SET_TEXT } from "../src/permissions.ts";

test("the device may sign setText requests and nothing else; only the broadcaster submits", () => {
  const grants = deviceGrants(["0x12345678"]);
  const device = grants.filter((g) => g.role === DEVICE_ROLE).map((g) => g.permission);
  assert.deepEqual(device.map((p) => p.functionSelector).sort(), [HANDLER, SET_TEXT].sort());
  assert.ok(device.every((p) => p.grantedActionsBitmap === 1 << TxAction.SIGN_META_REQUEST_AND_APPROVE)); // sign only, never submit
  assert.ok(!grants.some((g) => g.role === DEVICE_ROLE && g.permission.functionSelector === SET_ADDRESS)); // the payout record is off limits

  const broadcaster = grants.filter((g) => g.role === EngineBlox.BROADCASTER_ROLE).map((g) => g.permission);
  assert.deepEqual(broadcaster.map((p) => p.functionSelector).sort(), [SET_ADDRESS, SET_TEXT].sort());
  assert.ok(broadcaster.every((p) => p.grantedActionsBitmap === 1 << TxAction.EXECUTE_META_REQUEST_AND_APPROVE));
});
