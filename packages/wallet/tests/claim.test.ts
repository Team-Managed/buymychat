import test from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { CLAIM_TYPES, claimSigner, DEVICE_DOMAIN } from "../src/approval.ts";
import { claimName, ClaimRefused, type ClaimStage } from "../src/claim.ts";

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

// --- claimName, the helper every client calls ---

/** Signs the typed data exactly as MetaMask receives it: after a JSON round trip. */
const metaMask = (signer = WALLET) => (typedData: unknown) => signer.signTypedData(JSON.parse(JSON.stringify(typedData)));

/** Stands in for POST /api/names: checks the claim as the server does, then answers with the given statuses in turn. */
function api(statuses: number[], seen: Array<Record<string, unknown>> = []) {
  return (async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.test/api/names");
    const body = JSON.parse(String(init.body)) as { label: string; owner: `0x${string}`; signedAt: number; signature: Hex };
    seen.push(body);
    const status = statuses.shift() ?? 200;
    if ((await claimSigner(body)) !== body.owner) return Response.json({ error: "bad signature" }, { status: 403 });
    if (status >= 400) return Response.json({ error: "alice.buymychat.eth is taken." }, { status });
    return Response.json({ name: `${body.label}.buymychat.eth`, txHash: "0xabc", ...(status === 202 ? { pending: true } : {}) }, { status });
  }) as unknown as typeof fetch;
}

test("claimName signs ClaimName in MetaMask's format and returns the name", async () => {
  const seen: Array<Record<string, unknown>> = [];
  const stages: ClaimStage[] = [];
  const claimed = await claimName({ apiUrl: "https://api.test/", label: " Alice ", owner: WALLET.address, sign: metaMask(), fetchFn: api([200], seen), onProgress: (stage) => stages.push(stage) });
  assert.deepEqual(claimed, { name: "alice.buymychat.eth", txHash: "0xabc" });
  assert.equal(seen[0]!.label, "alice");
  assert.deepEqual(stages, ["signing", "registering"]);
});

test("claimName keeps asking while the name is being mined, with the same signature", async () => {
  const seen: Array<Record<string, unknown>> = [];
  const stages: ClaimStage[] = [];
  const claimed = await claimName({ apiUrl: "https://api.test", label: "alice", owner: WALLET.address, sign: metaMask(), fetchFn: api([202, 202, 200], seen), onProgress: (stage) => stages.push(stage), pollMs: 1 });
  assert.equal(claimed.name, "alice.buymychat.eth");
  assert.equal(seen.length, 3);
  assert.equal(new Set(seen.map((body) => body.signature)).size, 1);
  assert.deepEqual(stages, ["signing", "registering", "pending", "pending"]);
});

test("claimName throws ClaimRefused with the API's status and message", async () => {
  await assert.rejects(
    claimName({ apiUrl: "https://api.test", label: "alice", owner: WALLET.address, sign: metaMask(), fetchFn: api([409]) }),
    (error) => error instanceof ClaimRefused && error.status === 409 && /taken/.test(error.message),
  );
  // Signed by the wrong account: the server's check refuses it.
  await assert.rejects(
    claimName({ apiUrl: "https://api.test", label: "alice", owner: WALLET.address, sign: metaMask(OTHER), fetchFn: api([200]) }),
    (error) => error instanceof ClaimRefused && error.status === 403,
  );
  await assert.rejects(claimName({ apiUrl: "https://api.test", label: "a b", owner: WALLET.address, sign: metaMask(), fetchFn: api([200]) }), ClaimRefused);
});
