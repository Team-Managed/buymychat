import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { DEVICE_DOMAIN, DEVICE_TYPES, revocationSigner } from "../src/approval.ts";
import { devicePath, loadOrCreateDevice, readDevice } from "../src/device.ts";
import { login, revokeThisDevice } from "../src/login.ts";
import type { FetchFn } from "../src/pocket.ts";
import { stubMirror } from "./helpers.ts";

// Throwaway test keys (Hardhat accounts 0 and 2). Never fund them.
const OWNER = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const STRANGER = privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a");
const API = "https://api.test";

test("login: the owner approves in the page, the API gets the approval, and the pocket is set up", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-login-")), "buymychat");
  const registered: unknown[] = [];
  let mirror: FetchFn = stubMirror({});
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (url === `${API}/api/devices`) {
      registered.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    }
    return mirror(url, init);
  }) as FetchFn;

  let pageUrl = "";
  const done = login({
    name: "kunal.buymychat.eth",
    apiUrl: API,
    dir,
    fetchFn,
    openBrowser: false,
    resolveName: async () => OWNER.address,
    log: (line) => { pageUrl ||= line.match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+/)?.[0] ?? ""; },
    settleMs: 0,
  });
  for (let i = 0; i < 50 && !pageUrl; i++) await new Promise((r) => setTimeout(r, 10));

  const page = await (await fetch(pageUrl)).text();
  const config = JSON.parse(page.match(/const config = (.*);\n/)![1]!);
  assert.equal(page.includes(config.code), true);
  assert.equal((await fetch(pageUrl.replace(/[0-9a-f]+$/, "wrong-token"))).status, 404);

  const device = config.device as `0x${string}`;
  const sign = (signer: typeof OWNER) =>
    signer.signTypedData({ domain: DEVICE_DOMAIN, types: DEVICE_TYPES, primaryType: "AuthorizeDevice", message: { owner: signer.address, device, expiresAt: BigInt(config.typedData.message.expiresAt) } });
  const post = (route: string, body: unknown = {}) => fetch(`${pageUrl}/${route}`, { method: "POST", body: JSON.stringify(body) });

  // The stranger doesn't hold the name's ETH address record.
  const refused = await post("approval", { owner: STRANGER.address, signature: await sign(STRANGER) });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /ETH address is/);
  assert.equal((await post("done")).status, 400); // not approved yet

  assert.equal((await post("approval", { owner: OWNER.address, signature: await sign(OWNER) })).status, 200);
  assert.equal(registered.length, 1);
  assert.equal((registered[0] as { name?: string }).name, "kunal.buymychat.eth"); // the API checks the name's ETH address
  assert.equal(readDevice({ dir })?.approval?.owner, OWNER.address);
  assert.equal((await (await post("budget", { hbar: 0.5 })).json()).to, "0x000000000000000000000000000000000000016a");
  assert.equal((await post("budget", { hbar: -1 })).status, 400);

  // The owner funded the pocket and already holds a recovery allowance, so no transaction is sent here.
  mirror = stubMirror(
    { [device.toLowerCase()]: { id: "0.0.200", tinybars: 2e8 }, [OWNER.address.toLowerCase()]: { id: "0.0.100", tinybars: 0 } },
    { "0.0.200>0.0.100": 1e14 },
  );
  assert.equal((await (await post("funded")).json()).pocket, "0.0.200");
  assert.equal((await post("done")).status, 200);
  assert.deepEqual(await done, { name: "kunal.buymychat.eth", device, owner: OWNER.address, pocket: "0.0.200", recoveryTx: null });
  assert.equal(readDevice({ dir })?.name, "kunal.buymychat.eth");
});

