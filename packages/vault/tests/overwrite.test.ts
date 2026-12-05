import test from "node:test";
import assert from "node:assert/strict";
import { checkOverwrite, nodesMissingFromDraft } from "../src/overwrite.ts";

const reply = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("nodesMissingFromDraft lists the published nodes the draft lacks", () => {
  const published = [{ id: "a", type: "decision", title: "A" }, { id: "b", type: "fix", title: "B" }];
  assert.deepEqual(nodesMissingFromDraft(published, ["a", "c"]), [{ id: "b", type: "fix", title: "B" }]);
});

test("checkOverwrite: an unpublished listing has nothing to overwrite", async () => {
  assert.deepEqual(await checkOverwrite("https://x.test", "l.s.eth", ["a"], reply(404)), { published: false, missing: [] });
});

test("checkOverwrite reads the preview and reports missing nodes", async () => {
  let url = "";
  const fetchFn = (async (input: string) => { url = input; return new Response(JSON.stringify({ nodes: [{ id: "a", type: "decision", title: "A" }, { id: "z", type: "fix", title: "Z" }] })); }) as unknown as typeof fetch;
  const result = await checkOverwrite("https://x.test/", "l.s.eth", ["a"], fetchFn);
  assert.equal(url, "https://x.test/api/l/l.s.eth/preview");
  assert.deepEqual(result, { published: true, missing: [{ id: "z", type: "fix", title: "Z" }] });
});

test("checkOverwrite stops on any other error", async () => {
  await assert.rejects(checkOverwrite("https://x.test", "l.s.eth", [], reply(500)), /HTTP 500/);
});
