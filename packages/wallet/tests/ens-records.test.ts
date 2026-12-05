import test from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, parseAbi, zeroAddress, type Address } from "viem";
import {
  checkGithub,
  checkLinks,
  checkPrice,
  clearListingCalls,
  ETH_REGISTRY,
  listingRecordCalls,
  listingTexts,
  membersCalls,
  priceCalls,
  projectRecordCalls,
  RecordError,
  RETIRED_KEYS,
  type EnsChain,
} from "../src/ens-records.ts";

const WALLET: Address = "0x99230d725DaEFb3571917661755feBB309822ECb";
const OTHER: Address = "0x64a5e52b3e0412f5A094a1A810f83491fC743c5b";
const BASE = { seller: "alice.buymychat.eth", label: "x402-hedera", title: "x402 on Hedera", synthetic: false };

test("a normal listing writes every key it owns, and never a retired one", () => {
  const { listing, texts } = listingTexts({ ...BASE, askPriceUsd: "0.01", packPriceUsd: "0.25", chatsPriceUsd: "1", tags: " hedera, x402 ,", project: "buymychat.kunal.buymychat.eth", github: "Team-Managed/buymychat", links: [{ label: "Docs", url: "https://docs.example.com" }] });
  assert.equal(listing, "x402-hedera.alice.buymychat.eth");
  assert.deepEqual(texts, {
    description: "x402 on Hedera",
    url: "https://buymychat.vercel.app/api/l/x402-hedera.alice.buymychat.eth",
    "eth.buymychat.ask_price": "0.01",
    "eth.buymychat.pack_price": "0.25",
    "eth.buymychat.chats_price": "1",
    "eth.buymychat.tags": "hedera,x402",
    "eth.buymychat.synthetic": "false",
    "eth.buymychat.project": "buymychat.kunal.buymychat.eth",
    "com.github": "https://github.com/Team-Managed/buymychat",
    "eth.buymychat.links": '[{"label":"Docs","url":"https://docs.example.com/"}]',
  });
  for (const key of [...RETIRED_KEYS, "eth.buymychat.listings"]) assert.equal(key in texts, false, key);
});

test("a synthetic listing that prices only some products clears the rest, so they read as not for sale", () => {
  const { texts } = listingTexts({ ...BASE, synthetic: true, packPriceUsd: "0.5", apiUrl: "http://localhost:3000/" });
  assert.equal(texts["eth.buymychat.synthetic"], "true");
  assert.equal(texts["eth.buymychat.ask_price"], "");
  assert.equal(texts["eth.buymychat.pack_price"], "0.5");
  assert.equal(texts["eth.buymychat.chats_price"], "");
  assert.equal(texts["eth.buymychat.project"], "");
  assert.equal(texts.url, "http://localhost:3000/api/l/x402-hedera.alice.buymychat.eth");
});

test("prices, labels, repos and links are checked before anything is signed", () => {
  assert.equal(checkPrice("0.0001", "Ask"), "0.0001");
  assert.equal(checkPrice(" ", "Ask"), "");
  for (const bad of ["0", "0.00001", "-1", "1e3", "$1", "1.", "abc"]) assert.throws(() => checkPrice(bad, "Ask"), RecordError, bad);
  assert.throws(() => listingTexts({ ...BASE, label: "two.labels" }), RecordError);
  assert.throws(() => listingTexts({ ...BASE, title: " " }), RecordError);
  assert.throws(() => listingTexts({ ...BASE, seller: "alice" }), RecordError);
  assert.equal(checkGithub("https://github.com/a/b.git"), "https://github.com/a/b");
  assert.throws(() => checkGithub("https://gitlab.com/a/b"), RecordError);
  const link = (label: string, url = "https://x.dev") => ({ label, url });
  assert.throws(() => checkLinks(Array.from({ length: 6 }, (_, i) => link(`l${i}`))), RecordError);
  assert.throws(() => checkLinks([link("x".repeat(41))]), RecordError);
  assert.throws(() => checkLinks([link("Plain", "http://x.dev")]), RecordError);
  assert.throws(() => checkLinks(Array.from({ length: 5 }, (_, i) => link(`l${i}`, `https://x.dev/${"a".repeat(200)}`))), RecordError);
});

