import test from "node:test";
import assert from "node:assert/strict";
import { tokens } from "../lib/highlight.ts";

test("copy-box colours mark the command, flags and strings, and rejoin to the exact command (BMC-94)", () => {
  const curl = 'curl -i \\\n  -H "PAYMENT-SIGNATURE: <signed payment>" \\\n  https://buymychat.vercel.app/api/l/x402-hedera.kunal.buymychat.eth/pack';
  const parts = tokens(curl);
  assert.equal(parts.map((part) => part.text).join(""), curl); // nothing added or dropped, so Copy gets the same text
  assert.deepEqual(parts.filter((part) => part.kind).map((part) => [part.kind, part.text]), [
    ["cmd", "curl"],
    ["flag", " -i"],
    ["flag", " -H"], // a flag takes the one space before it: no lookbehind, for Safari before 16.4
    ["str", '"PAYMENT-SIGNATURE: <signed payment>"'],
  ]); // the "-hedera" inside the URL is no flag
  assert.deepEqual(tokens('buy({\n  listing: "a.b.buymychat.eth",\n})').filter((part) => part.kind).map((part) => part.kind), ["cmd", "str"]);
  assert.deepEqual(tokens(""), []);
});
