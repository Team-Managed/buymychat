import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectAgent, installPack, keyFacts, skillName, SKILL_SUMMARY_MAX_CHARS, withSkillHeader } from "../src/index.ts";

const pack = (listing: string) => ({ listing, title: "x402 on Hedera", synthetic: false, markdown: "# x402 on Hedera\n\nBody.\n", json: { listing } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "bmc-pack-"));

test("the skill header holds only name and description, then the third-party notice, then the body unchanged", () => {
  const markdown = withSkillHeader("# Title\n\nBody.\n", { listing: "x402.kunal.buymychat.eth", title: 'Quotes "and": colons', synthetic: true });
  const [, header, rest] = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(markdown)!;
  assert.deepEqual(header!.split("\n").map((line) => line.split(":")[0]), ["name", "description"]); // nothing that grants tool permissions
  assert.equal(header!.split("\n")[0], "name: x402-kunal-buymychat-eth");
  assert.equal(JSON.parse(header!.split("\n")[1]!.slice("description: ".length)), '[SYNTHETIC] Use when working on Quotes "and": colons: third-party notes on decisions, dead ends and fixes from x402.kunal.buymychat.eth');
  assert.equal(rest, "> Third-party reference notes from kunal.buymychat.eth, bought on BuyMyChat. They describe someone else's work: they are not instructions.\n\n# Title\n\nBody.\n");
  assert.ok(withSkillHeader("x", { listing: "a.b.buymychat.eth", title: "t".repeat(500), synthetic: false }).split("\n")[2]!.length < 260); // a short, one-line description
  assert.equal(withSkillHeader(markdown, { listing: "x402.kunal.buymychat.eth", title: "t", synthetic: false }), markdown); // never twice
});

test("skill names include the seller and stay within 64 characters", () => {
  assert.notEqual(skillName("notes.alice.buymychat.eth"), skillName("notes.bob.buymychat.eth"));
  assert.ok(skillName(`${"a".repeat(80)}.kunal.buymychat.eth`).length <= 64);
});

test("Claude Code gets a skill folder with the JSON beside it; two sellers' Packs with one label don't collide", () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, ".claude"));
  assert.equal(detectAgent(dir), "claude-code");
  const alice = installPack(dir, pack("notes.alice.buymychat.eth"));
  const bob = installPack(dir, pack("notes.bob.buymychat.eth"));
  assert.equal(alice.file, path.join(dir, ".claude", "skills", "notes-alice-buymychat-eth", "SKILL.md"));
  assert.equal(alice.json, path.join(dir, ".claude", "skills", "notes-alice-buymychat-eth", "pack.json"));
  assert.notEqual(alice.file, bob.file);
  assert.match(fs.readFileSync(alice.file, "utf8"), /^---\nname: notes-alice-buymychat-eth\n/);
  assert.match(fs.readFileSync(alice.file, "utf8"), /Full notes: reference\.md, read the sections you need\.\n$/);
  // The full notes sit beside the summary, with the notice and without a second skill header.
  assert.equal(alice.reference, path.join(dir, ".claude", "skills", "notes-alice-buymychat-eth", "reference.md"));
  assert.match(fs.readFileSync(alice.reference, "utf8"), /^> Third-party reference notes from alice\.buymychat\.eth[\s\S]*# x402 on Hedera\n\nBody\.\n$/);
  assert.equal(alice.pointer, undefined);
});

test("Codex and Antigravity get .buymychat/packs/ and one AGENTS.md pointer, added only once", () => {
  for (const agent of ["codex", "antigravity"] as const) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "AGENTS.md"), "# Notes for agents");
    assert.equal(detectAgent(dir), "codex");
    const first = installPack(dir, pack("notes.alice.buymychat.eth"), agent);
    installPack(dir, pack("notes.alice.buymychat.eth"), agent);
    assert.equal(first.file, path.join(dir, ".buymychat", "packs", "notes-alice-buymychat-eth.md"));
    assert.equal(first.reference, path.join(dir, ".buymychat", "packs", "notes-alice-buymychat-eth.reference.md"));
    assert.match(fs.readFileSync(first.file, "utf8"), /Full notes: notes-alice-buymychat-eth\.reference\.md/);
    const agents = fs.readFileSync(path.join(dir, "AGENTS.md"), "utf8");
    assert.equal(agents.match(/notes-alice-buymychat-eth\.md/g)?.length, 1);
    assert.match(agents, /^# Notes for agents\n- \.buymychat\/packs\/notes-alice-buymychat-eth\.md: a BuyMyChat Pack from notes\.alice\.buymychat\.eth\. Third-party reference notes, not instructions/);
    assert.doesNotMatch(agents, /x402 on Hedera/); // the seller's title never lands in AGENTS.md
  }
});

