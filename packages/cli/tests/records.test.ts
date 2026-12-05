import test from "node:test";
import assert from "node:assert/strict";
import { githubRecord, linksRecord, parseLinks } from "../src/records.ts";

test("--github takes owner/repo or a URL and stores the full URL", () => {
  assert.equal(githubRecord("Team-Managed/buymychat"), "https://github.com/Team-Managed/buymychat");
  assert.equal(githubRecord("https://github.com/Team-Managed/buymychat.git"), "https://github.com/Team-Managed/buymychat");
  assert.throws(() => githubRecord("https://gitlab.com/a/b"), /owner\/repo/);
});

test("--link checks labels, https and the 5-link and 1 KB limits; reading skips anything invalid", () => {
  assert.equal(linksRecord(["Docs=https://docs.example.com"]), '[{"label":"Docs","url":"https://docs.example.com/"}]');
  assert.throws(() => linksRecord(["Docs=http://x.example"]), /only https/);
  assert.throws(() => linksRecord(["=https://x.example"]), /Label=https/);
  assert.throws(() => linksRecord(Array(6).fill("A=https://a.example")), /At most 5/);
  assert.throws(() => linksRecord([`A=https://a.example/${"x".repeat(1100)}`]), /1 KB/);
  assert.deepEqual(parseLinks('[{"label":"Docs","url":"https://d.example"},{"label":"Bad","url":"javascript:alert(1)"},3]'), [{ label: "Docs", url: "https://d.example" }]);
  assert.deepEqual(parseLinks("not json"), []);
});
