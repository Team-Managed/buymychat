import test from "node:test";
import assert from "node:assert/strict";
import { deviceDir, readDevice, saveDevice } from "@buymychat/wallet/device";
import { privateKeyToAccount } from "viem/accounts";
import { sellerCredentials } from "../src/api.ts";
import { withTestDevice } from "./device-env.ts";

const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Hardhat account 0, test only

test("seller credentials come from the approved device file, never from .env", (t) => {
  withTestDevice(t, KEY, { BUYMYCHAT_API_URL: "https://api.test/" });
  const credentials = sellerCredentials();
  assert.equal(credentials.apiUrl, "https://api.test");
  assert.equal(credentials.seller, "kunal.buymychat.eth");
  assert.equal(sellerCredentials({ ...process.env, SELLER_ENS_NAME: "x402.kunal.buymychat.eth" }).seller, "x402.kunal.buymychat.eth");
  // An .env written before BMC-49 still works.
  assert.equal(sellerCredentials({ ...process.env, SELLER_ENS_NAME: undefined, CREATOR_ENS_NAME: "tyra.buymychat.eth" }).seller, "tyra.buymychat.eth");
  assert.equal(credentials.account.address, privateKeyToAccount(KEY).address);
  assert.equal("privateKey" in credentials, false);

  const device = readDevice({ dir: deviceDir() })!;
  saveDevice({ ...device, approval: { ...device.approval!, expiresAt: 1 } }, { dir: deviceDir() });
  assert.throws(() => sellerCredentials(), /approval has expired/);

  // Connected without a name (BMC-90): buying works, and selling says how to get a name.
  const { name: _name, ...nameless } = device;
  saveDevice(nameless, { dir: deviceDir() });
  assert.throws(() => sellerCredentials({ ...process.env, SELLER_ENS_NAME: undefined, CREATOR_ENS_NAME: undefined }), /Selling needs your own <label>\.buymychat\.eth name/);

  saveDevice({ ...device, approval: undefined }, { dir: deviceDir() });
  assert.throws(() => sellerCredentials(), /Run: buymychat connect/);
  delete process.env.BUYMYCHAT_API_URL;
  assert.throws(() => sellerCredentials(), /BUYMYCHAT_API_URL/);
});
