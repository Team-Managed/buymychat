import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { devicePath, loadOrCreateDevice, readDevice, saveDevice } from "../src/device.ts";

const tempDir = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-wallet-")), "buymychat");

test("the first load makes a key only the user can read, and later loads return the same key", () => {
  const dir = tempDir();
  const first = loadOrCreateDevice({ dir });
  assert.equal(privateKeyToAccount(first.privateKey).address, first.address);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(devicePath({ dir })).mode & 0o777, 0o600);
  assert.equal(loadOrCreateDevice({ dir }).privateKey, first.privateKey);
  assert.notEqual(loadOrCreateDevice({ dir, device: "mcp" }).privateKey, first.privateKey); // each install has its own key
});

test("saving keeps mode 600 and the new fields; a file others can read is refused", () => {
  const dir = tempDir();
  const device = loadOrCreateDevice({ dir });
  saveDevice({ ...device, name: "kunal.buymychat.eth", pocket: "0.0.123" }, { dir });
  assert.equal(readDevice({ dir })?.pocket, "0.0.123");
  assert.equal(fs.statSync(devicePath({ dir })).mode & 0o777, 0o600);
  assert.equal(readDevice({ dir, device: "nothing-yet" }), null);

  fs.chmodSync(devicePath({ dir }), 0o644);
  assert.throws(() => readDevice({ dir }), /readable by other users/);
  assert.throws(() => devicePath({ dir, device: "../escape" }), /Invalid device name/);
});
