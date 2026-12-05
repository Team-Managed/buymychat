import test from "node:test";
import assert from "node:assert/strict";
import { runCli } from "../src/cli.ts";

test("device commands stop on a mistyped flag or an extra argument", async () => {
  await assert.rejects(runCli(["login", "--nme", "kunal.buymychat.eth"]), /Unknown argument "--nme"/);
  await assert.rejects(runCli(["logout", "now"]), /Unknown argument "now"/);
  await assert.rejects(runCli(["refill", "0.2", "0.3"]), /Unknown argument "0.3"/);
  await assert.rejects(runCli(["device", "--verbose"]), /Unknown argument "--verbose"/);
});
