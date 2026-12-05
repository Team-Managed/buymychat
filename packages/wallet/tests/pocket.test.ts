import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOrCreateDevice, readDevice, type DeviceFile } from "../src/device.ts";
import { closePocket, pocketStatus, refill, setupPocket, waitForAccount } from "../src/pocket.ts";
import { stubMirror } from "./helpers.ts";

const OWNER = "0x99230d725DaEFb3571917661755feBB309822ECb";

function approvedDevice(dir: string): DeviceFile {
  const device = loadOrCreateDevice({ dir });
  return { ...device, approval: { owner: OWNER, device: device.address, expiresAt: 2_000_000_000, signature: "0x00" } };
}

test("pocket status reads balance, refill budget and recovery allowance from the mirror node", async () => {
  const device = approvedDevice(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-pocket-")));
  const fetchFn = stubMirror(
    { [device.address.toLowerCase()]: { id: "0.0.200", tinybars: 250_000_000 }, [OWNER.toLowerCase()]: { id: "0.0.100", tinybars: 0 } },
    { "0.0.100>0.0.200": 50_000_000, "0.0.200>0.0.100": 1e14 },
  );
  assert.deepEqual(await pocketStatus(device, { fetchFn }), {
    device: device.address,
    pocket: "0.0.200",
    balanceHbar: 2.5,
    owner: OWNER,
    ownerAccount: "0.0.100",
    budgetHbar: 0.5,
    recoveryHbar: 1_000_000,
  });
  const unfunded = await pocketStatus(device, { fetchFn: stubMirror({}) });
  assert.equal(unfunded.pocket, null);
  assert.equal(unfunded.balanceHbar, 0);
});

test("waiting for an unfunded pocket gives up with a clear message", async () => {
  await assert.rejects(waitForAccount("0xabc", { fetchFn: stubMirror({}), tries: 2, delayMs: 1 }), /Fund it from MetaMask first/);
});

test("setup saves the pocket and doesn't grant a second recovery allowance", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bmc-pocket-"));
  const device = approvedDevice(dir);
  const fetchFn = stubMirror(
    { [device.address.toLowerCase()]: { id: "0.0.200", tinybars: 2e8 }, [OWNER.toLowerCase()]: { id: "0.0.100", tinybars: 0 } },
    { "0.0.200>0.0.100": 1e14 },
  );
  const result = await setupPocket(device, { dir, fetchFn });
  assert.equal(result.recoveryTx, null);
  assert.equal(readDevice({ dir })?.pocket, "0.0.200");
  await assert.rejects(setupPocket({ ...device, approval: undefined }, { dir, fetchFn }), /no owner approval/);
});

test("refill stays inside the owner's budget and says why before sending anything", async () => {
  const device = { ...approvedDevice(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-pocket-"))), pocket: "0.0.200" };
  const accounts = { [device.address.toLowerCase()]: { id: "0.0.200", tinybars: 1e8 }, [OWNER.toLowerCase()]: { id: "0.0.100", tinybars: 5e8 } };
  await assert.rejects(refill(device, 0.2, { fetchFn: stubMirror(accounts) }), /no refill budget/);
  await assert.rejects(refill(device, 0.6, { fetchFn: stubMirror(accounts, { "0.0.100>0.0.200": 50_000_000 }) }), /Only 0.5 HBAR is left/);
  await assert.rejects(refill(device, 0, { fetchFn: stubMirror(accounts) }), /positive amount/);
  await assert.rejects(refill(device, 0.2, { fetchFn: stubMirror({}) }), /no pocket yet/);
});

test("closing skips a pocket that's already gone, and refuses when the owner has nowhere to receive", async () => {
  const device = { ...approvedDevice(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-pocket-"))), pocket: "0.0.200" };
  assert.deepEqual(await closePocket(device, { fetchFn: stubMirror({}) }), { txId: null, returnedHbar: 0 });
  assert.deepEqual(await closePocket({ ...device, pocket: undefined }), { txId: null, returnedHbar: 0 });
  await assert.rejects(closePocket(device, { fetchFn: stubMirror({ "0.0.200": { id: "0.0.200", tinybars: 1e8 } }) }), /nowhere to return the money/);
});
