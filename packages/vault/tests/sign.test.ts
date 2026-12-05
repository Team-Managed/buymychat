import test from "node:test";
import assert from "node:assert/strict";
import { recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { canonicalJson, contentHash, publishContent, SIGNED_TYPES, SIGNING_DOMAIN, signModelCall, signPublish } from "../src/sign.ts";
import type { PublishBody } from "../src/publish.ts";

// A throwaway test key (Hardhat's well-known account 0). Never fund it.
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

const body: PublishBody = {
  owner: "kunal.buymychat.eth",
  featureId: "feat",
  project: "buymychat.kunal.buymychat.eth",
  listing: "x402.kunal.buymychat.eth",
  synthetic: false,
  nodes: [{ id: "feat", type: "feature", title: "x402", body: "", data: { b: 1, a: 2 }, createdAt: "2026-12-05T10:00:00Z" }],
  edges: [],
  provenance: [],
};

test("canonicalJson ignores key order, so the server's hash matches the laptop's", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } }), '{"a":{"c":null,"d":[1,{"x":1,"y":2}]},"b":1}');
  assert.equal(contentHash({ a: 1, b: 2 }), contentHash({ b: 2, a: 1 }));
});

test("a signed publish recovers to the creator's address and covers the whole body", async () => {
  const signed = await signPublish(body, privateKeyToAccount(KEY), new Date("2026-12-05T10:00:00Z"));
  assert.equal(signed.signedAt, 1_796_464_800);
  assert.equal(signed.contentHash, contentHash(publishContent(signed)));
  const signer = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Publish",
    message: { owner: signed.owner, featureId: signed.featureId, contentHash: signed.contentHash, signedAt: BigInt(signed.signedAt) },
    signature: signed.signature,
  });
  assert.equal(signer, privateKeyToAccount(KEY).address);
  // Any change to the body changes the hash the signature covers.
  assert.notEqual(contentHash({ ...body, synthetic: true }), signed.contentHash);
});

test("a model-call signature can't be read as a publish signature", async () => {
  const call = await signModelCall("kunal.buymychat.eth", "redact", { batch: [] }, privateKeyToAccount(KEY));
  const asPublish = await recoverTypedDataAddress({
    domain: SIGNING_DOMAIN,
    types: SIGNED_TYPES,
    primaryType: "Publish",
    message: { owner: call.owner, featureId: call.task, contentHash: call.contentHash, signedAt: BigInt(call.signedAt) },
    signature: call.signature,
  });
  assert.notEqual(asPublish, privateKeyToAccount(KEY).address);
});
