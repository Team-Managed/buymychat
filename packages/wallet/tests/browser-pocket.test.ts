import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { initializeBrowserPocket } from "../src/browser-pocket.ts";

test("a browser pocket made for one wallet refuses to grant its recovery allowance to another", async () => {
  const privateKey = generatePrivateKey();
  const first = privateKeyToAccount(generatePrivateKey()).address;
  const second = privateKeyToAccount(generatePrivateKey()).address;
  let fetched = false;
  const fetchFn = (async () => { fetched = true; throw new Error("no network in this test"); }) as typeof fetch;
  await assert.rejects(
    initializeBrowserPocket(
      { address: privateKeyToAccount(privateKey).address, privateKey, createdAt: new Date().toISOString(), pocketOwner: first },
      { owner: second, fetchFn },
    ),
    /created for another MetaMask account/,
  );
  assert.equal(fetched, false);
});