const registryAbi = parseAbi([
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setResolver(uint256 anyId, address resolver)",
]);
const resolverAbi = parseAbi(["function setText(bytes name, string key, string value)", "function multicall(bytes[] calls) returns (bytes[])"]);

/** ENSv2 as a map: registry address -> label -> what it holds. */
function fakeChain(names: Record<string, Partial<Record<"findOwner" | "getResolver" | "getSubregistry", Address>>>, registrars: Address[] = [WALLET]): EnsChain {
  return {
    readContract: (async ({ address, functionName, args }: { address: Address; functionName: string; args: unknown[] }) => {
      if (functionName === "hasRootRoles") return registrars.includes(args[1] as Address);
      if (functionName === "findExpiry") return 99n;
      if (functionName === "findTokenId") return 7n;
      return names[`${address}:${args[0]}`]?.[functionName as "findOwner"] ?? zeroAddress;
    }) as never,
  };
}
const BUYMYCHAT: Address = "0x00000000000000000000000000000000000000B0";
const ALICE_REGISTRY: Address = "0x00000000000000000000000000000000000000A1";
const ALICE_RESOLVER: Address = "0x00000000000000000000000000000000000000A2";
const aliceNames = (extra = {}) => ({
  [`${ETH_REGISTRY}:buymychat`]: { getSubregistry: BUYMYCHAT, findOwner: OTHER },
  [`${BUYMYCHAT}:alice`]: { findOwner: WALLET, getResolver: ALICE_RESOLVER, getSubregistry: ALICE_REGISTRY },
  ...extra,
});

test("a new listing is created under the seller's name with the seller's resolver, then its records set in one multicall", async () => {
  const { listing, calls } = await listingRecordCalls({ ...BASE, askPriceUsd: "0.01" }, { client: fakeChain(aliceNames()), wallet: WALLET });
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.to, ALICE_REGISTRY);
  const register = decodeFunctionData({ abi: registryAbi, data: calls[0]!.data });
  assert.equal(register.functionName, "register");
  assert.deepEqual(register.args.slice(0, 4), ["x402-hedera", WALLET, zeroAddress, ALICE_RESOLVER]);
  assert.equal(calls[1]!.to, ALICE_RESOLVER);
  const multicall = decodeFunctionData({ abi: resolverAbi, data: calls[1]!.data });
  const keys = (multicall.args[0] as `0x${string}`[]).map((c) => decodeFunctionData({ abi: resolverAbi, data: c }).args[1]);
  assert.equal(keys.length, 10);
  assert.ok(keys.includes("eth.buymychat.ask_price"));
  assert.equal(listing, "x402-hedera.alice.buymychat.eth");
});

