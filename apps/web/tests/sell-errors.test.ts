import test from "node:test";
import assert from "node:assert/strict";
import { errorText } from "../lib/sell-errors.ts";

test("errorText puts model route errors in plain words", () => {
  assert.match(errorText(new Error("/api/model/extract returned HTTP 403: The signing key does not control x.buymychat.eth.")), /connect this browser again/);
  assert.match(errorText(new Error("/api/model/redact returned HTTP 503: cap")), /model limit is reached/);
  assert.equal(errorText(new Error("Something broke.")), "Something broke.");
  assert.equal(errorText("not an error", "Import failed"), "Import failed.");
});
