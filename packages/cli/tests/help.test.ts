import test from "node:test";
import assert from "node:assert/strict";
import { helpText } from "../src/help.ts";

test("help groups every command as Setup, Sell and Buy, and never says feature", () => {
  const help = helpText();
  assert.ok(help.indexOf("Setup") < help.indexOf("Sell") && help.indexOf("Sell") < help.indexOf("Buy"));
  for (const command of ["connect", "status", "topup", "disconnect", "import", "review", "publish", "price", "chats export", "chats approve", "project create", "project members", "withdraw", "listings", "sales", "search", "preview", "ask", "buy", "download", "balance", "purchases"]) {
    assert.match(help, new RegExp(`\\n  ${command}\\b`), command);
  }
  assert.doesNotMatch(help, /feature/i);
});
