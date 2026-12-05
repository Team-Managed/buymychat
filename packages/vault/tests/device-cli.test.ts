import test from "node:test";
import assert from "node:assert/strict";
import { runCli } from "../src/cli.ts";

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
