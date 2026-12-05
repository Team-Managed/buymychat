import test from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, encodeFunctionData, parseAbi } from "viem";
import {
  DEFAULT_ENS_CACHE_TTL_MS,
  DEFAULT_ENS_PARENT_NAME,
  DEFAULT_SEPOLIA_RPC_URL,
  EAC_ALL_ROLES,
  ENS_TEXT_KEYS,
  REGISTRY_ROLES,
  RESOLVER_ROLES,
  SEPOLIA_ENS_CONTRACTS,
  SUBTREE_REGISTRY_DELEGATION_ROLES,
  buildAddressSetterPayload,
  buildDataSetterPayload,
  buildDelegateResolverCalls,
  buildDeployPermissionedResolverCalldata,
  buildDeployUserRegistryCalldata,
  buildListingRecordsPreview,
  buildRecordsBatchCalls,
  buildSeedTreePlan,
  buildTextSetterPayload,
  STANDARD_READ_KEYS,
  computeResolverCoinTypeResource,
  computeResolverKeyResource,
  createEnsReadCache,
  decodeEnsip31PaymentPreference,
  deriveDeterministicSalt,
  encodeEnsip31PaymentPreference,
  encodeErc7930ChainId,
  encodeErc7930EvmAddress,
  formatEnsip25Key,
  formatEnsip28AccountKey,
  hederaEntityToEvmAddress,
  listingInputFromFeatureNode,
  ownerOptionsFromFlags,
  normalizeEnsName,
  parseAgentRecords,
  parseEnsOwnerPrivateKey,
  parseListingRecords,
  parseUsdDecimalString,
  resolveEnsRpcUrl,
  splitParentAndLabel,
} from "../src/ens.ts";

test("ENS constants and RPC URL resolution trim blanks and expose verified Sepolia contracts", () => {
  assert.equal(DEFAULT_ENS_PARENT_NAME, "buymychat.eth");
  assert.equal(SEPOLIA_ENS_CONTRACTS.ethRegistry, "0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4");
  assert.equal(
    SEPOLIA_ENS_CONTRACTS.verifiableFactory,
    "0xDa70306C98E97eCe36F997a21368e53298572991",
  );
  assert.equal(
    SEPOLIA_ENS_CONTRACTS.userRegistryImpl,
    "0x0822d199699f0a9D378617817a1439663234a126",
  );
  assert.equal(
    SEPOLIA_ENS_CONTRACTS.permissionedResolverImpl,
    "0x115eb53F0c60696633855F90b138178Fb40b2b2C",
  );
  assert.equal(ENS_TEXT_KEYS.askPrice, "eth.buymychat.ask_price");
  assert.equal(ENS_TEXT_KEYS.chatsPrice, "eth.buymychat.chats_price");
  assert.equal(ENS_TEXT_KEYS.packPrice, "eth.buymychat.pack_price");
  assert.equal(ENS_TEXT_KEYS.synthetic, "eth.buymychat.synthetic");
  assert.equal(resolveEnsRpcUrl(""), DEFAULT_SEPOLIA_RPC_URL);
  assert.equal(resolveEnsRpcUrl("   "), DEFAULT_SEPOLIA_RPC_URL);
  assert.equal(resolveEnsRpcUrl(" https://sepolia.example/rpc "), "https://sepolia.example/rpc");
});

test("normalizeEnsName and splitParentAndLabel handle subdomains and reject invalid inputs", () => {
  assert.equal(normalizeEnsName("  Kunal.BuyMyChat.ETH "), "kunal.buymychat.eth");
  assert.throws(() => normalizeEnsName("   "), /empty/i);
  assert.deepEqual(splitParentAndLabel("kunal.buymychat.eth"), {
    label: "kunal",
    parent: "buymychat.eth",
  });
  assert.deepEqual(splitParentAndLabel("x402.kunal.buymychat.eth"), {
    label: "x402",
    parent: "kunal.buymychat.eth",
  });
  assert.throws(() => splitParentAndLabel("eth"), /parent/i);
});

