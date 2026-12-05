import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getNodeById, openGraphDb, upsertEdge, upsertNode, upsertProvenance } from "../src/db.ts";
import { runCli } from "../src/cli.ts";
import { approveAll, listFeatureReviews, proposedNodes, rejectNodes, ReviewRefused, setReviewStatus } from "../src/review.ts";
import type { NodeType } from "../src/types.ts";

const LEAKY_QUOTE = `PRIVATE_KEY is 0x${"ab".repeat(32)}`;

// feat <- sess (BUILT_IN), dec -> feat, fix -> sess (its quote leaks a key), and "other" outside the feature.
function graph(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-review-"));
  const dbPath = path.join(dir, "graph.sqlite");
  const db = openGraphDb(dbPath, dir);
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const node = (id: string, type: NodeType) =>
    upsertNode(db, { id, type, title: `${id} title`, body: `${id} body`, createdAt: "2026-12-05T10:00:00Z" });
  node("feat", "feature");
  node("sess", "session");
  node("dec", "decision");
  node("fix", "fix");
  node("other", "decision");
  upsertEdge(db, { src: "sess", dst: "feat", type: "BUILT_IN" });
  upsertEdge(db, { src: "dec", dst: "feat", type: "DECIDED_FOR" });
  upsertEdge(db, { src: "fix", dst: "sess", type: "SOLVES" });
  upsertProvenance(db, { nodeId: "dec", sessionHash: "843d6add9a1164e1", messageId: "m1", quote: "set [REDACTED:secret] in [REDACTED:path]" });
  upsertProvenance(db, { nodeId: "fix", sessionHash: "843d6add9a1164e1", messageId: "m2", quote: LEAKY_QUOTE });
  return { db, dir, dbPath, status: (id: string) => getNodeById(db, id)?.status };
}

test("review lists features with node counts, shows each proposed node's quotes and redaction marks, and approves or rejects one", (t) => {
  const { db, status } = graph(t);
  assert.deepEqual(listFeatureReviews(db), [{ featureId: "feat", title: "feat title", synthetic: false, proposed: 4, approved: 0, rejected: 0 }]);

  const items = proposedNodes(db, "feat");
  assert.deepEqual(items.map((item) => item.node.id).sort(), ["dec", "feat", "fix", "sess"]);
  assert.deepEqual(items.find((item) => item.node.id === "dec")!.quotes[0]!.marks, ["secret", "path"]);

  setReviewStatus(db, "feat", "dec", "approved");
  setReviewStatus(db, "feat", "sess", "rejected");
  assert.equal(status("dec"), "approved");
  assert.equal(status("sess"), "rejected");
  assert.deepEqual(listFeatureReviews(db), [{ featureId: "feat", title: "feat title", synthetic: false, proposed: 2, approved: 1, rejected: 1 }]);

  assert.throws(() => setReviewStatus(db, "feat", "other", "approved"), /not part of feature feat/);
  assert.throws(() => rejectNodes(db, "feat", ["fix", "typo"]), /Not part of feature feat: typo\. Nothing was rejected/);
  assert.equal(status("fix"), "proposed");
  assert.throws(() => proposedNodes(db, "dec"), /No feature dec/);
  assert.equal(status("other"), "proposed");
});

test("review refuses to approve a node whose quote trips the leak scanner, and says why; rejecting it still works", (t) => {
  const { db, status } = graph(t);
  assert.deepEqual(proposedNodes(db, "feat").find((item) => item.node.id === "fix")!.leaks, ["quote m2: potential 64-hex private key"]);
  assert.throws(() => setReviewStatus(db, "feat", "fix", "approved"), (error: unknown) => error instanceof ReviewRefused && /64-hex private key/.test(error.message));
  assert.equal(status("fix"), "proposed");

  assert.deepEqual(approveAll(db, "feat"), {
    approved: ["dec", "feat", "sess"],
    refused: [{ nodeId: "fix", leaks: ["quote m2: potential 64-hex private key"] }],
  });
  assert.equal(status("fix"), "proposed");
  setReviewStatus(db, "feat", "fix", "rejected");
  assert.equal(status("fix"), "rejected");
});

test("vault review --reject then --approve-all works without prompts; without a terminal the prompt form refuses", async (t) => {
  const { dir, dbPath, status } = graph(t);
  const cli = (...args: string[]) => runCli(["review", ...args, "--db", dbPath, "--repo", dir]);
  const logs: string[] = [];
  t.mock.method(console, "log", (line: string) => logs.push(line));

  await assert.rejects(cli("feat"), /needs a terminal.*--approve-all or --reject/);
  await assert.rejects(cli("--approve-all"), /Name the feature/);
  await assert.rejects(cli("feat", "--approvee-all"), /Unknown argument "--approvee-all"/);

  assert.equal(await cli("feat", "--reject", "fix", "--approve-all"), 0);
  assert.deepEqual(JSON.parse(logs.at(-1)!), {
    command: "review",
    featureId: "feat",
    rejected: ["fix"],
    approved: ["dec", "feat", "sess"],
    refused: [],
    next: "vault publish feat --listing <name.your-ens.eth>",
  });
  assert.deepEqual(["feat", "sess", "dec", "fix", "other"].map(status), ["approved", "approved", "approved", "rejected", "proposed"]);

  assert.equal(await cli(), 0);
  assert.deepEqual(JSON.parse(logs.at(-1)!).features, [{ featureId: "feat", title: "feat title", synthetic: false, proposed: 0, approved: 3, rejected: 1 }]);
});

test("vault review --approve-all exits 1 when the leak scanner refuses a node", async (t) => {
  const { dir, dbPath, status } = graph(t);
  t.mock.method(console, "log", () => {});
  assert.equal(await runCli(["review", "feat", "--approve-all", "--db", dbPath, "--repo", dir]), 1);
  assert.equal(status("fix"), "proposed");
});
