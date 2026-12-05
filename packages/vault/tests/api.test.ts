import test from "node:test";
import assert from "node:assert/strict";
import { deviceDir, readDevice, saveDevice } from "@buymychat/wallet/device";
import { privateKeyToAccount } from "viem/accounts";
import { creatorCredentials } from "../src/api.ts";
import { withTestDevice } from "./device-env.ts";

const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat account 0, test only

test("creator credentials come from the approved device file, never from .env", (t) => {
  withTestDevice(t, KEY, { BUYMYCHAT_API_URL: "https://api.test/" });
  const credentials = creatorCredentials();
  assert.equal(credentials.apiUrl, "https://api.test");
  assert.equal(credentials.owner, "kunal.buymychat.eth");
  assert.equal(credentials.account.address, privateKeyToAccount(KEY).address);
  assert.equal("privateKey" in credentials, false);

  const device = readDevice({ dir: deviceDir() })!;
  saveDevice({ ...device, approval: { ...device.approval!, expiresAt: 1 } }, { dir: deviceDir() });
  assert.throws(() => creatorCredentials(), /approval has expired/);

  saveDevice({ ...device, approval: undefined }, { dir: deviceDir() });
  assert.throws(() => creatorCredentials(), /Run: vault login/);
  delete process.env.BUYMYCHAT_API_URL;
  assert.throws(() => creatorCredentials(), /BUYMYCHAT_API_URL/);
});
