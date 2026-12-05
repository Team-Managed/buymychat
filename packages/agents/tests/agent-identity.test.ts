import test from "node:test";
import assert from "node:assert/strict";
import { agentUri } from "../src/agent-identity.ts";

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
