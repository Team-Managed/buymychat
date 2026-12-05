import test from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { isAddressEqual } from "viem";
import { signModelCall, signPublish, type PublishBody } from "@buymychat/vault";
import { ensAddressCheck, ensMembersCheck, HttpError, verifyModelCall, verifyPublish, type ControllerCheck, type EnsReader } from "../src/auth.ts";

// Throwaway test keys (Hardhat accounts 0 and 1). Never fund them.
const SELLER_KEY = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const STRANGER = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const now = new Date("2026-12-05T10:00:00Z");

// Stands in for ENS: only the seller's address controls kunal.buymychat.eth.
const isController: ControllerCheck = async (owner, signer) =>
  owner === "kunal.buymychat.eth" && isAddressEqual(signer, SELLER_KEY.address);

const body: PublishBody = {
  seller: "kunal.buymychat.eth",
  label: "x402",
  project: "buymychat.kunal.buymychat.eth",
  listing: "x402.kunal.buymychat.eth",
  synthetic: false,
  nodes: [{ id: "x402", type: "listing", title: "x402", body: "", data: {}, createdAt: "2026-12-05T10:00:00Z" }],
  edges: [],
  provenance: [],
};

const status = (code: number) => (error: unknown) => error instanceof HttpError && error.status === code;

test("verifyPublish accepts the seller's signature and rejects anything else", async () => {
  const signed = await signPublish(body, SELLER_KEY, now);
  assert.equal((await verifyPublish(signed, { isController, now })).label, "x402");

  await assert.rejects(verifyPublish(await signPublish(body, STRANGER, now), { isController, now }), status(403));
  await assert.rejects(verifyPublish({ ...signed, synthetic: true }, { isController, now }), status(400)); // body changed after signing
  await assert.rejects(verifyPublish(signed, { isController, now: new Date(now.getTime() + 301_000) }), status(403)); // too old
  // The listing is named after its label, under the seller's own name.
  for (const listing of ["x402.tyra.buymychat.eth", "other.kunal.buymychat.eth", "a.x402.kunal.buymychat.eth"]) {
    await assert.rejects(verifyPublish(await signPublish({ ...body, listing }, SELLER_KEY, now), { isController, now }), status(400));
  }
  await assert.rejects(verifyPublish({ seller: "kunal.buymychat.eth" }, { isController, now }), status(400));
  // Old clients sign owner and featureId (before BMC-79): refused as malformed.
  await assert.rejects(verifyPublish({ ...signed, owner: signed.seller, seller: undefined }, { isController, now }), status(400));
  await assert.rejects(verifyPublish(await signPublish({ ...body, project: "My App" }, SELLER_KEY, now), { isController, now }), status(400));
});

test("a seller publishes into someone else's project only when that project lists them as a member", async () => {
  const team = await signPublish({ ...body, project: "buymychat.tyra.buymychat.eth" }, SELLER_KEY, now);
  await assert.rejects(verifyPublish(team, { isController, now }), status(403));
  await assert.rejects(verifyPublish(team, { isController, now, isMember: async () => false }), status(403));
  const isMember = async (project: string, owner: string) => project === "buymychat.tyra.buymychat.eth" && owner === "kunal.buymychat.eth";
  assert.equal((await verifyPublish(team, { isController, now, isMember })).project, "buymychat.tyra.buymychat.eth");
});

test("names must be in normalized ENS form, so one seller can't get a second daily cap by changing case", async () => {
  // The stand-in ENS check accepts any casing, the way the real lookup normalizes before resolving.
  const anyCase: ControllerCheck = async (owner, signer) => isController(owner.toLowerCase(), signer);
  const shouty = await signModelCall("KUNAL.buymychat.eth", "redact", { batch: [], publicNames: [] }, SELLER_KEY, now);
  await assert.rejects(verifyModelCall(shouty, { isController: anyCase, now }), status(400));
  const mixedOwner = await signPublish({ ...body, seller: "Kunal.buymychat.eth", listing: "x402.Kunal.buymychat.eth" }, SELLER_KEY, now);
  await assert.rejects(verifyPublish(mixedOwner, { isController: anyCase, now }), status(400));
  const mixedListing = await signPublish({ ...body, label: "X402", listing: "X402.kunal.buymychat.eth" }, SELLER_KEY, now);
  await assert.rejects(verifyPublish(mixedListing, { isController: anyCase, now }), status(400));
});

test("verifyModelCall needs a seller signature over the exact input", async () => {
  const call = await signModelCall("kunal.buymychat.eth", "redact", { batch: [{ id: "t1", text: "hi" }] }, SELLER_KEY, now);
  assert.equal((await verifyModelCall(call, { isController, now })).task, "redact");
  await assert.rejects(verifyModelCall({ ...call, input: { batch: [] } }, { isController, now }), status(400));
  await assert.rejects(verifyModelCall({ ...call, task: "extract" }, { isController, now }), status(403));
  const stranger = await signModelCall("kunal.buymychat.eth", "redact", { batch: [] }, STRANGER, now);
  await assert.rejects(verifyModelCall(stranger, { isController, now }), status(403));
});

test("the ENS checks: the address record must match the signer, and members are read from a messy comma list", async () => {
  const fake = (address: string | null, members: string | null) =>
    ({ getEnsAddress: async () => address, getEnsText: async () => members }) as unknown as EnsReader;
  const seller = SELLER_KEY.address;
  assert.equal(await ensAddressCheck(fake(seller.toLowerCase(), null))("kunal.buymychat.eth", seller), true);
  assert.equal(await ensAddressCheck(fake(seller, null))("kunal.buymychat.eth", STRANGER.address), false);
  assert.equal(await ensAddressCheck(fake(null, null))("kunal.buymychat.eth", seller), false);

  // Lookups are remembered for a minute, so a run of signed calls costs one RPC call.
  let lookups = 0;
  const counting = { getEnsAddress: async () => (lookups++, seller), getEnsText: async () => null } as unknown as EnsReader;
  const cached = ensAddressCheck(counting);
  for (let i = 0; i < 5; i++) assert.equal(await cached("kunal.buymychat.eth", seller), true);
  assert.equal(lookups, 1);
  assert.equal(await ensAddressCheck(counting, 0)("kunal.buymychat.eth", seller), true);
  assert.equal(lookups, 2); // with no time to live, every call looks up again

  const members = ensMembersCheck(fake(null, " Kunal.buymychat.eth , tyra.buymychat.eth,"));
  assert.equal(await members("buymychat.tyra.buymychat.eth", "kunal.buymychat.eth"), true);
  assert.equal(await members("buymychat.tyra.buymychat.eth", "alice.eth"), false);
  assert.equal(await ensMembersCheck(fake(null, null))("buymychat.tyra.buymychat.eth", "kunal.buymychat.eth"), false);
  assert.equal(await ensMembersCheck(fake(null, ""))("buymychat.tyra.buymychat.eth", ""), false);
});
