import test from "node:test";
import assert from "node:assert/strict";
import { agentUri, agentUriName, ensip25Key } from "../src/agent-identity.ts";

test("agentUriName reads back the name, and rejects other URIs", () => {
  assert.equal(agentUriName(agentUri("broker.buymychat.eth", null, "https://x.example")), "broker.buymychat.eth");
  assert.equal(agentUriName("ipfs://bafy"), null);
  assert.equal(agentUriName("data:application/json;base64,!!!"), null);
});

test("ensip25Key encodes the Hedera testnet registry as an ERC-7930 address", () => {
  // 0x0001 version, 0x0000 EVM, 0x02 + 0x0128 (chain 296), 0x14 + the 20-byte registry.
  assert.equal(ensip25Key(7n), "agent-registration[0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e][7]");
});

test("agentUri points the broker and a listing at their own routes", () => {
  const read = (uri: string) => JSON.parse(Buffer.from(uri.replace("data:application/json;base64,", ""), "base64").toString());
  const broker = read(agentUri("broker.buymychat.eth", "Asks every listing", "https://x.example"));
  assert.deepEqual(broker.services, [
    { name: "web", endpoint: "https://x.example/api/broker" },
    { name: "ENS", endpoint: "broker.buymychat.eth", version: "v1" },
  ]);
  assert.equal(broker.description, "Asks every listing");
  const listing = read(agentUri("a.kunal.buymychat.eth", null, "https://x.example"));
  assert.equal(listing.services[0].endpoint, "https://x.example/api/l/a.kunal.buymychat.eth");
  assert.equal(listing.x402Support, true);
});
