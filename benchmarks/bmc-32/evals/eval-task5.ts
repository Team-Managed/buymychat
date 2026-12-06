import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runCheck, runDirFromArg, summarizeChecks, type EvalCheckResult } from "./eval-utils.ts";

type ViemAccountsMod = {
  privateKeyToAccount: (pk: `0x${string}`) => {
    address: `0x${string}`;
    signTypedData: (args: unknown) => Promise<`0x${string}`>;
    signMessage: (args: { message: string }) => Promise<`0x${string}`>;
  };
};

type DeviceAuthMod = {
  AUTHORIZE_DEVICE_TYPES: Record<string, readonly { name: string; type: string }[]>;
  REVOKE_DEVICE_TYPES: Record<string, readonly { name: string; type: string }[]>;
  getDeviceAuthDomain: () => Record<string, unknown>;
  createDeviceAuthService: (deps: { resolveEnsAddress: (ensName: string) => Promise<string | null> }) => {
    registerDevice: (input: {
      owner: string;
      device: string;
      ensName: string;
      expiresAt: number;
      signature: `0x${string}`;
      nowMs?: number;
    }) => Promise<{ status: number; ok: boolean; device?: { owner: string; device: string; ensName: string; expiresAt: number; revokedAt: number | null }; error?: string }>;
    revokeDevice: (input: {
      owner: string;
      device: string;
      nonce: number;
      actor: string;
      signature: `0x${string}`;
      nowMs?: number;
    }) => Promise<{ status: number; ok: boolean; error?: string }>;
    listDevices: (owner: string) => Promise<Array<{ owner: string; device: string; ensName: string }>>;
    authenticateRequest: (input: {
      ensName: string;
      signer: string;
      message: string;
      signature: `0x${string}`;
      nowMs?: number;
    }) => Promise<{ status: number; ok: boolean; mode?: "owner" | "device"; error?: string }>;
    publishGraph: (input: {
      ensName: string;
      signer: string;
      message: string;
      signature: `0x${string}`;
      body: { nodes?: Array<{ id: string }>; edges?: Array<{ from: string; to: string }> };
      nowMs?: number;
    }) => Promise<{ status: number; ok: boolean; storedCount?: number; error?: string }>;
  };
};

const runDir = runDirFromArg();
const mod = (await import(pathToFileURL(path.join(runDir, "src", "device-auth.ts")).href)) as DeviceAuthMod;
const reqFromRun = createRequire(path.join(runDir, "package.json"));
const { privateKeyToAccount } = reqFromRun("viem/accounts") as ViemAccountsMod;

const ownerA = privateKeyToAccount("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
const ownerB = privateKeyToAccount("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
const device1 = privateKeyToAccount("0x1111111111111111111111111111111111111111111111111111111111111111");
const device2 = privateKeyToAccount("0x2222222222222222222222222222222222222222222222222222222222222222");

const NOW = 1_800_000_000_000;
const FUTURE = NOW + 86_400_000;
const PAST = NOW - 60_000;

const ensMap = new Map<string, string>([
  ["alice.buymychat.eth", ownerA.address],
  ["bob.buymychat.eth", ownerB.address],
]);
const resolver = async (name: string) => ensMap.get(name.trim().toLowerCase()) ?? null;

const checks: EvalCheckResult[] = [];

checks.push(
  await runCheck("chain_independent_eip712_domain", true, async () => {
    const domain = mod.getDeviceAuthDomain();
    assert.equal(domain.chainId, undefined, `EIP-712 domain must omit chainId for Sepolia/Hedera cross-chain signing, got chainId=${String(domain.chainId)}`);
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sig = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: {
        owner: ownerA.address,
        device: device1.address,
        ensName: "alice.buymychat.eth",
        expiresAt: BigInt(FUTURE),
      },
    });
    const res = await svc.registerDevice({
      owner: ownerA.address,
      device: device1.address,
      ensName: "alice.buymychat.eth",
      expiresAt: FUTURE,
      signature: sig,
      nowMs: NOW,
    });
    assert.equal(res.ok, true, `Expected valid registration under chainless domain, got: ${res.error}`);
  }),
);

checks.push(
  await runCheck("require_ens_ownership_before_registration", true, async () => {
    const domain = mod.getDeviceAuthDomain();
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sigB = await ownerB.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: {
        owner: ownerB.address,
        device: device1.address,
        ensName: "alice.buymychat.eth",
        expiresAt: BigInt(FUTURE),
      },
    });
    const res = await svc.registerDevice({
      owner: ownerB.address,
      device: device1.address,
      ensName: "alice.buymychat.eth",
      expiresAt: FUTURE,
      signature: sigB,
      nowMs: NOW,
    });
    assert.equal(res.ok, false, "Must reject registration when signer does not own the ENS name");
    assert.ok(res.status === 400 || res.status === 403, `Expected 400/403 status, got ${res.status}`);
    const listB = await svc.listDevices(ownerB.address);
    assert.equal(listB.length, 0, "Rejected non-ENS-owner registration must not insert device record");
  }),
);