test("login without a name: no ENS check, the API's name for the wallet is kept, and finishing needs no pocket", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-login-")), "buymychat");
  const registered: Array<Record<string, unknown>> = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    registered.push(JSON.parse(String(init?.body)));
    // The wallet already claimed a name, so the API names it.
    return url === `${API}/api/devices` ? Response.json({ ok: true, name: "buyer.buymychat.eth" }) : new Response("no", { status: 500 });
  }) as FetchFn;
  let pageUrl = "";
  const done = login({
    apiUrl: API, dir, fetchFn, openBrowser: false,
    resolveName: async () => { throw new Error("a login without a name never reads ENS"); },
    log: (line) => { pageUrl ||= line.match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+/)?.[0] ?? ""; },
  });
  for (let i = 0; i < 50 && !pageUrl; i++) await new Promise((r) => setTimeout(r, 10));
  const config = JSON.parse((await (await fetch(pageUrl)).text()).match(/const config = (.*);\n/)![1]!);
  assert.equal(config.name, null);
  const post = (route: string, body: unknown = {}) => fetch(`${pageUrl}/${route}`, { method: "POST", body: JSON.stringify(body) });
  const signature = await OWNER.signTypedData({
    domain: DEVICE_DOMAIN, types: DEVICE_TYPES, primaryType: "AuthorizeDevice",
    message: { owner: OWNER.address, device: config.device, expiresAt: BigInt(config.typedData.message.expiresAt) },
  });
  const approved = await post("approval", { owner: OWNER.address, signature });
  assert.equal((await approved.json()).name, "buyer.buymychat.eth");
  assert.equal("name" in registered[0]!, false); // sent without a name
  assert.equal((await post("done")).status, 200); // no pocket needed
  assert.deepEqual(await done, { name: "buyer.buymychat.eth", device: config.device, owner: OWNER.address, pocket: null, recoveryTx: null });
});

test("login with claimLabel: the page signs ClaimName, the API registers the name, then the device is approved for it", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-claim-")), "buymychat");
  const claims: Array<Record<string, unknown>> = [];
  let claimed = false;
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (url === `${API}/api/names`) {
      claims.push(JSON.parse(String(init?.body)));
      claimed = true;
      return Response.json({ name: "newbie.buymychat.eth", txHash: "0xabc" });
    }
    if (url === `${API}/api/devices`) return Response.json({ ok: true });
    return stubMirror({})(url, init);
  }) as FetchFn;

  let pageUrl = "";
  login({
    claimLabel: "newbie",
    apiUrl: API,
    dir,
    fetchFn,
    openBrowser: false,
    resolveName: async () => (claimed ? OWNER.address : null), // ENS shows the name only once it's claimed
    log: () => {},
    onUrl: (url) => { pageUrl = url; },
    timeoutMs: 5_000,
  }).catch(() => {}); // never finished here: it times out after the test
  for (let i = 0; i < 50 && !pageUrl; i++) await new Promise((r) => setTimeout(r, 10));
  const post = async (route: string, body: unknown = {}) => {
    const response = await fetch(`${pageUrl}/${route}`, { method: "POST", body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };

  const config = JSON.parse((await (await fetch(pageUrl)).text()).match(/const config = (.*);\n/)![1]!);
  assert.equal(config.name, "newbie.buymychat.eth");
  assert.equal(config.claim, true);
  assert.equal((await post("claim-signature", { signature: "0x00" })).status, 400); // no claim started yet

  const { body } = await post("claim", { owner: OWNER.address });
  assert.equal(body.typedData.primaryType, "ClaimName");
  assert.equal(body.typedData.message.label, "newbie");
  const { types, primaryType, message, domain } = body.typedData;
  const signature = await OWNER.signTypedData({ domain, types: { ClaimName: types.ClaimName }, primaryType, message: { ...message, signedAt: BigInt(message.signedAt) } });
  const reply = await post("claim-signature", { signature });
  assert.deepEqual(reply, { status: 200, body: { name: "newbie.buymychat.eth", txHash: "0xabc" } });
  assert.deepEqual(claims, [{ label: "newbie", owner: OWNER.address, signedAt: Number(message.signedAt), signature }]);

  const approval = await OWNER.signTypedData({ domain: DEVICE_DOMAIN, types: DEVICE_TYPES, primaryType: "AuthorizeDevice", message: { owner: OWNER.address, device: config.device, expiresAt: BigInt(config.typedData.message.expiresAt) } });
  assert.equal((await post("approval", { owner: OWNER.address, signature: approval })).status, 200);
  assert.equal(readDevice({ dir })?.name, "newbie.buymychat.eth");
});