test("ENSIP-25, ENSIP-28, ENSIP-31, and ERC-7930 encoders match specification formats", () => {
  assert.equal(
    hederaEntityToEvmAddress("0.0.11712677"),
    "0x0000000000000000000000000000000000b2B8A5",
  );
  assert.throws(() => hederaEntityToEvmAddress("invalid"), /hedera/i);

  assert.equal(encodeErc7930ChainId(296), "0x0001000002012800");
  assert.equal(
    encodeErc7930EvmAddress(1, "0x8004a169fb4a3325136EB29fA0ceB6D2e539a432"),
    "0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432",
  );

  assert.equal(
    formatEnsip25Key("0x000100000101148004a169fb4a3325136EB29fA0ceB6D2e539a432", "42"),
    "agent-registration[0x000100000101148004a169fb4a3325136EB29fA0ceB6D2e539a432][42]",
  );
  assert.equal(formatEnsip28AccountKey(296, 0), "account[0x0001000002012800][0]");

  const usdcEvm = hederaEntityToEvmAddress("0.0.429274");
  assert.equal(usdcEvm, "0x0000000000000000000000000000000000068cDa");
  const encodedPref = encodeEnsip31PaymentPreference([
    { chainId: 296 },
    { chainId: 296, address: usdcEvm },
  ]);
  assert.deepEqual(decodeEnsip31PaymentPreference(encodedPref), [
    { chainId: 296, address: null },
    { chainId: 296, address: usdcEvm },
  ]);
});

test("parseListingRecords and parseAgentRecords extract typed fields and validate prices/synthetic flags", () => {
  assert.equal(parseUsdDecimalString("0.05"), 0.05);
  assert.equal(parseUsdDecimalString(" 12.50 "), 12.5);
  assert.equal(parseUsdDecimalString(null), null);
  assert.throws(() => parseUsdDecimalString("-1"), /invalid usd/i);
  assert.throws(() => parseUsdDecimalString("abc"), /invalid usd/i);

  const listing = parseListingRecords("x402.kunal.buymychat.eth", {
    resolver: "0x6381aC3B3595F08B2B201D0Ab0261018a6289101",
    address: "0x64a5e52b3e0412f5A094a1A810f83491fC743c5b",
    texts: {
      description: "x402 Hedera payment fixes",
      url: "https://tunnel.example.trycloudflare.com",
      "eth.buymychat.feature": "feat-x402",
      "eth.buymychat.price": "0.02",
      "eth.buymychat.pack_price": "2.50",
      "eth.buymychat.tags": "hedera, x402, blocky402",
      "eth.buymychat.synthetic": "true",
      "eth.buymychat.parent": "base.alice.buymychat.eth",
    },
  });

  assert.equal(listing.ens, "x402.kunal.buymychat.eth");
  assert.equal(listing.featureId, "feat-x402");
  assert.equal(listing.summary, "x402 Hedera payment fixes");
  assert.equal(listing.url, "https://tunnel.example.trycloudflare.com");
  assert.equal(listing.askPriceUsd, "0.02", "the old price record stands in while ask_price is missing");
  assert.equal(listing.packPriceUsd, "2.50");
  assert.equal(listing.chatsPriceUsd, null);
  assert.deepEqual(listing.tags, ["hedera", "x402", "blocky402"]);
  assert.equal(listing.synthetic, true);
  assert.equal(listing.parent, "base.alice.buymychat.eth");
  const renamed = parseListingRecords("x402.kunal.buymychat.eth", {
    resolver: null,
    address: null,
    texts: { "eth.buymychat.ask_price": "0.03", "eth.buymychat.price": "0.02", "eth.buymychat.chats_price": "5" },
  });
  assert.equal(renamed.askPriceUsd, "0.03", "ask_price wins over the old price record");
  assert.equal(renamed.chatsPriceUsd, "5");

  const agent = parseAgentRecords("kunal.buymychat.eth", {
    resolver: "0x6381aC3B3595F08B2B201D0Ab0261018a6289101",
    address: "0x64a5e52b3e0412f5A094a1A810f83491fC743c5b",
    texts: {
      description: "Kunal knowledge agent",
      url: "https://kunal.example.trycloudflare.com",
      "agent-context": "Sells BuildMyChat knowledge slices",
      "agent-endpoint[mcp]": "https://mcp.example",
      "eth.buymychat.synthetic": "false",
      "eth.buymychat.hedera_account": "0.0.11712677",
      "eth.buymychat.hedera_asset": "0.0.0",
    },
  });

  assert.equal(agent.ens, "kunal.buymychat.eth");
  assert.equal(agent.synthetic, false);
  assert.equal(agent.mcpEndpoint, "https://mcp.example");
  assert.equal(agent.hederaAccountId, "0.0.11712677");
  assert.equal(agent.hederaAssetId, "0.0.0");
});

