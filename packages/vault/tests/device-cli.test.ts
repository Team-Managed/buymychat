import test from "node:test";
import assert from "node:assert/strict";
import { runCli } from "../src/cli.ts";
import { connectTarget, runDeviceCli } from "../src/device-cli.ts";

test("device commands stop on a mistyped flag or an extra argument", async () => {
  await assert.rejects(runCli(["login", "--nme", "kunal.buymychat.eth"]), /Unknown argument "--nme"/);
  await assert.rejects(runCli(["logout", "now"]), /Unknown argument "now"/);
  await assert.rejects(runCli(["refill", "0.2", "0.3"]), /Unknown argument "0.3"/);
  await assert.rejects(runCli(["device", "--verbose"]), /Unknown argument "--verbose"/);
});

test("the BMC-64 names and the old ones reach the same device commands", async () => {
  await assert.rejects(runCli(["connect", "--nme", "kunal.buymychat.eth"]), /Unknown argument "--nme"/);
  await assert.rejects(runCli(["disconnect", "now"]), /Unknown argument "now"/);
  await assert.rejects(runCli(["topup", "0.2", "0.3"]), /Unknown argument "0.3"/);
  await assert.rejects(runCli(["status", "--verbose"]), /Run buymychat --help/);
});

test("connect claims a free label or uses a <label>.buymychat.eth name, and refuses any other name", async () => {
  assert.deepEqual(connectTarget("Alice", undefined), { claimLabel: "alice" });
  assert.deepEqual(connectTarget(undefined, "Kunal.buymychat.eth"), { name: "kunal.buymychat.eth" });
  assert.throws(() => connectTarget("a.b", undefined), /3 to 32 characters with no dots/);
  assert.throws(() => connectTarget("al", undefined), /3 to 32 characters/);
  assert.throws(() => connectTarget(undefined, "alice.eth"), /Only a <label>\.buymychat\.eth name works/);
  assert.throws(() => connectTarget(undefined, "x.kunal.buymychat.eth"), /Only a <label>\.buymychat\.eth name works/);
  assert.throws(() => connectTarget("alice", "alice.buymychat.eth"), /not both/);
  // No name at all connects a device that can buy (BMC-90); selling asks for a name later.
  assert.deepEqual(connectTarget(undefined, undefined), {});
  assert.deepEqual(connectTarget(undefined, "  "), {});
  // A taken label or an unclaimed name fails before any page opens.
  const env = { ...process.env };
  process.env.BUYMYCHAT_API_URL = "https://api.test";
  try {
    await assert.rejects(runDeviceCli(["connect", "--claim", "kunal"], { resolveName: async () => "0x1" }), /already claimed\. If it's yours, run: buymychat connect --name kunal\.buymychat\.eth/);
    await assert.rejects(runDeviceCli(["connect", "--name", "new.buymychat.eth"], { resolveName: async () => null }), /isn't claimed yet\. Claim it for free: buymychat connect --claim new/);
  } finally {
    process.env = env;
  }
});