test("vault logout's revocation is signed by the device key and names its owner", async () => {
  const device = loadOrCreateDevice({ dir: fs.mkdtempSync(path.join(os.tmpdir(), "bmc-logout-")) });
  const approved = { ...device, approval: { owner: OWNER.address, device: device.address, expiresAt: 2_000_000_000, signature: "0x00" as const } };
  let sent: { url: string; body: Parameters<typeof revocationSigner>[0] } | undefined;
  const ok = (async (url: string, init?: RequestInit) => {
    sent = { url, body: JSON.parse(String(init?.body)) };
    return Response.json({ device: device.address, revokedAt: "2026-12-05T10:00:00.000Z" });
  }) as FetchFn;
  await revokeThisDevice(approved, API, ok);
  assert.equal(sent?.url, `${API}/api/devices/revoke`);
  assert.equal(sent?.body.owner, OWNER.address);
  assert.equal(await revocationSigner(sent!.body), device.address);

  const refused = (async () => Response.json({ error: "No device" }, { status: 404 })) as unknown as FetchFn;
  await assert.rejects(revokeThisDevice(approved, API, refused), /refused to remove the device: No device/);
  await assert.rejects(revokeThisDevice(device, API, ok), /never approved/);
});

test("login sets a removed device's key aside and stops, so the next login makes a new key", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-login-")), "buymychat");
  const old = loadOrCreateDevice({ dir });
  const fetchFn = (async () => Response.json({ error: "This device was removed." }, { status: 410 })) as unknown as FetchFn;
  let pageUrl = "";
  const done = login({
    name: "kunal.buymychat.eth", apiUrl: API, dir, fetchFn, openBrowser: false, resolveName: async () => OWNER.address,
    log: (line) => { pageUrl ||= line.match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+/)?.[0] ?? ""; },
  });
  const outcome = done.then(() => "resolved", (error: Error) => error.message);
  for (let i = 0; i < 50 && !pageUrl; i++) await new Promise((r) => setTimeout(r, 10));
  const config = JSON.parse((await (await fetch(pageUrl)).text()).match(/const config = (.*);\n/)![1]!);
  const signature = await OWNER.signTypedData({
    domain: DEVICE_DOMAIN, types: DEVICE_TYPES, primaryType: "AuthorizeDevice",
    message: { owner: OWNER.address, device: old.address, expiresAt: BigInt(config.typedData.message.expiresAt) },
  });
  const reply = await fetch(`${pageUrl}/approval`, { method: "POST", body: JSON.stringify({ owner: OWNER.address, signature }) });
  assert.equal(reply.status, 400);
  assert.match(await outcome, /removed by its owner/);
  assert.equal(readDevice({ dir }), null); // set aside, not deleted
  assert.ok(fs.readdirSync(path.dirname(devicePath({ dir }))).some((f) => f.startsWith("cli.removed-")));
  assert.notEqual(loadOrCreateDevice({ dir }).address, old.address);
});

test("a device connected without a name picks up its wallet's name from the API, and a named device never asks (BMC-90)", async () => {
  const { pickUpName } = await import("../src/login.ts");
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bmc-pickup-")), "buymychat");
  const device = loadOrCreateDevice({ dir });
  const approval = { owner: OWNER.address, device: device.address, expiresAt: 2_000_000_000, signature: "0x00" as const };
  const { saveDevice } = await import("../src/device.ts");
  saveDevice({ ...device, approval }, { dir });
  let asked = 0;
  const fetchFn = (async (url: string, init?: RequestInit) => {
    asked++;
    assert.equal(url, `${API}/api/devices`);
    assert.equal("name" in JSON.parse(String(init?.body)), false); // the stored approval alone, no new signature
    return Response.json({ name: "buyer.buymychat.eth" });
  }) as FetchFn;
  assert.equal((await pickUpName(`${API}/`, { dir, fetchFn }))?.name, "buyer.buymychat.eth");
  assert.equal(readDevice({ dir })?.name, "buyer.buymychat.eth");
  await pickUpName(API, { dir, fetchFn });
  assert.equal(asked, 1); // named now, so no second request
  // No device, or an API that's down, changes nothing.
  assert.equal(await pickUpName(API, { dir: path.join(dir, "none"), fetchFn }), null);
});