test("createEnsReadCache caches values for 60s TTL and refreshes after expiration", async () => {
  let nowMs = 1_000_000;
  let calls = 0;
  const cache = createEnsReadCache<string | null>(DEFAULT_ENS_CACHE_TTL_MS, () => nowMs);

  const first = await cache.getOrLoad("kunal.buymychat.eth:eth.buymychat.price", async () => {
    calls++;
    return "0.02";
  });
  const second = await cache.getOrLoad("kunal.buymychat.eth:eth.buymychat.price", async () => {
    calls++;
    return "0.99";
  });
  assert.equal(first, "0.02");
  assert.equal(second, "0.02");
  assert.equal(calls, 1);

  nowMs += DEFAULT_ENS_CACHE_TTL_MS + 1;
  const third = await cache.getOrLoad("kunal.buymychat.eth:eth.buymychat.price", async () => {
    calls++;
    return "0.05";
  });
  assert.equal(third, "0.05");
  assert.equal(calls, 2);
});

test("parseEnsOwnerPrivateKey normalizes 64-hex keys and rejects invalid keys", () => {
  const raw = "ab".repeat(32);
  assert.equal(parseEnsOwnerPrivateKey(raw), `0x${raw}`);
  assert.equal(parseEnsOwnerPrivateKey(` 0x${raw} `), `0x${raw}`);
  assert.throws(() => parseEnsOwnerPrivateKey("   "), /private key/i);
  assert.throws(() => parseEnsOwnerPrivateKey("0x1234"), /private key/i);
});

test("ENSv2 role bitmaps, deterministic salts, and VerifiableFactory proxy init calldata match ABI", () => {
  assert.equal(REGISTRY_ROLES.ROLE_REGISTRAR, 1n << 0n);
  assert.equal(REGISTRY_ROLES.ROLE_SET_PARENT, 1n << 8n);
  assert.equal(REGISTRY_ROLES.ROLE_SET_SUBREGISTRY, 1n << 20n);
  assert.equal(REGISTRY_ROLES.ROLE_SET_RESOLVER, 1n << 24n);
  assert.equal(RESOLVER_ROLES.ROLE_SET_ADDRESS, 1n << 0n);
  assert.equal(RESOLVER_ROLES.ROLE_SET_TEXT, 1n << 4n);
  assert.equal(RESOLVER_ROLES.ROLE_SET_DATA, 1n << 24n);
  assert.equal(
    EAC_ALL_ROLES,
    0x1111111111111111111111111111111111111111111111111111111111111111n,
  );

  const saltA = deriveDeterministicSalt("user-registry", "BuyMyChat.eth");
  const saltB = deriveDeterministicSalt("user-registry", "buymychat.eth");
  const saltC = deriveDeterministicSalt("permissioned-resolver", "buymychat.eth");
  assert.equal(saltA, saltB);
  assert.notEqual(saltA, saltC);

  const owner = "0x64a5e52b3e0412f5A094a1A810f83491fC743c5b" as const;
  const delegate = "0x1111111111111111111111111111111111111111" as const;
  const userRegData = buildDeployUserRegistryCalldata(owner);
  const decodedReg = decodeFunctionData({
    abi: parseAbi(["function initialize((address account, uint256 roleBitmap)[] grants)"]),
    data: userRegData,
  });
  assert.equal(decodedReg.functionName, "initialize");
  assert.equal(decodedReg.args[0][0]?.account, owner);
  assert.equal(decodedReg.args[0][0]?.roleBitmap, EAC_ALL_ROLES);

  const resolverData = buildDeployPermissionedResolverCalldata([owner, delegate, owner]);
  const decodedRes = decodeFunctionData({
    abi: parseAbi(["function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)"]),
    data: resolverData,
  });
  assert.equal(decodedRes.functionName, "initialize");
  assert.equal(decodedRes.args[0].length, 2);
  assert.equal(decodedRes.args[0][0]?.account, owner);
  assert.equal(decodedRes.args[0][1]?.account, delegate);
  assert.equal(decodedRes.args[0][0]?.roleBitmap, EAC_ALL_ROLES);
  assert.deepEqual(decodedRes.args[1], []);
});

