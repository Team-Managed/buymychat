import test from "node:test";
import assert from "node:assert/strict";
import { signCalls } from "../src/sign-calls.ts";

const WALLET = "0x99230d725DaEFb3571917661755feBB309822ECb";
const CALL = { to: "0x00000000000000000000000000000000000000A2", data: "0x1234" } as const;
const HASH = (n: number) => `0x${String(n).repeat(64)}` as const;

test("the signing page relays each mined transaction in order, then resolves with the hashes", async () => {
  let url = "";
  const signed = signCalls({ title: "Price <x>.alice.buymychat.eth", calls: [CALL, CALL], wallet: WALLET, openBrowser: false, log: () => {}, onUrl: (u) => (url = u) });
  while (!url) await new Promise((r) => setTimeout(r, 5));
  const post = (route: string, body: unknown) => fetch(`${url}/${route}`, { method: "POST", body: JSON.stringify(body) });

  const page = await (await fetch(url)).text();
  assert.match(page, /\\u003cx>\.alice/); // the title can't close the script tag
  assert.equal((await fetch(url.replace(/\/[^/]+$/, "/wrong-token"))).status, 404);
  assert.equal((await post("done", {})).status, 400); // nothing sent yet
  assert.equal((await post("sent", { index: 1, hash: HASH(1) })).status, 400); // out of order
  assert.equal((await post("sent", { index: 0, hash: HASH(1) })).status, 200);
  assert.equal((await post("sent", { index: 1, hash: HASH(2) })).status, 200);
  assert.equal((await post("done", {})).status, 200);
  assert.deepEqual(await signed, [HASH(1), HASH(2)]);
});

test("nothing to sign resolves at once, without a page", async () => {
  assert.deepEqual(await signCalls({ title: "x", calls: [], wallet: WALLET, openBrowser: false }), []);
});
