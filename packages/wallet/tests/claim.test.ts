import test from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { CLAIM_TYPES, claimSigner, DEVICE_DOMAIN } from "../src/approval.ts";

// Throwaway test keys (Hardhat accounts 0 and 1). Never fund them.
const WALLET = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const OTHER = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");

const signedAt = 1_765_000_000;
const sign = (signer = WALLET, label = "alice") =>
  signer.signTypedData({ domain: DEVICE_DOMAIN, types: CLAIM_TYPES, primaryType: "ClaimName", message: { label, owner: WALLET.address, signedAt: BigInt(signedAt) } });

test("claimSigner recovers the wallet that signed ClaimName", async () => {
  const signature = await sign();
  assert.equal(await claimSigner({ label: "alice", owner: WALLET.address, signedAt, signature }), WALLET.address);
});

test("a claim signed for another label or by another wallet doesn't recover to the owner", async () => {
  const forBob = await sign(WALLET, "bob");
  assert.notEqual(await claimSigner({ label: "alice", owner: WALLET.address, signedAt, signature: forBob }), WALLET.address);
  const byOther = await sign(OTHER);
  assert.equal(await claimSigner({ label: "alice", owner: WALLET.address, signedAt, signature: byOther }), OTHER.address);
  assert.equal(await claimSigner({ label: "alice", owner: WALLET.address, signedAt, signature: "0x1234" }), null);
});