test("buildListingRecordsPreview, listingInputFromFeatureNode, and batch calls build exact records", () => {
  const input = listingInputFromFeatureNode(
    {
      id: "a5be3ce3ecb5",
      type: "feature",
      title: "x402 on Hedera with Blocky402",
      body: "What broke and how we fixed it on Hedera testnet.",
      status: "approved",
      synthetic: false,
      data: { parent: "base.alice.buymychat.eth" },
    },
    {
      agentEns: "kunal.buymychat.eth",
      priceUsd: "0.01",
      packPriceUsd: "1.50",
      url: "https://agent.trycloudflare.com",
      tags: ["hedera", "x402", "hedera"],
      hederaAccountId: "0.0.11712677",
    },
  );

  const preview = buildListingRecordsPreview(input);
  assert.equal(preview.ens, "x402-on-hedera-with-blocky402.kunal.buymychat.eth");
  assert.equal(preview.parentAgentEns, "kunal.buymychat.eth");
  assert.equal(preview.texts[ENS_TEXT_KEYS.feature], "a5be3ce3ecb5");
  assert.equal(preview.texts[ENS_TEXT_KEYS.askPrice], "0.01");
  assert.equal(preview.texts[ENS_TEXT_KEYS.packPrice], "1.50");
  assert.equal(preview.texts[ENS_TEXT_KEYS.url], "https://agent.trycloudflare.com");
  assert.equal(preview.texts[ENS_TEXT_KEYS.tags], "hedera,x402");
  assert.equal(preview.texts[ENS_TEXT_KEYS.synthetic], "false");
  assert.equal(preview.texts[ENS_TEXT_KEYS.parent], "base.alice.buymychat.eth");
  assert.equal(preview.texts[ENS_TEXT_KEYS.hederaAccount], "0.0.11712677");
  assert.ok(preview.datas["payment-preference"]);
  assert.ok(preview.datas[formatEnsip28AccountKey(296, 0)]);

  assert.throws(
    () =>
      buildListingRecordsPreview({
        ...input,
        priceUsd: "-0.5",
      }),
    /Invalid listing price/,
  );


  const batchCalls = buildRecordsBatchCalls(preview.ens, {
    texts: preview.texts,
    datas: preview.datas,
  });
  assert.equal(batchCalls.length, Object.keys(preview.texts).length + Object.keys(preview.datas).length);
  const firstCall = decodeFunctionData({
    abi: parseAbi(["function setText(bytes name, string key, string value)"]),
    data: batchCalls[0]!,
  });
  assert.equal(firstCall.functionName, "setText");
});

