import test from "node:test";
import assert from "node:assert/strict";
import { applyRedactionEdits, markerOriginals, MANUAL_MARKER } from "../src/redaction-edits.ts";
import type { Turn } from "../src/types.ts";

const turn = (id: string, text: string, toolInput?: unknown): Turn => ({ id, parentId: null, chatHash: "c", role: "user", text, timestamp: "", ...(toolInput ? { toolInput } : {}) });

test("markerOriginals lines up each marker with the raw text", () => {
  const raw = "mail ana@example.com or bob@example.com now";
  const redacted = "mail [REDACTED:email] or [REDACTED:email] now";
  assert.deepEqual(markerOriginals(raw, redacted), ["ana@example.com", "bob@example.com"]);
});

test("markerOriginals handles a marker at the start or the end", () => {
  assert.deepEqual(markerOriginals("secret123 tail", "[REDACTED:secret] tail"), ["secret123"]);
  assert.deepEqual(markerOriginals("head secret123", "head [REDACTED:secret]"), ["secret123"]);
});

test("markerOriginals gives null where it can't tell", () => {
  // Side by side markers, and text that was rewritten rather than marked.
  assert.deepEqual(markerOriginals("ab", "[REDACTED:secret][REDACTED:secret]"), [null, null]);
  assert.deepEqual(markerOriginals("/Users/me/repo/x.ts a@b.co", "x.ts [REDACTED:email]"), [null]);
});

test("applyRedactionEdits restores the chosen marker only", () => {
  const raw = [turn("t1", "ask Ana or Bob")];
  const redacted = [turn("t1", "ask [REDACTED:name] or [REDACTED:name]")];
  const out = applyRedactionEdits(redacted, raw, { added: [], restored: [{ turnId: "t1", index: 1 }] });
  assert.equal(out[0]!.text, "ask [REDACTED:name] or Bob");
});

test("applyRedactionEdits removes added strings from text and tool input", () => {
  const redacted = [turn("t1", "deploy to acme-prod now", { command: "ssh acme-prod" })];
  const out = applyRedactionEdits(redacted, redacted, { added: ["acme-prod"], restored: [] });
  assert.equal(out[0]!.text, `deploy to ${MANUAL_MARKER} now`);
  assert.deepEqual(out[0]!.toolInput, { command: `ssh ${MANUAL_MARKER}` });
});

test("applyRedactionEdits leaves turns alone without edits", () => {
  const redacted = [turn("t1", "nothing to do")];
  assert.equal(applyRedactionEdits(redacted, redacted, { added: [], restored: [] })[0], redacted[0]);
});
