import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/app.ts";

test("GET /health returns ok", async () => {
  const res = await handleRequest(new Request("http://localhost/health"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test("GET /api/premium returns payload", async () => {
  const res = await handleRequest(new Request("http://localhost/api/premium"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, data: "premium payload" });
});
