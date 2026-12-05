import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { closeBrowserPocket, initializeBrowserPocket, topUpFromBudget } from "../src/browser-pocket.ts";
import type { BrowserDevice } from "../src/device-browser.ts";
import { stubMirror } from "./helpers.ts";

const OWNER = "0x99230d725DaEFb3571917661755feBB309822ECb";

function connectedDevice(): BrowserDevice {
  const privateKey = generatePrivateKey();
  const address = privateKeyToAccount(privateKey).address;
  return { privateKey, address, createdAt: new Date().toISOString(), approval: { owner: OWNER, device: address, expiresAt: 2_000_000_000, signature: "0x00" } };
}

test("a browser pocket made for one wallet refuses to grant its recovery allowance to another", async () => {
  const privateKey = generatePrivateKey();
  const first = privateKeyToAccount(generatePrivateKey()).address;
  const second = privateKeyToAccount(generatePrivateKey()).address;
  let fetched = false;
  const fetchFn = (async () => { fetched = true; throw new Error("no network in this test"); }) as typeof fetch;
  await assert.rejects(
    initializeBrowserPocket(
      { address: privateKeyToAccount(privateKey).address, privateKey, createdAt: new Date().toISOString(), pocketOwner: first },
      { owner: second, fetchFn },
    ),
    /created for another MetaMask account/,
  );
  assert.equal(fetched, false);
});

test("topping up from the budget stays inside it and says why before sending anything", async () => {
  const device = connectedDevice();
  const accounts = { [device.address.toLowerCase()]: { id: "0.0.200", tinybars: 1e8 }, [OWNER.toLowerCase()]: { id: "0.0.100", tinybars: 5e8 } };
  await assert.rejects(topUpFromBudget(device, 0.2, { fetchFn: stubMirror(accounts) }), /has 0 HBAR left/);
  await assert.rejects(topUpFromBudget(device, 0.6, { fetchFn: stubMirror(accounts, { "0.0.100>0.0.200": 50_000_000 }) }), /has 0.5 HBAR left/);
  await assert.rejects(topUpFromBudget(device, 0, { fetchFn: stubMirror(accounts, { "0.0.100>0.0.200": 50_000_000 }) }), /has 0.5 HBAR left/);
  await assert.rejects(topUpFromBudget(device, 0.2, { fetchFn: stubMirror({}) }), /from MetaMask first/);
});

test("disconnecting skips a pocket that's already gone, and refuses when the wallet has nowhere to receive", async () => {
  const device = connectedDevice();
  assert.equal(await closeBrowserPocket(device, { fetchFn: stubMirror({}) }), null);
  const pocketOnly = { [device.address.toLowerCase()]: { id: "0.0.200", tinybars: 1e8 } };
  await assert.rejects(closeBrowserPocket(device, { fetchFn: stubMirror(pocketOnly) }), /nowhere to return the HBAR/);
});