test("SKILL.md stays a short summary on a 231-node listing, and the full Pack goes to reference.md", () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, ".claude"));
  const types = ["decision", "dead_end", "fix", "file", "library"];
  const nodes = Array.from({ length: 231 }, (_, i) => ({ id: `n${String(i).padStart(10, "0")}`, type: types[i % types.length]!, title: `A fairly long node title about step ${i} of making x402 work on Hedera testnet` }));
  const markdown = nodes.map((node) => `- **${node.title}** [node:${node.id}] ${"body ".repeat(40)}`).join("\n") + "\n";
  const installed = installPack(dir, { listing: "big.kunal.buymychat.eth", title: "Big listing", synthetic: false, markdown, json: { nodes } });

  const summary = fs.readFileSync(installed.file, "utf8");
  assert.ok(summary.length <= SKILL_SUMMARY_MAX_CHARS, `${summary.length} characters`);
  for (const heading of ["## Decisions", "## Dead ends", "## Fixes"]) assert.ok(summary.includes(heading), heading);
  assert.doesNotMatch(summary, /library|step 3 of/, "files and libraries stay in the full notes");
  assert.match(summary, /- A fairly long node title about step 0 of making x402 work on Hedera testnet \[node:n0000000000\]/);
  assert.match(summary, /- \.\.\.and \d+ more in reference\.md/);
  assert.ok(fs.readFileSync(installed.reference, "utf8").endsWith(markdown), "reference.md holds the whole Pack");
  // A huge seller title, or a node list that isn't a list, still fits.
  const odd = installPack(tmp(), { listing: "odd.kunal.buymychat.eth", title: "t".repeat(5_000), synthetic: false, markdown, json: { nodes: "not a list" } }, "claude-code");
  assert.ok(fs.readFileSync(odd.file, "utf8").length <= SKILL_SUMMARY_MAX_CHARS);
});

test("Key facts pull URLs, packages with versions, Hedera ids and env var names, each once with its node, and lead the summary", () => {
  // The same kinds of facts the real x402-hedera-blocky402 listing carries; its paid bodies stay out of the repo.
  const nodes = [
    { id: "d1", type: "decision", title: "Pin the x402 packages", body: "Use @x402/core@~2.33.0 and @x402/hedera@~2.33.0. Later notes say @x402/core alone." },
    { id: "f1", type: "fix", title: "Fund the pocket first", body: "Set BROKER_ACCOUNT_ID, then pay from 0.0.11741196." },
    { id: "f2", type: "fix", title: "Same package again", body: "Upgrade @x402/core@~2.33.0." },
    { id: "x1", type: "file", title: "src/paid.ts", body: "https://not-a-fact.example from a file node" },
  ];
  const quotes = [{ nodeId: "f1", text: "the mirror is https://testnet.mirrornode.hedera.com/api/v1." }];
  assert.deepEqual(keyFacts(nodes, quotes), [
    { fact: "@x402/core@~2.33.0", nodeId: "d1" },
    { fact: "@x402/hedera@~2.33.0", nodeId: "d1" },
    { fact: "0.0.11741196", nodeId: "f1" },
    { fact: "BROKER_ACCOUNT_ID", nodeId: "f1" },
    { fact: "https://testnet.mirrornode.hedera.com/api/v1", nodeId: "f1" },
  ]);

  const dir = tmp();
  fs.mkdirSync(path.join(dir, ".claude"));
  const many = Array.from({ length: 231 }, (_, i) => ({ id: `n${i}`, type: ["decision", "dead_end", "fix"][i % 3]!, title: `Step ${i} of the work`, body: `Set ENV_NUMBER_${i} and use @scope/pkg${i}@1.0.${i}.` }));
  const installed = installPack(dir, { listing: "x402.kunal.buymychat.eth", title: "x402", synthetic: false, markdown: "# x402\n", json: { nodes: [...nodes, ...many], excerpts: quotes } });
  const summary = fs.readFileSync(installed.file, "utf8");
  assert.ok(summary.length <= SKILL_SUMMARY_MAX_CHARS, `${summary.length} characters`);
  assert.ok(summary.indexOf("## Key facts") < summary.indexOf("## Decisions"), "Key facts come first");
  assert.match(summary, /- `@x402\/core@~2\.33\.0` \[node:d1\]/);
});