test("buildSeedTreePlan builds broker, tyra and kunal agents, unwraps JSON titles, and refuses missing prices", () => {
  const plan = buildSeedTreePlan({
    parentName: "buymychat.eth",
    brokerUrl: "https://broker.buymychat.example",
    brokerHederaAccountId: "0.0.11702582",
    kunalUrl: "https://kunal.buymychat.example",
    kunalHederaAccountId: "0.0.11712677",
    tyraUrl: "https://tyra.buymychat.example",
    mcpEndpoint: "https://mcp.buymychat.example/mcp",
    listings: [
      {
        id: "a5be3ce3ecb5",
        type: "feature",
        title: '{ "feature": "BMC 10 thread testing and stitcher use cases" }',
        body: "",
        status: "approved",
        synthetic: false,
        data: {},
      },
    ],
    listingOverrides: {
      priceUsd: "0.01",
      packPriceUsd: "0.25",
      tags: ["stitcher", "testing"],
    },
  });

  assert.equal(plan.parentName, "buymychat.eth");
  assert.deepEqual(
    plan.agents.map((a) => a.ens),
    [
      "broker.buymychat.eth",
      "tyra.buymychat.eth",
      "kunal.buymychat.eth",
    ],
  );

  const byEns = new Map(plan.agents.map((a) => [a.ens, a]));
  assert.equal(byEns.get("broker.buymychat.eth")?.texts[ENS_TEXT_KEYS.synthetic], "false");
  assert.equal(byEns.get("broker.buymychat.eth")?.texts[ENS_TEXT_KEYS.hederaAccount], "0.0.11702582");
  assert.equal(byEns.get("broker.buymychat.eth")?.texts[ENS_TEXT_KEYS.mcpEndpoint], "https://mcp.buymychat.example/mcp");
  assert.ok(byEns.get("broker.buymychat.eth")?.datas["payment-preference"]);

  assert.equal(byEns.get("kunal.buymychat.eth")?.dedicatedResolver, true);
  assert.equal(byEns.get("kunal.buymychat.eth")?.createSubregistry, true);
  assert.equal(byEns.get("tyra.buymychat.eth")?.dedicatedResolver, true);
  assert.equal(byEns.get("tyra.buymychat.eth")?.createSubregistry, true);
  assert.equal(byEns.get("tyra.buymychat.eth")?.texts[ENS_TEXT_KEYS.synthetic], "false");

  assert.equal(plan.listings.length, 1);
  assert.equal(
    plan.listings[0]!.ens,
    "bmc-10-thread-testing-and-stitcher-use-cases.kunal.buymychat.eth",
  );
  assert.equal(plan.listings[0]!.texts[ENS_TEXT_KEYS.feature], "a5be3ce3ecb5");
  assert.equal(plan.listings[0]!.texts[ENS_TEXT_KEYS.askPrice], "0.01");
  assert.equal(plan.listings[0]!.texts[ENS_TEXT_KEYS.packPrice], "0.25");
  assert.equal(
    plan.listings[0]!.texts[ENS_TEXT_KEYS.description],
    "BMC 10 thread testing and stitcher use cases",
  );

  assert.throws(
    () =>
      buildSeedTreePlan({
        parentName: "buymychat.eth",
        listings: [
          {
            id: "a5be3ce3ecb5",
            type: "feature",
            title: "No price feature",
            body: "Missing explicit price",
            status: "approved",
            synthetic: false,
            data: {},
          },
        ],
      }),
    /priceUsd is required/i,
  );
});

