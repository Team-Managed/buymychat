import test from "node:test";
import assert from "node:assert/strict";
import { isAddressEqual, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { signModelCall, signPublish, type PublishBody } from "@buymychat/vault";
import { DEVICE_DOMAIN, DEVICE_TYPES } from "@buymychat/wallet/approval";
import { HttpError, verifyPublish, type ControllerCheck } from "../src/auth.ts";
import { approvedOwner, handleRegisterDevice, handleRevokeDevice, registerDevice, revokeDevice, withDevices } from "../src/devices.ts";
import { capsFromEnv, handleModelCall } from "../src/model.ts";
import { testSql } from "./helpers.ts";

// Throwaway test keys (Hardhat accounts 0, 1 and 2). Never fund them.
const OWNER_KEY: Hex = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const OWNER = privateKeyToAccount(OWNER_KEY);
const DEVICE_KEY: Hex = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const DEVICE = privateKeyToAccount(DEVICE_KEY);
const STRANGER = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");

const inDays = (days: number) => Math.floor(Date.now() / 1000) + days * 86400;

async function approve(signer = OWNER, owner = OWNER.address, expiresAt = inDays(30), name = "kunal.buymychat.eth") {
  const signature = await signer.signTypedData({
    domain: DEVICE_DOMAIN,
    types: DEVICE_TYPES,
    primaryType: "AuthorizeDevice",
    message: { owner, device: DEVICE.address, expiresAt: BigInt(expiresAt) },
  });
  return { owner, device: DEVICE.address, expiresAt, signature, name };
}

// Stands in for ENS: the owner controls kunal.buymychat.eth, and the stranger controls mallory.buymychat.eth.
const ens: ControllerCheck = async (name, signer) =>
  (name === "kunal.buymychat.eth" && isAddressEqual(signer, OWNER.address)) || (name === "mallory.buymychat.eth" && isAddressEqual(signer, STRANGER.address));
const register = (sql: Parameters<typeof registerDevice>[0], request: unknown) => registerDevice(sql, request, ens);

const body: PublishBody = {
  seller: "kunal.buymychat.eth",
  label: "x402",
  project: "",
  listing: "x402.kunal.buymychat.eth",
  synthetic: false,
  nodes: [{ id: "x402", type: "listing", title: "x402", body: "", data: {}, createdAt: "2026-12-05T10:00:00Z" }],
  edges: [],
  provenance: [],
};

const status = (code: number) => (error: unknown) => error instanceof HttpError && error.status === code;

test("a device the name's owner approved can publish; an unregistered one can't", async () => {
  const sql = await testSql();
  const isController = withDevices(ens, () => sql);
  const signed = await signPublish(body, DEVICE);
  await assert.rejects(verifyPublish(signed, { isController }), status(403));

  const stored = await register(sql, await approve());
  assert.equal(stored.owner, OWNER.address);
  assert.equal((await verifyPublish(signed, { isController })).label, "x402");
  // The owner's own key still works.
  assert.equal((await verifyPublish(await signPublish(body, OWNER), { isController })).label, "x402");
  await sql.close();
});

test("a device connects without a name, can't publish for a name its wallet doesn't hold, and learns the wallet's name", async () => {
  const sql = await testSql();
  // A buyer: no name, and the wallet has none. The device is approved and still can't sign for kunal.buymychat.eth.
  const { name: _none, ...nameless } = await approve(STRANGER, STRANGER.address);
  assert.equal((await register(sql, nameless)).name, null);
  assert.equal(await approvedOwner(sql, DEVICE.address), STRANGER.address);
  await assert.rejects(verifyPublish(await signPublish(body, DEVICE), { isController: withDevices(ens, () => sql) }), status(403));
  await sql.close();

  // A seller whose wallet claimed kunal.buymychat.eth: the reply names it, and the same device can publish as it.
  const sql2 = await testSql();
  await sql2.query("INSERT INTO name_claims (label, owner, ip_hash, tx_hash) VALUES ('kunal', $1, 'test', '0x01')", [OWNER.address.toLowerCase()]);
  const { name: _given, ...unnamed } = await approve();
  assert.equal((await register(sql2, { ...unnamed, name: "" })).name, "kunal.buymychat.eth");
  assert.equal((await verifyPublish(await signPublish(body, DEVICE), { isController: withDevices(ens, () => sql2) })).label, "x402");
  await sql2.close();
});

test("a device whose wallet has no name can't spend the model budget, and nothing reaches the model", async () => {
  const sql = await testSql();
  const { name: _none, ...nameless } = await approve(STRANGER, STRANGER.address);
  await register(sql, nameless);
  const calls: string[] = [];
  const openAi = { apiKey: "server-key", fetchFn: (async (url: string) => (calls.push(url), new Response("{}"))) as typeof fetch };
  const now = new Date();
  const deps = { sql, now, verify: { isController: withDevices(ens, () => sql) }, caps: capsFromEnv({}), openAi };
  const input = { batch: [{ turnId: "t1", text: "hello" }], publicNames: [] };
  const reply = await handleModelCall("redact", await signModelCall("kunal.buymychat.eth", "redact", input, DEVICE, now), deps);
  assert.equal(reply.status, 403);
  assert.deepEqual(calls, []);
  await sql.close();
});

test("a device connected with a name before BMC-90 keeps working, also when it connects again without one", async () => {
  const sql = await testSql();
  const isController = withDevices(ens, () => sql);
  const old = await approve(); // what every client sent before: the approval plus the name
  assert.equal((await register(sql, old)).name, "kunal.buymychat.eth");
  assert.equal((await verifyPublish(await signPublish(body, DEVICE), { isController })).label, "x402");
  const { name: _name, ...again } = old;
  assert.equal((await register(sql, again)).owner, OWNER.address); // same approval, no name: still the same owner
  assert.equal((await verifyPublish(await signPublish(body, DEVICE), { isController })).label, "x402");
  await sql.close();
});

test("a device approved by someone who doesn't control the name gets 403", async () => {
  const sql = await testSql();
  // Refused at registration: the stranger doesn't control kunal.buymychat.eth.
  await assert.rejects(register(sql, await approve(STRANGER, STRANGER.address)), status(403));
  // Registered for a name the stranger does control, the device still can't sign for kunal.buymychat.eth.
  await register(sql, await approve(STRANGER, STRANGER.address, inDays(30), "mallory.buymychat.eth"));
  await assert.rejects(verifyPublish(await signPublish(body, DEVICE), { isController: withDevices(ens, () => sql) }), status(403));
  await sql.close();
});

test("nobody can take over a registered device by signing a newer approval for its address", async () => {
  const sql = await testSql();
  await register(sql, await approve());
  await assert.rejects(register(sql, await approve(STRANGER, STRANGER.address, inDays(365), "mallory.buymychat.eth")), status(409));
  assert.equal(await approvedOwner(sql, DEVICE.address), OWNER.address);
  assert.equal((await verifyPublish(await signPublish(body, DEVICE), { isController: withDevices(ens, () => sql) })).label, "x402");
  await sql.close();
});

test("registration refuses forged, expired, too-long and malformed approvals", async () => {
  const sql = await testSql();
  await assert.rejects(register(sql, await approve(STRANGER)), status(403)); // names OWNER, signed by STRANGER
  await assert.rejects(register(sql, await approve(OWNER, OWNER.address, inDays(-1))), status(403));
  await assert.rejects(register(sql, await approve(OWNER, OWNER.address, inDays(400))), status(400));
  await assert.rejects(register(sql, { owner: OWNER.address }), status(400));
  await assert.rejects(register(sql, { ...(await approve()), name: "Not A Name" }), status(400));
  // Only a user's own <label>.buymychat.eth: not names from elsewhere, not listings, not the parent itself.
  for (const name of ["alice.eth", "x402.kunal.buymychat.eth", "buymychat.eth"]) {
    await assert.rejects(register(sql, { ...(await approve()), name }), status(400), name);
  }
  const reply = await handleRegisterDevice({ ...(await approve()), device: "not an address" }, { sql, isController: ens });
  assert.equal(reply.status, 400);
  assert.equal(await approvedOwner(sql, DEVICE.address), null);
  await sql.close();
});

test("an expired approval stops working, and an older approval can't shorten a newer one", async () => {
  const sql = await testSql();
  const soon = Math.floor(Date.now() / 1000) + 2;
  await register(sql, await approve(OWNER, OWNER.address, soon));
  assert.equal(await approvedOwner(sql, DEVICE.address), OWNER.address);
  await sql.query("UPDATE devices SET expires_at = now() - interval '1 second'"); // time passes
  assert.equal(await approvedOwner(sql, DEVICE.address), null);

  const later = await approve(OWNER, OWNER.address, inDays(60));
  await register(sql, later);
  const stored = await register(sql, await approve(OWNER, OWNER.address, inDays(30)));
  assert.equal(stored.expiresAt, new Date(later.expiresAt * 1000).toISOString());
  await sql.close();
});

async function revocation(signer = DEVICE, owner = OWNER.address, signedAt = Math.floor(Date.now() / 1000)) {
  const message = { owner, device: DEVICE.address, signedAt: BigInt(signedAt) };
  const signature = await signer.signTypedData({ domain: DEVICE_DOMAIN, types: DEVICE_TYPES, primaryType: "RevokeDevice", message });
  return { owner, device: DEVICE.address, signedAt, signature };
}

test("a removed device gets 403 and can't come back; nobody else can remove it", async () => {
  const sql = await testSql();
  const isController = withDevices(ens, () => sql);
  await register(sql, await approve());
  await assert.rejects(revokeDevice(sql, await revocation(STRANGER)), status(403)); // signed by neither device nor owner
  await assert.rejects(revokeDevice(sql, await revocation(STRANGER, STRANGER.address)), status(404)); // not their device
  await assert.rejects(revokeDevice(sql, await revocation(DEVICE, OWNER.address, Math.floor(Date.now() / 1000) - 400)), status(403));
  assert.equal(await approvedOwner(sql, DEVICE.address), OWNER.address);

  assert.equal((await handleRevokeDevice(await revocation(DEVICE), { sql })).status, 200); // vault logout
  await assert.rejects(verifyPublish(await signPublish(body, DEVICE), { isController }), status(403));
  await assert.rejects(register(sql, await approve(OWNER, OWNER.address, inDays(60))), status(410)); // tells the CLI to make a new key
  assert.equal((await revokeDevice(sql, await revocation(OWNER))).device, DEVICE.address); // the owner may remove it too
  await sql.close();
});
