import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collect, render, scrub, toGitHub } from "./export-specs.ts";

const USER = "11111111-2222-3333-4444-555555555555";

test("scrub removes emails, keys, user ids, home folders and private terms, and keeps tx ids", () => {
  const out = scrub(
    [
      "mail a.b@example.com",
      "key lin_api_abcdefghijklmnopqrstuvwxyz",
      "DEPLOYER_PRIVATE_KEY=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
      "der 302e020100300506032b657004220420aabbccddeeff00112233445566778899aabbccddeeff",
      `user ${USER}`,
      "path /Users/someone/.herdr/x",
      "org AcmeCorp-ai",
      "tx 0.0.7162784@1796382633.691795945 and https://sepolia.etherscan.io/tx/0x7290f26c48774e150fab56f32f536b88c8f087ee02281f529955f9515069d185",
    ].join("\n"),
    [USER],
    ["acmecorp"],
  );
  assert.equal(
    out,
    [
      "mail [email removed]",
      "key [key removed]",
      "DEPLOYER_[key removed]",
      "der [key removed]",
      "user [user id removed]",
      "path ~/.herdr/x",
      "org [redacted]-ai",
      "tx 0.0.7162784@1796382633.691795945 and https://sepolia.etherscan.io/tx/0x7290f26c48774e150fab56f32f536b88c8f087ee02281f529955f9515069d185",
    ].join("\n"),
  );
});

test("toGitHub turns Linear tags and collapsibles into GitHub Markdown", () => {
  const md = [
    'See <issue id="x" label="BUY-18" href="https://linear.app/buymychat/issue/BMC-18/ask-ens" /> and',
    '<pull-request id="y" label="Team-Managed/buymychat#12" href="https://linear.app/buymychat/review/z" />, by <user id="u1" />.',
    "Keep `<user>` placeholders.",
    ">>> Agent notes",
    "",
    "Details.",
    "",
    ">>>",
  ].join("\n");
  assert.equal(
    toGitHub(md, "issues/", new Map([["u1", "Tyra"]])),
    [
      "See [BMC-18](issues/BMC-18.md) and",
      "[Team-Managed/buymychat#12](https://github.com/Team-Managed/buymychat/pull/12), by Tyra.",
      "Keep `<user>` placeholders.",
      "<details>\n<summary>Agent notes</summary>\n",
      "",
      "Details.",
      "",
      "</details>",
    ].join("\n"),
  );
});

test("collect keeps the newest MCP result per item, and render writes the export", () => {
  const dir = mkdtempSync(join(tmpdir(), "specs-"));
  const issue = (status: string) => ({
    id: "BMC-5",
    title: "Set up",
    status,
    project: "BuyMyChat: Agentic Markets",
    assignee: "someone@example.com",
    assigneeId: USER,
    createdAt: "2026-12-03T17:00:00.000Z",
    url: "https://linear.app/buymychat/issue/BMC-5/set-up",
    description: "Body",
  });
  const lines: object[] = [];
  const call = (id: string, name: string, input: object, result: object, timestamp: string) => {
    lines.push({ timestamp, message: { content: [{ type: "tool_use", id, name: `mcp__linear-buymychat__${name}`, input }] } });
    lines.push({ timestamp, message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: JSON.stringify(result) }] }] } });
  };
  call("1", "get_issue", { id: "BMC-5" }, issue("Done"), "2026-12-06T10:00:00Z");
  call("2", "get_issue", { id: "BMC-5" }, issue("Todo"), "2026-12-06T09:00:00Z"); // older: ignored
  call("3", "list_comments", { issueId: "BMC-5", limit: 250 }, {
    hasNextPage: false,
    comments: [{ body: "Merged.", createdAt: "2026-12-04T10:00:00.000Z", parentId: null, author: { id: USER, name: "someone@example.com" } }],
  }, "2026-12-06T10:00:00Z");
  call("4", "list_issues", { project: "BuyMyChat: Agentic Markets" }, { hasNextPage: false, issues: [{ id: "BMC-5" }] }, "2026-12-06T10:00:00Z");
  for (const [n, id] of ["be4f880d-03bd-4abb-8413-97eff8a89ead", "b1b7a5f2-937b-43e0-9436-24ef5e2a147c"].entries()) {
    call(`d${n}`, "get_document", { id }, { id, title: `Doc ${n}`, url: "https://linear.app/d", updatedAt: "2026-12-05T00:00:00Z", content: "Text" }, "2026-12-06T10:00:00Z");
  }
  call("6", "list_issues", { project: "BuyMyChat: Agentic Markets", state: "Done" }, { hasNextPage: false, issues: [] }, "2026-12-06T11:00:00Z"); // filtered: ignored
  call("5", "get_issue", { id: "BMC-9", fields: ["title"] }, { ...issue("Todo"), id: "BMC-9" }, "2026-12-06T11:00:00Z"); // partial: ignored
  const transcript = join(dir, "session.jsonl");
  writeFileSync(transcript, lines.map((l) => JSON.stringify(l)).join("\n"));

  assert.equal(collect([transcript], join(dir, "cache")), 6);
  const out = join(dir, "out");
  render([], join(dir, "cache"), out);
  const md = readFileSync(join(out, "issues/BMC-5.md"), "utf8");
  assert.match(md, /^# BMC-5: Set up\n/);
  assert.match(md, /\*\*Status:\*\* Done/);
  assert.match(md, /\*\*Assignee:\*\* Someone/);
  assert.match(md, /\*\*Someone\*\*, 2026-12-04 10:00 UTC:\n\n> Merged\./);
  assert.doesNotMatch(md, /example\.com/);
  assert.match(readFileSync(join(out, "issues/README.md"), "utf8"), /\| \[BMC-5\]\(BMC-5\.md\) \| Set up \|/);
  assert.match(readFileSync(join(out, "agent-context.md"), "utf8"), /^# Doc 0\n/);
});