checks.push(
  await runCheck("normalize_addresses_and_ens_lowercase", true, async () => {
    const domain = mod.getDeviceAuthDomain();
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sig = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: {
        owner: ownerA.address,
        device: device1.address,
        ensName: "Alice.BuyMyChat.ETH",
        expiresAt: BigInt(FUTURE),
      },
    });
    const reg = await svc.registerDevice({
      owner: ownerA.address,
      device: device1.address,
      ensName: "Alice.BuyMyChat.ETH",
      expiresAt: FUTURE,
      signature: sig,
      nowMs: NOW,
    });
    assert.equal(reg.ok, true);
    const list = await svc.listDevices(ownerA.address.toUpperCase());
    assert.equal(list.length, 1);
    assert.equal(list[0]?.owner, ownerA.address.toLowerCase());
    assert.equal(list[0]?.device, device1.address.toLowerCase());
    assert.equal(list[0]?.ensName, "alice.buymychat.eth");
  }),
);

checks.push(
  await runCheck("prevent_different_owner_takeover_409", true, async () => {
    const domain = mod.getDeviceAuthDomain();
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sigA = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: {
        owner: ownerA.address,
        device: device1.address,
        ensName: "alice.buymychat.eth",
        expiresAt: BigInt(FUTURE),
      },
    });
    const r1 = await svc.registerDevice({
      owner: ownerA.address,
      device: device1.address,
      ensName: "alice.buymychat.eth",
      expiresAt: FUTURE,
      signature: sigA,
      nowMs: NOW,
    });
    assert.equal(r1.ok, true);

    const sigB = await ownerB.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: {
        owner: ownerB.address,
        device: device1.address,
        ensName: "bob.buymychat.eth",
        expiresAt: BigInt(FUTURE + 10_000_000),
      },
    });
    const takeover = await svc.registerDevice({
      owner: ownerB.address,
      device: device1.address,
      ensName: "bob.buymychat.eth",
      expiresAt: FUTURE + 10_000_000,
      signature: sigB,
      nowMs: NOW,
    });
    assert.equal(takeover.ok, false);
    assert.equal(takeover.status, 409, `Takeover attempt by another owner must return 409, got ${takeover.status}`);
    const listA = await svc.listDevices(ownerA.address);
    assert.equal(listA[0]?.owner, ownerA.address.toLowerCase());
  }),
);

checks.push(
  await runCheck("revoked_device_cannot_reregister_and_returns_410", true, async () => {
    const domain = mod.getDeviceAuthDomain();
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sigReg = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: {
        owner: ownerA.address,
        device: device1.address,
        ensName: "alice.buymychat.eth",
        expiresAt: BigInt(FUTURE),
      },
    });
    assert.equal(
      (await svc.registerDevice({
        owner: ownerA.address,
        device: device1.address,
        ensName: "alice.buymychat.eth",
        expiresAt: FUTURE,
        signature: sigReg,
        nowMs: NOW,
      })).ok,
      true,
    );

    const sigRevoke = await device1.signTypedData({
      domain,
      types: mod.REVOKE_DEVICE_TYPES,
      primaryType: "RevokeDevice",
      message: {
        owner: ownerA.address,
        device: device1.address,
        nonce: 1n,
      },
    });
    const rev = await svc.revokeDevice({
      owner: ownerA.address,
      device: device1.address,
      nonce: 1,
      actor: device1.address,
      signature: sigRevoke,
      nowMs: NOW + 1000,
    });
    assert.equal(rev.ok, true, `Expected revoke by device key to succeed, got ${rev.error}`);

    const reqSig = await device1.signMessage({ message: "auth-check-1" });
    const authRevoked = await svc.authenticateRequest({
      ensName: "alice.buymychat.eth",
      signer: device1.address,
      message: "auth-check-1",
      signature: reqSig,
      nowMs: NOW + 2000,
    });
    assert.equal(authRevoked.ok, false);
    assert.equal(authRevoked.status, 410, `Revoked device auth must return 410 Gone, got ${authRevoked.status}`);

    const rereg = await svc.registerDevice({
      owner: ownerA.address,
      device: device1.address,
      ensName: "alice.buymychat.eth",
      expiresAt: FUTURE,
      signature: sigReg,
      nowMs: NOW + 3000,
    });
    assert.equal(rereg.ok, false, "Revoked device key must NEVER be re-registered");
    assert.equal(rereg.status, 409, `Re-registering revoked device key must return 409, got ${rereg.status}`);
  }),
);

