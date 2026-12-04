import test from "node:test";
import assert from "node:assert/strict";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { x402ResourceServer } from "@x402/core/server";
import { HBAR_ASSET_ID, HEDERA_TESTNET_CAIP2 } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import {
  deterministicNodeId,
  openGraphDb,
  upsertEdge,
  upsertNode,
} from "@buymychat/vault";
import {
  createKnowledgeAgentApp,
  startKnowledgeAgentServer,
  usdPriceToHbarTinybars,
} from "../server.ts";

test("GET /health is free and identifies the knowledge agent", async () => {
  const db = openGraphDb(":memory:");
  try {
    const app = createKnowledgeAgentApp({
      db,
      ens: "kunal.buymychat.eth",
      loadListings: async () => [],
    });
    const response = await app.request("/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, ens: "kunal.buymychat.eth" });
  } finally {
    db.close();
  }
});

test("GET /health reports database failure instead of returning a hard-coded healthy response", async () => {
  const db = openGraphDb(":memory:");
  db.close();
  const app = createKnowledgeAgentApp({ db, ens: "kunal.buymychat.eth" });
  const response = await app.request("/health");
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, ens: "kunal.buymychat.eth" });
});

test("the package-root server responds to /health over TCP", async () => {
  const db = openGraphDb(":memory:");
  const running = await startKnowledgeAgentServer({
    db,
    ens: "kunal.buymychat.eth",
    port: 0,
  });
  try {
    const response = await fetch(`${running.url}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, ens: "kunal.buymychat.eth" });
  } finally {
    await running.close();
    db.close();
  }
});

test("GET /listings is free and returns only ENS listings backed by approved features", async () => {
  const db = openGraphDb(":memory:");
  const approvedId = deterministicNodeId("feature", "Approved feature", "approved");
  const proposedId = deterministicNodeId("feature", "Proposed feature", "proposed");
  upsertNode(db, {
    id: approvedId,
    type: "feature",
    title: "Approved feature",
    body: "A reviewed feature.",
    status: "approved",
    data: { listing: "approved.kunal.buymychat.eth" },
  });
  upsertNode(db, {
    id: proposedId,
    type: "feature",
    title: "Proposed feature",
    status: "proposed",
    data: { listing: "draft.kunal.buymychat.eth" },
  });
  try {
    const app = createKnowledgeAgentApp({
      db,
      ens: "kunal.buymychat.eth",
      loadListings: async () => [
        {
          ens: "approved.kunal.buymychat.eth",
          featureId: approvedId,
          summary: "A reviewed feature.",
          priceUsd: "0.01",
          packPriceUsd: "0.25",
          tags: ["agent"],
          synthetic: false,
        },
        {
          ens: "draft.kunal.buymychat.eth",
          featureId: proposedId,
          summary: "Not approved.",
          priceUsd: "0.01",
          packPriceUsd: "0.25",
          tags: [],
          synthetic: false,
        },
      ],
    });
    const response = await app.request("/listings");
    assert.equal(response.status, 200);
    const body = (await response.json()) as Array<Record<string, unknown>>;
    assert.equal(body.length, 1);
    assert.equal(body[0]?.ens, "approved.kunal.buymychat.eth");
    assert.equal(body[0]?.featureId, approvedId);
    assert.equal(body[0]?.title, "Approved feature");
    assert.equal(body[0]?.summary, "A reviewed feature.");
    assert.equal(body[0]?.priceUsd, "0.01");
    assert.equal(body[0]?.packPriceUsd, "0.25");
    assert.equal(body[0]?.synthetic, false);
    assert.equal(typeof body[0]?.tokenEstimate, "number");
    assert.ok(Number(body[0]?.tokenEstimate) > 0);
  } finally {
    db.close();
  }
});

test("GET /preview/:featureId is free, titles-only, and scoped to approved feature nodes", async () => {
  const db = openGraphDb(":memory:");
  const featureId = deterministicNodeId("feature", "Feature", "preview");
  const approvedId = deterministicNodeId("decision", "Approved decision", featureId);
  const proposedId = deterministicNodeId("decision", "Proposed secret", featureId);
  upsertNode(db, {
    id: featureId,
    type: "feature",
    title: "Feature",
    body: "private feature body",
    status: "approved",
  });
  upsertNode(db, {
    id: approvedId,
    type: "decision",
    title: "Approved decision",
    body: "private approved body",
    status: "approved",
  });
  upsertNode(db, {
    id: proposedId,
    type: "decision",
    title: "Proposed secret",
    body: "must never be previewed",
    status: "proposed",
  });
  upsertEdge(db, { src: approvedId, dst: featureId, type: "DECIDED_FOR" });
  upsertEdge(db, { src: proposedId, dst: featureId, type: "DECIDED_FOR" });
  try {
    const app = createKnowledgeAgentApp({ db, ens: "kunal.buymychat.eth" });
    const response = await app.request(`/preview/${featureId}`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      feature: { id: string; title: string; synthetic: boolean };
      nodes: Array<{ id: string; type: string; title: string }>;
      edges: unknown[];
    };
    assert.deepEqual(body.feature, { id: featureId, title: "Feature", synthetic: false });
    assert.deepEqual(new Set(body.nodes.map((node) => node.id)), new Set([featureId, approvedId]));
    assert.equal(JSON.stringify(body).includes("private feature body"), false);
    assert.equal(JSON.stringify(body).includes("must never be previewed"), false);
    assert.equal(body.edges.length, 1);
  } finally {
    db.close();
  }
});

test("paid ask and pack requirements use each ENS USD price converted to HBAR", async () => {
  const db = openGraphDb(":memory:");
  const featureId = deterministicNodeId("feature", "Paid feature", "paid");
  upsertNode(db, {
    id: featureId,
    type: "feature",
    title: "Paid feature",
    status: "approved",
  });
  const resourceServer = new x402ResourceServer({
    getSupported: async () => ({
      kinds: [{
        x402Version: 2,
        scheme: "exact",
        network: HEDERA_TESTNET_CAIP2,
        extra: { feePayer: "0.0.7162784" },
      }],
    }),
  } as never).register(HEDERA_TESTNET_CAIP2, new ExactHederaScheme());
  await resourceServer.initialize();
  const app = createKnowledgeAgentApp({
    db,
    ens: "kunal.buymychat.eth",
    payTo: "0.0.11712677",
    resourceServer,
    syncFacilitatorOnStart: false,
    getHbarUsdRate: async () => "0.05",
    loadListings: async () => [
      {
        ens: "paid.kunal.buymychat.eth",
        featureId,
        summary: "Paid feature",
        priceUsd: "0.01",
        packPriceUsd: "0.25",
        tags: [],
        synthetic: false,
      },
    ],
  });
  try {
    const ask = await app.request("/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ listing: "paid.kunal.buymychat.eth", question: "What is this?" }),
    });
    assert.equal(ask.status, 402);
    const askHeader = ask.headers.get("payment-required");
    assert.ok(askHeader);
    const askRequirement = decodePaymentRequiredHeader(askHeader).accepts[0];
    assert.equal(askRequirement?.network, HEDERA_TESTNET_CAIP2);
    assert.equal(askRequirement?.asset, HBAR_ASSET_ID);
    assert.equal(askRequirement?.amount, "20000000");
    assert.equal(askRequirement?.payTo, "0.0.11712677");

    const pack = await app.request(`/pack/${featureId}`);
    assert.equal(pack.status, 402);
    const packHeader = pack.headers.get("payment-required");
    assert.ok(packHeader);
    assert.equal(decodePaymentRequiredHeader(packHeader).accepts[0]?.amount, "500000000");
  } finally {
    db.close();
  }
});

test("USD to HBAR conversion rounds up to protect the ENS price and rejects invalid prices", () => {
  assert.equal(usdPriceToHbarTinybars("0.01", "0.05"), "20000000");
  assert.equal(usdPriceToHbarTinybars("0.00000000001", "0.05"), "1");
  assert.throws(() => usdPriceToHbarTinybars("-0.01", "0.05"), /positive decimal/i);
});