test("EAC delegation helpers encode least-privilege resolver setters, resources, and subtree registry roles", () => {
  const delegate = "0x1234567890123456789012345678901234567890" as const;

  assert.equal(
    (SUBTREE_REGISTRY_DELEGATION_ROLES & REGISTRY_ROLES.ROLE_REGISTRAR) !== 0n,
    true,
  );
  assert.equal(
    (SUBTREE_REGISTRY_DELEGATION_ROLES & REGISTRY_ROLES.ROLE_RENEW) !== 0n,
    true,
  );
  assert.equal(
    (SUBTREE_REGISTRY_DELEGATION_ROLES & REGISTRY_ROLES.ROLE_SET_RESOLVER) !== 0n,
    true,
  );
  assert.equal(
    (SUBTREE_REGISTRY_DELEGATION_ROLES & REGISTRY_ROLES.ROLE_CAN_TRANSFER_ADMIN) === 0n,
    true,
  );
  assert.equal(
    (SUBTREE_REGISTRY_DELEGATION_ROLES & REGISTRY_ROLES.ROLE_SET_PARENT) === 0n,
    true,
  );

  const priceResource = computeResolverKeyResource(ENS_TEXT_KEYS.askPrice);
  const ethCoinResource = computeResolverCoinTypeResource(60n);
  assert.ok(priceResource > 0n);
  assert.ok(ethCoinResource > 0n);
  assert.notEqual(priceResource, ethCoinResource);

  const textSetter = buildTextSetterPayload(ENS_TEXT_KEYS.askPrice);
  const decodedTextSetter = decodeFunctionData({
    abi: parseAbi(["function setText(bytes name, string key, string value)"]),
    data: textSetter,
  });
  assert.equal(decodedTextSetter.functionName, "setText");
  assert.equal(decodedTextSetter.args[1], ENS_TEXT_KEYS.askPrice);

  const dataSetter = buildDataSetterPayload("payment-preference");
  const decodedDataSetter = decodeFunctionData({
    abi: parseAbi(["function setData(bytes name, string key, bytes value)"]),
    data: dataSetter,
  });
  assert.equal(decodedDataSetter.functionName, "setData");
  assert.equal(decodedDataSetter.args[1], "payment-preference");

  const addrSetter = buildAddressSetterPayload(60n);
  const decodedAddrSetter = decodeFunctionData({
    abi: parseAbi(["function setAddress(bytes name, uint256 coinType, bytes addressBytes)"]),
    data: addrSetter,
  });
  assert.equal(decodedAddrSetter.functionName, "setAddress");
  assert.equal(decodedAddrSetter.args[1], 60n);

  const calls = buildDelegateResolverCalls(delegate, {
    textKeys: [ENS_TEXT_KEYS.askPrice, ENS_TEXT_KEYS.url, ENS_TEXT_KEYS.askPrice],
    dataKeys: ["payment-preference"],
    coinTypes: [60n],
  });
  assert.equal(calls.length, 4);
  const firstGrant = decodeFunctionData({
    abi: parseAbi(["function grantSetterRoles(bytes setter, address account) returns (bool)"]),
    data: calls[0]!,
  });
  assert.equal(firstGrant.functionName, "grantSetterRoles");
  assert.equal(firstGrant.args[1], delegate);

  const rootCalls = buildDelegateResolverCalls(delegate, { mode: "root" });
  assert.equal(rootCalls.length, 1);
  const rootGrant = decodeFunctionData({
    abi: parseAbi(["function grantRootRoles(uint256 roleBitmap, address account) returns (bool)"]),
    data: rootCalls[0]!,
  });
  assert.equal(rootGrant.functionName, "grantRootRoles");
  assert.equal(rootGrant.args[1], delegate);
  assert.equal((rootGrant.args[0] & RESOLVER_ROLES.ROLE_SET_TEXT) !== 0n, true);
  assert.equal((rootGrant.args[0] & RESOLVER_ROLES.ROLE_SET_DATA) !== 0n, true);
  assert.equal((rootGrant.args[0] & RESOLVER_ROLES.ROLE_SET_TEXT_ADMIN) === 0n, true);
});