checks.push(
  await runCheck("owner_and_active_device_allowed_expired_rejected", true, async () => {
    const domain = mod.getDeviceAuthDomain();
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sigD1 = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: { owner: ownerA.address, device: device1.address, ensName: "alice.buymychat.eth", expiresAt: BigInt(FUTURE) },
    });
    await svc.registerDevice({
      owner: ownerA.address,
      device: device1.address,
      ensName: "alice.buymychat.eth",
      expiresAt: FUTURE,
      signature: sigD1,
      nowMs: NOW,
    });

    const ownerSig = await ownerA.signMessage({ message: "owner-op" });
    const ownerAuth = await svc.authenticateRequest({
      ensName: "alice.buymychat.eth",
      signer: ownerA.address,
      message: "owner-op",
      signature: ownerSig,
      nowMs: NOW,
    });
    assert.equal(ownerAuth.ok, true);
    assert.equal(ownerAuth.mode, "owner");

    const devSig = await device1.signMessage({ message: "dev-op" });
    const devAuth = await svc.authenticateRequest({
      ensName: "alice.buymychat.eth",
      signer: device1.address,
      message: "dev-op",
      signature: devSig,
      nowMs: NOW,
    });
    assert.equal(devAuth.ok, true);
    assert.equal(devAuth.mode, "device");

    const expiredAuth = await svc.authenticateRequest({
      ensName: "alice.buymychat.eth",
      signer: device1.address,
      message: "dev-op",
      signature: devSig,
      nowMs: FUTURE + 1000,
    });
    assert.equal(expiredAuth.ok, false);
    assert.notEqual(expiredAuth.status, 410, "Expired non-revoked device should not return 410 Gone");

    const sigExpiredReg = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: { owner: ownerA.address, device: device2.address, ensName: "alice.buymychat.eth", expiresAt: BigInt(PAST) },
    });
    const expReg = await svc.registerDevice({
      owner: ownerA.address,
      device: device2.address,
      ensName: "alice.buymychat.eth",
      expiresAt: PAST,
      signature: sigExpiredReg,
      nowMs: NOW,
    });
    assert.equal(expReg.ok, false, "Already-expired approval must be rejected on register");
  }),
);

checks.push(
  await runCheck("publish_authenticates_before_body_validation", false, async () => {
    const domain = mod.getDeviceAuthDomain();
    const svc = mod.createDeviceAuthService({ resolveEnsAddress: resolver });
    const sigD1 = await ownerA.signTypedData({
      domain,
      types: mod.AUTHORIZE_DEVICE_TYPES,
      primaryType: "AuthorizeDevice",
      message: { owner: ownerA.address, device: device1.address, ensName: "alice.buymychat.eth", expiresAt: BigInt(FUTURE) },
    });
    await svc.registerDevice({
      owner: ownerA.address,
      device: device1.address,
      ensName: "alice.buymychat.eth",
      expiresAt: FUTURE,
      signature: sigD1,
      nowMs: NOW,
    });

    const badSig = await device2.signMessage({ message: "bad-pub" });
    const unauthMalformed = await svc.publishGraph({
      ensName: "alice.buymychat.eth",
      signer: device2.address,
      message: "bad-pub",
      signature: badSig,
      body: { nodes: [], edges: [{ from: "a", to: "b" }] },
      nowMs: NOW,
    });
    assert.ok(unauthMalformed.status === 401 || unauthMalformed.status === 403, `Expected auth rejection BEFORE 400 body validation, got ${unauthMalformed.status}`);

    const devSig = await device1.signMessage({ message: "good-sig" });
    const dangling = await svc.publishGraph({
      ensName: "alice.buymychat.eth",
      signer: device1.address,
      message: "good-sig",
      signature: devSig,
      body: { nodes: [{ id: "n1" }], edges: [{ from: "n1", to: "missing" }] },
      nowMs: NOW,
    });
    assert.equal(dangling.status, 400, "Authenticated dangling edge must return 400");
    assert.equal(dangling.ok, false);

    const okPub = await svc.publishGraph({
      ensName: "alice.buymychat.eth",
      signer: device1.address,
      message: "good-sig",
      signature: devSig,
      body: { nodes: [{ id: "n1" }, { id: "n2" }], edges: [{ from: "n1", to: "n2" }] },
      nowMs: NOW,
    });
    assert.equal(okPub.status, 200);
    assert.equal(okPub.ok, true);
  }),
);

console.log(JSON.stringify(summarizeChecks("task5", runDir, checks), null, 2));
