import test from "node:test";
import assert from "node:assert/strict";
import { parseLinks } from "../app/l/[name]/links.ts";
import { parseGithub } from "../lib/github.ts";

test("parseGithub takes a GitHub repo URL or owner/repo, and nothing else", () => {
  const repo = { owner: "Team-Managed", repo: "buymychat", url: "https://github.com/Team-Managed/buymychat" };
  assert.deepEqual(parseGithub("https://github.com/Team-Managed/buymychat"), repo);
  assert.deepEqual(parseGithub(" Team-Managed/buymychat.git/ "), repo);
  assert.deepEqual(parseGithub("https://www.github.com/Team-Managed/buymychat"), repo);
  for (const bad of [null, "", "buymychat", "http://github.com/a/b", "https://gitlab.com/a/b", "https://github.com/a/b/issues", "a/..", "-a/b", "a/b?x=1"]) {
    assert.equal(parseGithub(bad), null, String(bad));
  }
});

test("parseLinks keeps up to five valid https links and skips the rest", () => {
  const raw = JSON.stringify([
    { label: "Docs", url: "https://docs.example.com/start" },
    { label: "Plain http", url: "http://example.com" },
    { label: "Script", url: "javascript:alert(1)" },
    { label: "", url: "https://example.com/empty-label" },
    { label: "x".repeat(41), url: "https://example.com/long-label" },
    { label: "Creds", url: "https://user:pass@example.com" },
    "not an object",
    { label: "Demo", url: "https://demo.example.com" },
    { label: "Three", url: "https://3.example.com" },
    { label: "Four", url: "https://4.example.com" },
    { label: "Five", url: "https://5.example.com" },
    { label: "Six", url: "https://6.example.com" },
  ]);
  assert.deepEqual(parseLinks(raw).map((link) => [link.label, link.host]), [
    ["Docs", "docs.example.com"],
    ["Demo", "demo.example.com"],
    ["Three", "3.example.com"],
    ["Four", "4.example.com"],
    ["Five", "5.example.com"],
  ]);
  assert.deepEqual(parseLinks("not json"), []);
  assert.deepEqual(parseLinks('{"label":"Docs","url":"https://a.example"}'), []);
  assert.deepEqual(parseLinks(JSON.stringify([{ label: "Big", url: `https://a.example/${"x".repeat(1100)}` }])), []);
  assert.deepEqual(parseLinks(null), []);
});