test("seeded and listing URLs point at the hosted app, with no made-up endpoints", () => {
  const before = process.env.BUYMYCHAT_API_URL;
  process.env.BUYMYCHAT_API_URL = "https://app.example/";
  try {
    const plan = buildSeedTreePlan({
      parentName: "buymychat.eth",
      listings: [
        { id: "f1", type: "feature", title: "Stitcher tests", body: "", status: "approved", synthetic: false, data: {} },
      ],
      listingOverrides: { priceUsd: "0.01" },
    });
    const byEns = new Map(plan.agents.map((a) => [a.ens, a]));
    const broker = byEns.get("broker.buymychat.eth")!;
    assert.equal(broker.texts[ENS_TEXT_KEYS.url], "https://app.example/api/broker");
    assert.equal(broker.texts[ENS_TEXT_KEYS.mcpEndpoint], undefined);
    assert.equal(broker.texts[ENS_TEXT_KEYS.agentContext], undefined);
    assert.equal(byEns.get("kunal.buymychat.eth")!.texts[ENS_TEXT_KEYS.url], "https://app.example/api/listings?seller=kunal.buymychat.eth");
    assert.equal(plan.listings[0]!.texts[ENS_TEXT_KEYS.url], "https://app.example/api/l/stitcher-tests.kunal.buymychat.eth");

    process.env.BUYMYCHAT_API_URL = "http://localhost:3000";
    assert.throws(() => buildSeedTreePlan({ parentName: "buymychat.eth" }), /must be an https URL/);
  } finally {
    if (before === undefined) delete process.env.BUYMYCHAT_API_URL;
    else process.env.BUYMYCHAT_API_URL = before;
  }
});

test("listing prices must be ones the paid routes can charge", () => {
  const listing = (priceUsd: string, packPriceUsd?: string) =>
    buildListingRecordsPreview({ featureId: "f1", title: "Stitcher tests", agentEns: "kunal.buymychat.eth", priceUsd, packPriceUsd });
  for (const bad of ["0", "0.00", "0.000000001", "1234567890", "-1", "1e3", "$0.05", ""]) {
    assert.throws(() => listing(bad), /Invalid listing price/, `price ${JSON.stringify(bad)} should be refused`);
  }
  assert.throws(() => listing("0.01", "0"), /Invalid listing pack price/);
  assert.equal(listing("0.01", "0.25").texts[ENS_TEXT_KEYS.askPrice], "0.01");
  assert.equal(listing("123456789.12345678").texts[ENS_TEXT_KEYS.askPrice], "123456789.12345678");
});

test("--owner maps a seeded name to its owner, and an owner is never used as a payout account", () => {
  const tyra = "0x000000000000000000000000000000000000dEaD";
  const options = ownerOptionsFromFlags([{ ens: "Tyra.buymychat.eth", account: tyra.toLowerCase() as `0x${string}` }], "buymychat.eth");
  assert.deepEqual(options, { tyraOwner: tyra });
  assert.throws(() => ownerOptionsFromFlags([{ ens: "someone.else.eth", account: tyra }], "buymychat.eth"), /only works for the seeded names/);

  const plan = buildSeedTreePlan({ parentName: "buymychat.eth", tyraOwner: tyra, tyraHederaAccountId: null });
  const spec = plan.agents.find((a) => a.ens === "tyra.buymychat.eth")!;
  assert.equal(spec.owner, tyra);
  assert.deepEqual(spec.datas, {}, "no payment-preference or ENSIP-28 record from a MetaMask address");
});

test("scoped EAC delegation lets a creator set project and members (Agent context 7.8)", () => {
  const delegatee = "0x000000000000000000000000000000000000dEaD";
  const calls = buildDelegateResolverCalls(delegatee);
  for (const key of [ENS_TEXT_KEYS.project, ENS_TEXT_KEYS.members]) {
    assert.ok(STANDARD_READ_KEYS.includes(key), `${key} is read and delegated`);
    const grant = encodeFunctionData({
      abi: parseAbi(["function grantSetterRoles(bytes payload, address account)"]),
      functionName: "grantSetterRoles",
      args: [buildTextSetterPayload(key), delegatee],
    });
    assert.ok(calls.includes(grant), `delegation grants setText for ${key}`);
  }
});
