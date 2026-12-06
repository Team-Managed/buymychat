import test from "node:test";
import assert from "node:assert/strict";
import { createDeviceAuthService, getDeviceAuthDomain } from "../src/device-auth.ts";

test("device-auth starter exports are callable", () => {
  assert.equal(typeof getDeviceAuthDomain, "function");
  assert.equal(typeof createDeviceAuthService, "function");
});