test("an existing listing only gets its records, or its resolver when it has none; someone else's is refused", async () => {
  const mine = aliceNames({ [`${ALICE_REGISTRY}:x402-hedera`]: { findOwner: WALLET, getResolver: ALICE_RESOLVER } });
  assert.equal((await listingRecordCalls(BASE, { client: fakeChain(mine), wallet: WALLET })).calls.length, 1);
  const bare = aliceNames({ [`${ALICE_REGISTRY}:x402-hedera`]: { findOwner: WALLET } });
  const fixed = await listingRecordCalls(BASE, { client: fakeChain(bare), wallet: WALLET });
  assert.equal(decodeFunctionData({ abi: registryAbi, data: fixed.calls[0]!.data }).functionName, "setResolver");
  const theirs = aliceNames({ [`${ALICE_REGISTRY}:x402-hedera`]: { findOwner: OTHER } });
  await assert.rejects(listingRecordCalls(BASE, { client: fakeChain(theirs), wallet: WALLET }), RecordError);
  await assert.rejects(listingRecordCalls(BASE, { client: fakeChain(aliceNames(), []), wallet: WALLET }), /can't create names/);
  await assert.rejects(listingRecordCalls({ ...BASE, seller: "bob.buymychat.eth" }, { client: fakeChain(aliceNames()), wallet: WALLET }), /isn't registered/);
});

test("clearing a listing empties its records and the retired ones, and members are rewritten whole", async () => {
  const names = aliceNames({ [`${ALICE_REGISTRY}:x402-hedera`]: { findOwner: WALLET, getResolver: ALICE_RESOLVER } });
  const [clear] = await clearListingCalls("x402-hedera.alice.buymychat.eth", { client: fakeChain(names) });
  const sets = (decodeFunctionData({ abi: resolverAbi, data: clear!.data }).args[0] as `0x${string}`[]).map((c) => decodeFunctionData({ abi: resolverAbi, data: c }).args);
  assert.ok(sets.every((args) => args[2] === ""));
  assert.ok(sets.some((args) => args[1] === "eth.buymychat.hedera_account"));
  assert.deepEqual(await clearListingCalls("gone.alice.buymychat.eth", { client: fakeChain(names) }), []);

  const [price] = await priceCalls("x402-hedera.alice.buymychat.eth", { packPriceUsd: "0.3" }, { client: fakeChain(names) });
  const prices = (decodeFunctionData({ abi: resolverAbi, data: price!.data }).args[0] as `0x${string}`[]).map((c) => decodeFunctionData({ abi: resolverAbi, data: c }).args.slice(1));
  // Only the price given is written: the Ask and Chats prices stay as they are.
  assert.deepEqual(prices, [["eth.buymychat.pack_price", "0.3"]]);
  const [cleared] = await priceCalls("x402-hedera.alice.buymychat.eth", { askPriceUsd: "0.02", packPriceUsd: "" }, { client: fakeChain(names) });
  const written = (decodeFunctionData({ abi: resolverAbi, data: cleared!.data }).args[0] as `0x${string}`[]).map((c) => decodeFunctionData({ abi: resolverAbi, data: c }).args.slice(1));
  assert.deepEqual(written, [["eth.buymychat.ask_price", "0.02"], ["eth.buymychat.pack_price", ""]]); // "" stops selling the Pack
  await assert.rejects(priceCalls("x402-hedera.alice.buymychat.eth", {}, { client: fakeChain(names) }), /at least one price/);
  await assert.rejects(priceCalls("gone.alice.buymychat.eth", { askPriceUsd: "1" }, { client: fakeChain(names) }), /Publish it first/);
  await assert.rejects(priceCalls("x402-hedera.alice.buymychat.eth", { askPriceUsd: "free" }, { client: fakeChain(names) }), RecordError);

  const [members] = await membersCalls("x402-hedera.alice.buymychat.eth", ["kunal.buymychat.eth", " ", "Tyra.buymychat.eth", "kunal.buymychat.eth"], { client: fakeChain(names) });
  const [set] = (decodeFunctionData({ abi: resolverAbi, data: members!.data }).args[0] as `0x${string}`[]).map((c) => decodeFunctionData({ abi: resolverAbi, data: c }).args);
  assert.deepEqual(set!.slice(1), ["eth.buymychat.members", "kunal.buymychat.eth,tyra.buymychat.eth"]);
  await assert.rejects(membersCalls("gone.alice.buymychat.eth", ["a.eth"], { client: fakeChain(names) }), RecordError);
});

test("a project lists its creator first, and can't take a listing's name", async () => {
  const input = { seller: "alice.buymychat.eth", label: "myapp", description: "My app", members: ["bob.buymychat.eth", "alice.buymychat.eth"] };
  const made = await projectRecordCalls(input, { client: fakeChain(aliceNames()), wallet: WALLET, isListing: async () => false });
  assert.equal(made.project, "myapp.alice.buymychat.eth");
  assert.equal(made.texts["eth.buymychat.members"], "alice.buymychat.eth,bob.buymychat.eth");
  assert.equal(made.texts.url, "https://buymychat.vercel.app/api/p/myapp.alice.buymychat.eth");
  await assert.rejects(projectRecordCalls(input, { client: fakeChain(aliceNames()), wallet: WALLET, isListing: async () => true }), /already a listing/);
});
